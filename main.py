import asyncio
import errno
import fcntl
import glob
import json
import os
import re
import shutil
import struct
import subprocess
import time
import decky

# Decky (PyInstaller) LD_LIBRARY_PATH'i sistem araclarini bozabilir; alt sureclere temiz ortam ver.
CLEAN_ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "C.UTF-8"}

PROFILE_PATH = "/sys/firmware/acpi/platform_profile"
PROFILE_CHOICES_PATH = "/sys/firmware/acpi/platform_profile_choices"
BOOST_PATH = "/sys/devices/system/cpu/cpufreq/boost"
SMT_PATH = "/sys/devices/system/cpu/smt/control"

SHUTDOWN_DIR = "/etc/msi-claw-a8-center"
SHUTDOWN_FLAG = f"{SHUTDOWN_DIR}/desktop-on-shutdown"
SHUTDOWN_SCRIPT = f"{SHUTDOWN_DIR}/claw-mode"
SHUTDOWN_UNIT_NAME = "msi-claw-a8-center-mode.service"
SHUTDOWN_UNIT = f"/etc/systemd/system/{SHUTDOWN_UNIT_NAME}"
SHUTDOWN_UNIT_TEXT = f"""[Unit]
Description=MSI Claw A8 Center: controller xinput at boot, desktop (mouse) at shutdown
DefaultDependencies=no
After=systemd-udevd.service
Before=inputplumber.service shutdown.target reboot.target halt.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=-/bin/bash {SHUTDOWN_SCRIPT} xinput
ExecStop=-/bin/bash -c '[ -e {SHUTDOWN_FLAG} ] && /bin/bash {SHUTDOWN_SCRIPT} desktop'

[Install]
WantedBy=multi-user.target
"""

FAN_PRESETS = {
    "auto": None,
    "quiet": [(40, 60), (48, 85), (56, 115), (64, 150), (72, 195), (80, 255)],
    "balanced": [(40, 95), (48, 125), (56, 160), (64, 195), (72, 225), (80, 255)],
    "boost": [(40, 255), (48, 255), (56, 255), (64, 255), (72, 255), (80, 255)],
}


def find_fw_attr_dir() -> str:
    """Standart firmware-attributes arayuzunde ppt_pl1_spl sunan ilk surucu
    (msi-wmi-platform, asus-armoury, lenovo vb.). Yoksa bos string."""
    for d in sorted(glob.glob("/sys/class/firmware-attributes/*/attributes")):
        if os.path.isdir(os.path.join(d, "ppt_pl1_spl")):
            return d
    return ""


FW_ATTR_DIR = find_fw_attr_dir()


def read_text(path: str, default: str = "") -> str:
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return default


def read_int(path: str, default: int = 0) -> int:
    try:
        return int(read_text(path, ""))
    except ValueError:
        return default


def write_text(path: str, value: str) -> bool:
    # Kontrolcu MCU'su acilista mesgulken EBUSY doner: kisa araliklarla tekrar dene.
    for attempt in range(4):
        try:
            with open(path, "w", encoding="utf-8") as f:
                f.write(str(value))
            return True
        except OSError as e:
            if e.errno == errno.EBUSY and attempt < 3:
                time.sleep(0.5)
                continue
            decky.logger.error(f"Yazma hatasi ({path}={value}): {e}")
            return False
    return False


def find_hwmon(target_name: str) -> str:
    for hw in sorted(glob.glob("/sys/class/hwmon/hwmon*")):
        if read_text(os.path.join(hw, "name")) == target_name:
            return hw
    return ""


def find_led_dir() -> str:
    for pat in ("/sys/class/leds/go:rgb:joystick_rings", "/sys/class/leds/*joystick_rings*"):
        for d in sorted(glob.glob(pat)):
            if os.path.isdir(d):
                return d
    return ""


def write_if_changed(path: str, value) -> bool:
    """Ayni deger zaten yaziliysa dokunma (kontrolcu yeniden baglanmasin, RGB titremesin)."""
    if read_text(path, None) == str(value):
        return True
    return write_text(path, str(value))


def find_ac_online() -> bool:
    for d in sorted(glob.glob("/sys/class/power_supply/*")):
        if read_text(os.path.join(d, "type")) == "Mains":
            return read_text(os.path.join(d, "online"), "0") == "1"
    return False


def cpufreq_policies() -> list:
    return sorted(glob.glob("/sys/devices/system/cpu/cpufreq/policy*"))


def find_gpu_dir() -> str:
    for d in sorted(glob.glob("/sys/class/drm/card*/device")):
        if os.path.exists(os.path.join(d, "power_dpm_force_performance_level")):
            return d
    return ""


def gpu_sclk_range(gpu: str) -> tuple:
    """pp_od_clk_voltage icindeki OD_RANGE SCLK sinirlari (MHz)."""
    txt = read_text(os.path.join(gpu, "pp_od_clk_voltage"), "")
    mt = re.search(r"SCLK:\s*(\d+)Mhz\s+(\d+)Mhz", txt)
    return (int(mt.group(1)), int(mt.group(2))) if mt else (0, 0)


# ---------- InputPlumber (M1/M2) ----------
IP_BUS = "org.shadowblip.InputPlumber"
IP_IFACE = "org.shadowblip.Input.CompositeDevice"
IP_DEFAULT_PROFILES = (
    "/etc/inputplumber/profiles/default.yaml",
    "/usr/local/share/inputplumber/profiles/default.yaml",
    "/usr/share/inputplumber/profiles/default.yaml",
)
# M tuslari: InputPlumber'in bekledigi donanim tusu ve donusturdugu arka tus.
M_KEYS = {"m1": ("RightPaddle1", "KEY_RIGHTBRACE"), "m2": ("LeftPaddle1", "KEY_LEFTBRACE")}


def _busctl(*args: str):
    return subprocess.run(["busctl", "--system", *args], env=CLEAN_ENV, timeout=5, capture_output=True, text=True)


def ip_get(path: str, prop: str):
    try:
        r = _busctl("--json=short", "get-property", IP_BUS, path, IP_IFACE, prop)
        return json.loads(r.stdout).get("data") if r.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def ip_device() -> str:
    """Claw'in InputPlumber birlesik cihaz yolu; InputPlumber yoksa bos."""
    try:
        r = _busctl("tree", "--list", IP_BUS)
    except (OSError, subprocess.SubprocessError):
        return ""
    if r.returncode != 0:
        return ""
    paths = [p.strip() for p in r.stdout.splitlines() if re.search(r"/CompositeDevice\d+$", p.strip())]
    for p in paths:
        if "Claw" in str(ip_get(p, "Name") or ""):
            return p
    return paths[0] if paths else ""


def ip_targets(path: str) -> list:
    caps = ip_get(path, "TargetCapabilities") or []
    return sorted(c for c in caps if c.startswith(("Gamepad:Button:", "Keyboard:Key", "Mouse:Button:")))


def _ip_target_event(cap: str):
    parts = cap.split(":")
    if len(parts) == 3 and parts[0] == "Gamepad" and parts[1] == "Button":
        return {"gamepad": {"button": parts[2]}}
    if len(parts) == 2 and parts[0] == "Keyboard":
        return {"keyboard": parts[1]}
    if len(parts) == 3 and parts[0] == "Mouse" and parts[1] == "Button":
        return {"mouse": {"button": parts[2]}}
    return None


def ip_base_profile(path: str) -> str:
    cur = str(ip_get(path, "ProfilePath") or "")
    if cur and os.path.exists(cur):
        return cur
    return next((p for p in IP_DEFAULT_PROFILES if os.path.exists(p)), "")


def ip_apply_mkeys(path: str, m1_map: str, m2_map: str) -> bool:
    """M1/M2'yi InputPlumber profiline ekler. 'default' = Steam arka tusu (L4/R4), 'disabled' = hicbir sey."""
    base = ip_base_profile(path)
    if not base:
        decky.logger.error("InputPlumber varsayilan profili bulunamadi.")
        return False
    entries = []
    for key, value in (("m1", m1_map), ("m2", m2_map)):
        value = value or "default"
        if value == "default":
            continue
        target = None if value == "disabled" else _ip_target_event(value)
        if value != "disabled" and target is None:
            continue
        entries.append({
            "name": f"MSI Claw A8 Center {key.upper()}",
            "source_event": {"gamepad": {"button": M_KEYS[key][0]}},
            "target_events": [] if target is None else [target],
        })
    try:
        if not entries:
            r = _busctl("call", IP_BUS, path, IP_IFACE, "LoadProfilePath", "s", base)
        else:
            lines = read_text(base, "").splitlines()
            idx = next((i for i, l in enumerate(lines) if l.rstrip() == "mapping:"), None)
            tail = lines[idx + 1:] if idx is not None else []
            if idx is None or any(l and not l[0].isspace() and not l.startswith(("-", "#")) for l in tail):
                decky.logger.error(f"InputPlumber profili beklenen bicimde degil: {base}")
                return False
            indent = next((mt.group(1) for mt in (re.match(r"(\s*)- ", l) for l in tail) if mt), "  ")
            # YAML, JSON'u da kabul eder: her eslemeyi tek satir JSON olarak ekle.
            text = "\n".join(lines) + "\n" + "\n".join(indent + "- " + json.dumps(e) for e in entries) + "\n"
            r = _busctl("call", IP_BUS, path, IP_IFACE, "LoadProfileFromYaml", "s", text)
    except (OSError, subprocess.SubprocessError) as e:
        decky.logger.error(f"InputPlumber profili yuklenemedi: {e}")
        return False
    if r.returncode != 0:
        decky.logger.error(f"InputPlumber profili yuklenemedi: {r.stderr.strip()}")
    return r.returncode == 0


def find_hid_msi_dir() -> str:
    for d in sorted(glob.glob("/sys/bus/hid/devices/*0DB0:1901*")):
        if os.path.exists(os.path.join(d, "gamepad_mode")) or os.path.exists(os.path.join(d, "button_m1")):
            return d
    return ""


def find_battery_dir() -> str:
    for d in sorted(glob.glob("/sys/class/power_supply/BAT*")):
        if os.path.isdir(d):
            return d
    return ""


def get_vram_info() -> dict:
    for card in sorted(glob.glob("/sys/class/drm/card*/device")):
        vram_total = read_int(os.path.join(card, "mem_info_vram_total"), 0)
        if vram_total > 0:
            vram_used = read_int(os.path.join(card, "mem_info_vram_used"), 0)
            gtt_total = read_int(os.path.join(card, "mem_info_gtt_total"), 0)
            gtt_used = read_int(os.path.join(card, "mem_info_gtt_used"), 0)
            gb = 1024 * 1024 * 1024
            return {
                "vram_used_gb": round(vram_used / gb, 2),
                "vram_total_gb": round(vram_total / gb, 1),
                "gtt_used_gb": round(gtt_used / gb, 2),
                "gtt_total_gb": round(gtt_total / gb, 1),
            }
    return {"vram_used_gb": 0, "vram_total_gb": 0, "gtt_used_gb": 0, "gtt_total_gb": 0}


def find_ff_events() -> list:
    events = []
    for ev in sorted(glob.glob("/dev/input/event*")):
        base = os.path.basename(ev)
        ff_cap = read_text(f"/sys/class/input/{base}/device/capabilities/ff", "0").strip()
        if ff_cap and any(c not in ("0", " ") for c in ff_cap):
            events.append(ev)
    return events


def trigger_rumble_sync() -> bool:
    EVIOCSFF = 0x40304580
    for ev in find_ff_events():
        try:
            fd = os.open(ev, os.O_RDWR | os.O_NONBLOCK)
            try:
                buf = bytearray(48)
                struct.pack_into("HhHHHHH", buf, 0, 0x50, -1, 0, 0, 0, 350, 0)
                struct.pack_into("HH", buf, 16, 45000, 45000)
                res = fcntl.ioctl(fd, EVIOCSFF, bytes(buf))
                eff_id = struct.unpack_from("Hh", res, 0)[1]
                os.write(fd, struct.pack("qqHHi", 0, 0, 0x15, eff_id, 1))
                time.sleep(0.35)
                os.write(fd, struct.pack("qqHHi", 0, 0, 0x15, eff_id, 0))
                return True
            finally:
                os.close(fd)
        except OSError:
            continue
    return False


PROFILE_KEYS = (
    "profile", "tdp", "boost", "smt", "fan_mode", "fan_pct", "rgb",
    "gamepad_mode", "mkeys_function", "m1", "m2", "rumble_left", "rumble_right",
    "m1_map", "m2_map", "tdp_ac", "sppt", "fppt", "fan_curve", "epp", "gpu_level", "gpu_max_mhz",
)


class Plugin:
    _active_app: str = "0"

    def _snapshot_sync(self) -> dict:
        """Donanimin su anki durumunu tam bir profil olarak okur."""
        snap: dict = {}
        if os.path.exists(PROFILE_PATH):
            snap["profile"] = read_text(PROFILE_PATH, "balanced")
        pl1 = read_int(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "current_value"), 0)
        if pl1 > 0:
            snap["tdp"] = pl1
        if os.path.exists(BOOST_PATH):
            snap["boost"] = read_text(BOOST_PATH, "1") == "1"
        if os.path.exists(SMT_PATH):
            snap["smt"] = read_text(SMT_PATH, "on") == "on"
        if find_hwmon("msi_wmi_platform"):
            snap["fan_mode"] = "auto"
            snap["fan_pct"] = 60
        led = find_led_dir()
        if led:
            rgb = [int(x) for x in read_text(os.path.join(led, "multi_intensity"), "255 0 0").split()[:3]] + [0, 0, 0]
            snap["rgb"] = {
                "enabled": read_text(os.path.join(led, "enabled"), "true") == "true",
                "effect": read_text(os.path.join(led, "effect"), "chroma"),
                "brightness": read_int(os.path.join(led, "brightness"), 21),
                "speed": read_int(os.path.join(led, "speed"), 10),
                "r": rgb[0], "g": rgb[1], "b": rgb[2],
            }
        hid = find_hid_msi_dir()
        if hid:
            snap["gamepad_mode"] = read_text(os.path.join(hid, "gamepad_mode"), "xinput")
            snap["mkeys_function"] = read_text(os.path.join(hid, "mkeys_function"), "disabled")
            snap["m1"] = read_text(os.path.join(hid, "button_m1"), "KEY_RIGHTBRACE")
            snap["m2"] = read_text(os.path.join(hid, "button_m2"), "KEY_LEFTBRACE")
            snap["rumble_left"] = read_int(os.path.join(hid, "rumble_intensity_left"), 50)
            snap["rumble_right"] = read_int(os.path.join(hid, "rumble_intensity_right"), 50)
        return snap

    def _active_scope(self, data: dict) -> dict:
        app = self._active_app
        return data["games"][app] if (app != "0" and app in data["games"]) else data["global"]

    def _settings_path(self) -> str:
        path = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")
        if not os.path.exists(path):
            # Eski adlarla kaydedilmis ayarlari bir kereligine tasi.
            parent = os.path.dirname(decky.DECKY_PLUGIN_SETTINGS_DIR.rstrip("/"))
            for old_name in ("Handheld Center", "claw-center"):
                old = os.path.join(parent, old_name, "settings.json")
                if os.path.exists(old):
                    try:
                        os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
                        shutil.copy2(old, path)
                        decky.logger.info(f"Ayarlar tasindi: {old}")
                    except OSError as e:
                        decky.logger.error(f"Ayar tasima hatasi: {e}")
                    break
        return path

    def _load_all(self) -> dict:
        path = self._settings_path()
        data: dict = {}
        try:
            if os.path.exists(path):
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if "global" not in data:
                    data = {"global": data}
        except Exception as e:
            decky.logger.error(f"Ayar okuma hatasi: {e}")
            data = {}
        data.setdefault("global", {})
        data.setdefault("games", {})
        return data

    def _save_all(self, data: dict) -> None:
        try:
            os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
            path = self._settings_path()
            tmp = f"{path}.tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        except Exception as e:
            decky.logger.error(f"Ayar kaydetme hatasi: {e}")

    def _save_scope(self, app_id: str, patch: dict) -> None:
        data = self._load_all()
        if app_id and app_id != "0" and app_id in data["games"]:
            data["games"][app_id].update(patch)
        else:
            data["global"].update(patch)
        self._save_all(data)

    def _apply_fan_sync(self, mode: str, custom_pct: int = 60, curve: list = None) -> bool:
        msi = find_hwmon("msi_wmi_platform")
        if not msi:
            return False
        if mode == "auto":
            ok1 = write_text(os.path.join(msi, "pwm1_enable"), "2")
            ok2 = write_text(os.path.join(msi, "pwm2_enable"), "2")
            return ok1 and ok2

        ok1 = write_text(os.path.join(msi, "pwm1_enable"), "1")
        ok2 = write_text(os.path.join(msi, "pwm2_enable"), "1")
        if not (ok1 or ok2):
            return False

        if mode == "curve" and curve:
            # Kullanici egrisi: 6 nokta (sicaklik, yuzde); termal koruma 80C'de %100.
            pts = sorted((int(t), int(p)) for t, p in curve)[:6]
            points = [(t, 255 if t >= 80 else int(max(0, min(100, p)) * 255 / 100)) for t, p in pts]
        elif mode == "custom":
            pwm_val = int(max(20, min(100, custom_pct)) * 255 / 100)
            # Termal koruma: 72C uzerinde en az %75, 80C uzerinde %100 fan
            points = [
                (40, pwm_val),
                (48, pwm_val),
                (56, pwm_val),
                (64, max(pwm_val, 150)),
                (72, max(pwm_val, 195)),
                (80, 255),
            ]
        else:
            points = FAN_PRESETS.get(mode, FAN_PRESETS["balanced"])

        for idx, (temp, pwm) in enumerate(points, start=1):
            for fan_id in ("pwm1", "pwm2"):
                t_path = os.path.join(msi, f"{fan_id}_auto_point{idx}_temp")
                p_path = os.path.join(msi, f"{fan_id}_auto_point{idx}_pwm")
                if os.path.exists(t_path):
                    write_text(t_path, str(temp))
                if os.path.exists(p_path):
                    write_text(p_path, str(pwm))
        return True

    def _apply_tdp_sync(self, val: int, switch_profile: bool = True, sppt: int = 0, fppt: int = 0) -> bool:
        """SPL'yi yazar. SPPT/FPPT verilmezse SPL+5 / SPL+10 (surucu sinirlarina kirpilir)."""
        if not os.path.isdir(FW_ATTR_DIR):
            return False
        choices = read_text(PROFILE_CHOICES_PATH, "").split()
        if switch_profile and "custom" in choices and read_text(PROFILE_PATH) != "custom":
            write_text(PROFILE_PATH, "custom")

        def clamp(attr: str, v: int, lo_default: int, hi_default: int) -> int:
            lo = read_int(os.path.join(FW_ATTR_DIR, attr, "min_value"), lo_default)
            hi = read_int(os.path.join(FW_ATTR_DIR, attr, "max_value"), hi_default)
            return max(lo, min(hi, int(v)))

        pl1 = clamp("ppt_pl1_spl", val, 7, 35)
        pl2 = clamp("ppt_pl2_sppt", max(pl1, sppt or pl1 + 5), 9, 40)
        pl3 = clamp("ppt_pl3_fppt", max(pl2, fppt or pl1 + 10), 10, 48)
        ok1 = write_text(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "current_value"), str(pl1))
        ok2 = write_text(os.path.join(FW_ATTR_DIR, "ppt_pl2_sppt", "current_value"), str(pl2))
        ok3 = write_text(os.path.join(FW_ATTR_DIR, "ppt_pl3_fppt", "current_value"), str(pl3))
        self._expected_spl = pl1
        return ok1 and ok2 and ok3

    def _effective_tdp(self, s: dict) -> int:
        """Sarj takiliyken ve profilde 'tdp_ac' varsa onu kullan."""
        if s.get("tdp_ac") and find_ac_online():
            return int(s["tdp_ac"])
        return int(s.get("tdp", 0) or 0)

    def _apply_scope_tdp(self, s: dict) -> bool:
        tdp = self._effective_tdp(s)
        if not tdp:
            return False
        return self._apply_tdp_sync(tdp, True, int(s.get("sppt") or 0), int(s.get("fppt") or 0))

    def _apply_epp_sync(self, epp: str) -> bool:
        ok = True
        for p in cpufreq_policies():
            f = os.path.join(p, "energy_performance_preference")
            if os.path.exists(f):
                ok &= write_if_changed(f, epp)
        return ok

    def _apply_gpu_sync(self, level: str, max_mhz: int = 0) -> bool:
        gpu = find_gpu_dir()
        if not gpu:
            return False
        lvl = os.path.join(gpu, "power_dpm_force_performance_level")
        if level != "manual":
            return write_if_changed(lvl, level)
        lo, hi = gpu_sclk_range(gpu)
        if not hi:
            return False
        ok = write_if_changed(lvl, "manual")
        od = os.path.join(gpu, "pp_od_clk_voltage")
        top = max(lo, min(hi, int(max_mhz or hi)))
        ok &= write_text(od, f"s 0 {lo}") and write_text(od, f"s 1 {top}") and write_text(od, "c")
        return ok

    def _apply_profile_sync(self, s: dict) -> None:
        # "custom" yazilamaz; asagidaki TDP yazimi surucuyu kendisi custom'a gecirir.
        if s.get("profile") not in (None, "custom") and os.path.exists(PROFILE_PATH):
            write_if_changed(PROFILE_PATH, s["profile"])
        if "tdp" in s and s.get("profile", "custom") == "custom":
            self._apply_scope_tdp(s)
        if "boost" in s and os.path.exists(BOOST_PATH):
            write_if_changed(BOOST_PATH, "1" if s["boost"] else "0")
        if "smt" in s and os.path.exists(SMT_PATH):
            write_if_changed(SMT_PATH, "on" if s["smt"] else "off")
        if "epp" in s:
            self._apply_epp_sync(s["epp"])
        if "gpu_level" in s:
            self._apply_gpu_sync(s["gpu_level"], int(s.get("gpu_max_mhz") or 0))
        if "fan_mode" in s:
            self._apply_fan_sync(s["fan_mode"], s.get("fan_pct", 60), s.get("fan_curve"))
        led_dir = find_led_dir()
        if "rgb" in s and led_dir:
            c = s["rgb"]
            write_if_changed(os.path.join(led_dir, "enabled"), "true" if c.get("enabled", True) else "false")
            if c.get("enabled", True):
                write_if_changed(os.path.join(led_dir, "effect"), c.get("effect", "chroma"))
                write_if_changed(os.path.join(led_dir, "brightness"), str(c.get("brightness", 21)))
                write_if_changed(os.path.join(led_dir, "speed"), str(c.get("speed", 10)))
                write_if_changed(os.path.join(led_dir, "multi_intensity"), f"{c.get('r', 255)} {c.get('g', 0)} {c.get('b', 0)}")
        self._apply_controller_sync(s)

    def _apply_controller_sync(self, s: dict) -> None:
        hid_dir = find_hid_msi_dir()
        if not hid_dir:
            return
        if "gamepad_mode" in s:
            write_if_changed(os.path.join(hid_dir, "gamepad_mode"), s["gamepad_mode"])
        ip = ip_device()
        if ip:
            # InputPlumber M tuslarini yalnizca varsayilan makro tuslari olarak tanir;
            # atama donanimda degil InputPlumber profilinde yapilir.
            write_if_changed(os.path.join(hid_dir, "mkeys_function"), "macro")
            for key, (_, hw_key) in M_KEYS.items():
                write_if_changed(os.path.join(hid_dir, f"button_{key}"), hw_key)
            if self._mkeys_managed():
                ip_apply_mkeys(ip, s.get("m1_map", "default"), s.get("m2_map", "default"))
        else:
            if "mkeys_function" in s:
                write_if_changed(os.path.join(hid_dir, "mkeys_function"), s["mkeys_function"])
            for key in ("m1", "m2"):
                if key in s:
                    write_if_changed(os.path.join(hid_dir, f"button_{key}"), s[key])
        if "rumble_left" in s:
            write_if_changed(os.path.join(hid_dir, "rumble_intensity_left"), str(int(s["rumble_left"])))
        if "rumble_right" in s:
            write_if_changed(os.path.join(hid_dir, "rumble_intensity_right"), str(int(s["rumble_right"])))

    def _mkeys_managed(self) -> bool:
        """Kullanici hic M1/M2 atamasi yaptiysa InputPlumber profilini biz yonetiriz."""
        data = self._load_all()
        scopes = [data["global"], *data["games"].values()]
        return any(k in sc for sc in scopes for k in ("m1_map", "m2_map"))

    def _get_telemetry_sync(self) -> dict:
        k10 = find_hwmon("k10temp")
        gpu = find_hwmon("amdgpu")
        msi = find_hwmon("msi_wmi_platform")
        bat_dir = find_battery_dir()
        return {
            "cpu_temp": round(read_int(os.path.join(k10, "temp1_input")) / 1000.0, 1) if k10 else 0.0,
            "gpu_temp": round(read_int(os.path.join(gpu, "temp1_input")) / 1000.0, 1) if gpu else 0.0,
            "fan1_rpm": read_int(os.path.join(msi, "fan1_input")) if msi else 0,
            "fan2_rpm": read_int(os.path.join(msi, "fan2_input")) if msi else 0,
            "bat_capacity": read_int(os.path.join(bat_dir, "capacity")) if bat_dir else 0,
            "bat_status": read_text(os.path.join(bat_dir, "status"), "-") if bat_dir else "-",
            "vram": get_vram_info(),
        }

    def _get_system_status_sync(self, app_id: str) -> dict:
        all_data = self._load_all()
        has_game_profile = bool(app_id and app_id != "0" and app_id in all_data["games"])
        scope = all_data["games"][app_id] if has_game_profile else all_data["global"]

        bat_dir = find_battery_dir()
        led_dir = find_led_dir()
        hid_dir = find_hid_msi_dir()
        msi_hw = find_hwmon("msi_wmi_platform")

        bat_health = 0.0
        if bat_dir:
            cf = read_int(os.path.join(bat_dir, "charge_full"), 0)
            cd = read_int(os.path.join(bat_dir, "charge_full_design"), 0)
            if cd <= 0:
                cf = read_int(os.path.join(bat_dir, "energy_full"), 0)
                cd = read_int(os.path.join(bat_dir, "energy_full_design"), 0)
            if cd > 0:
                bat_health = round((cf / cd) * 100.0, 1)

        rgb_parts = [int(x) for x in read_text(os.path.join(led_dir, "multi_intensity"), "255 0 0").split()[:3]] if led_dir else [255, 0, 0]
        while len(rgb_parts) < 3:
            rgb_parts.append(0)
        speed_range = read_text(os.path.join(led_dir, "speed_range"), "0-20").split("-") if led_dir else ["0", "20"]

        gpu_dir = find_gpu_dir()
        gpu_range = gpu_sclk_range(gpu_dir) if gpu_dir else (0, 0)
        ip = ip_device() if hid_dir else ""
        pl1_cur = read_int(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "current_value"), 0)
        rumble_range = read_text(os.path.join(hid_dir, "rumble_intensity_range"), "0-100").split("-") if hid_dir else ["0", "100"]

        return {
            "game_profile_count": len(all_data["games"]),
            "caps": {
                "tdp": os.path.isdir(FW_ATTR_DIR),
                "boost": os.path.exists(BOOST_PATH),
                "smt": os.path.exists(SMT_PATH),
                "fan": bool(msi_hw),
                "rgb": bool(led_dir),
                "controller": bool(hid_dir),
                "battery": bool(bat_dir),
                "charge_limit": bool(bat_dir and os.path.exists(os.path.join(bat_dir, "charge_control_end_threshold"))),
            },
            "has_game_profile": has_game_profile,
            "language": all_data["global"].get("language", "auto"),
            "desktop_on_shutdown": os.path.exists(SHUTDOWN_FLAG),
            "telemetry": self._get_telemetry_sync(),
            "device": {
                "product": read_text("/sys/class/dmi/id/product_name", "Bilinmeyen cihaz"),
                "bios": read_text("/sys/class/dmi/id/bios_version", "-"),
                "kernel": os.uname().release,
            },
            "profile": read_text(PROFILE_PATH, "balanced"),
            "profile_choices": read_text(PROFILE_CHOICES_PATH, "low-power balanced balanced-performance performance custom").split(),
            "tdp": pl1_cur if pl1_cur > 0 else scope.get("tdp", 20),
            "tdp_min": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "min_value"), 7),
            "tdp_max": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "max_value"), 35),
            "cpu": {
                "boost": read_text(BOOST_PATH, "1") == "1",
                "smt": read_text(SMT_PATH, "on") == "on",
            },
            "fan": {
                "mode": scope.get("fan_mode", "auto"),
                "pct": scope.get("fan_pct", 60),
                "curve": scope.get("fan_curve") or [[40, 30], [48, 40], [56, 55], [64, 70], [72, 85], [80, 100]],
            },
            "power": {
                "ac_online": find_ac_online(),
                "tdp_ac": int(scope.get("tdp_ac") or 0),
                "sppt": int(scope.get("sppt") or 0),
                "fppt": int(scope.get("fppt") or 0),
                "sppt_cur": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl2_sppt", "current_value"), 0),
                "fppt_cur": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl3_fppt", "current_value"), 0),
                "sppt_max": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl2_sppt", "max_value"), 40),
                "fppt_max": read_int(os.path.join(FW_ATTR_DIR, "ppt_pl3_fppt", "max_value"), 48),
                "epp": read_text(os.path.join(cpufreq_policies()[0], "energy_performance_preference"), "") if cpufreq_policies() else "",
                "epp_choices": [c for c in (read_text(os.path.join(cpufreq_policies()[0], "energy_performance_available_preferences"), "").split() if cpufreq_policies() else []) if c not in ("custom", "dynamic")],
                "gpu_level": read_text(os.path.join(gpu_dir, "power_dpm_force_performance_level"), "") if gpu_dir else "",
                "gpu_min": gpu_range[0],
                "gpu_max": gpu_range[1],
                "gpu_max_mhz": int(scope.get("gpu_max_mhz") or gpu_range[1]),
            },
            "controller": {
                "gamepad_mode": read_text(os.path.join(hid_dir, "gamepad_mode"), "xinput") if hid_dir else "xinput",
                "gamepad_modes": read_text(os.path.join(hid_dir, "gamepad_mode_index"), "xinput dinput desktop").split() if hid_dir else [],
                "mkeys_function": read_text(os.path.join(hid_dir, "mkeys_function"), "disabled") if hid_dir else "disabled",
                "mkeys_functions": read_text(os.path.join(hid_dir, "mkeys_function_index"), "macro disabled combination").split() if hid_dir else [],
                "m1": read_text(os.path.join(hid_dir, "button_m1"), "KEY_RIGHTBRACE") if hid_dir else "DISABLED",
                "m2": read_text(os.path.join(hid_dir, "button_m2"), "KEY_LEFTBRACE") if hid_dir else "DISABLED",
                "inputplumber": bool(ip),
                "m_targets": ip_targets(ip) if ip else [],
                "m1_map": scope.get("m1_map", "default"),
                "m2_map": scope.get("m2_map", "default"),
                "rumble_left": read_int(os.path.join(hid_dir, "rumble_intensity_left"), 50) if hid_dir else 50,
                "rumble_right": read_int(os.path.join(hid_dir, "rumble_intensity_right"), 50) if hid_dir else 50,
                "rumble_min": int(rumble_range[0]) if len(rumble_range) == 2 else 0,
                "rumble_max": int(rumble_range[1]) if len(rumble_range) == 2 else 100,
            },
            "battery": {
                "cycles": read_int(os.path.join(bat_dir, "cycle_count")) if bat_dir else 0,
                "health": bat_health,
                "charge_limit": read_int(os.path.join(bat_dir, "charge_control_end_threshold"), 100) if bat_dir else 100,
            },
            "rgb": {
                "enabled": read_text(os.path.join(led_dir, "enabled"), "true") == "true" if led_dir else False,
                "effect": read_text(os.path.join(led_dir, "effect"), "chroma") if led_dir else "chroma",
                "effects": read_text(os.path.join(led_dir, "effect_index"), "monocolor breathe chroma rainbow frostfire").split() if led_dir else [],
                "brightness": read_int(os.path.join(led_dir, "brightness"), 21) if led_dir else 0,
                "max_brightness": read_int(os.path.join(led_dir, "max_brightness"), 255) if led_dir else 255,
                "r": rgb_parts[0],
                "g": rgb_parts[1],
                "b": rgb_parts[2],
                "speed": read_int(os.path.join(led_dir, "speed"), 10) if led_dir else 10,
                "speed_min": int(speed_range[0]) if len(speed_range) == 2 else 0,
                "speed_max": int(speed_range[1]) if len(speed_range) == 2 else 20,
            },
        }

    async def get_telemetry(self) -> dict:
        return await asyncio.to_thread(self._get_telemetry_sync)

    async def get_system_status(self, app_id: str = "0") -> dict:
        return await asyncio.to_thread(self._get_system_status_sync, app_id)

    async def set_game_profile_enabled(self, app_id: str, enabled: bool, name: str = "") -> bool:
        def _run():
            if not app_id or app_id == "0":
                return False
            data = self._load_all()
            if enabled:
                if app_id not in data["games"]:
                    # Oyun profili, o anki gecerli ayarlardan baslar (genel + canli donanim)
                    base = {**self._snapshot_sync(), **{k: v for k, v in data["global"].items() if k in PROFILE_KEYS}}
                    data["games"][app_id] = base
                data["games"][app_id]["name"] = name or data["games"][app_id].get("name") or f"App {app_id}"
                self._save_all(data)
                self._apply_profile_sync(data["games"][app_id])
            else:
                data["games"].pop(app_id, None)
                self._save_all(data)
                self._apply_profile_sync(data["global"])
            return True
        return await asyncio.to_thread(_run)

    async def list_game_profiles(self) -> list:
        def _run():
            data = self._load_all()
            out = []
            for app_id, p in data["games"].items():
                out.append({
                    "app_id": app_id,
                    "name": p.get("name") or f"App {app_id}",
                    "profile": p.get("profile", "-"),
                    "tdp": p.get("tdp"),
                    "fan_mode": p.get("fan_mode", "auto"),
                    "active": app_id == self._active_app,
                })
            return sorted(out, key=lambda x: x["name"].lower())
        return await asyncio.to_thread(_run)

    async def delete_game_profile(self, app_id: str) -> bool:
        def _run():
            data = self._load_all()
            if data["games"].pop(app_id, None) is None:
                return False
            self._save_all(data)
            if app_id == self._active_app:
                self._apply_profile_sync(data["global"])
            return True
        return await asyncio.to_thread(_run)

    async def apply_active_profile(self, app_id: str) -> bool:
        def _run():
            self._active_app = app_id if app_id else "0"
            self._apply_profile_sync(self._active_scope(self._load_all()))
            return True
        return await asyncio.to_thread(_run)

    async def set_platform_profile(self, profile: str, app_id: str = "0") -> bool:
        def _run():
            ok = write_text(PROFILE_PATH, profile)
            if ok:
                self._save_scope(app_id, {"profile": profile})
            return ok
        return await asyncio.to_thread(_run)

    async def set_tdp(self, tdp: int, app_id: str = "0") -> bool:
        def _run():
            self._save_scope(app_id, {"profile": "custom", "tdp": int(tdp)})
            return self._apply_scope_tdp(self._scope_for(app_id))
        return await asyncio.to_thread(_run)

    async def set_tdp_ac(self, tdp_ac: int, app_id: str = "0") -> bool:
        """0 = sarjda ayri TDP kullanma."""
        def _run():
            self._save_scope(app_id, {"tdp_ac": int(tdp_ac)})
            return self._apply_scope_tdp(self._scope_for(app_id))
        return await asyncio.to_thread(_run)

    async def set_tdp_limits(self, sppt: int, fppt: int, app_id: str = "0") -> bool:
        """0 = otomatik (SPL+5 / SPL+10)."""
        def _run():
            self._save_scope(app_id, {"sppt": int(sppt), "fppt": int(fppt)})
            return self._apply_scope_tdp(self._scope_for(app_id))
        return await asyncio.to_thread(_run)

    async def set_epp(self, epp: str, app_id: str = "0") -> bool:
        def _run():
            ok = self._apply_epp_sync(epp)
            if ok:
                self._save_scope(app_id, {"epp": epp})
            return ok
        return await asyncio.to_thread(_run)

    async def set_gpu(self, level: str, max_mhz: int, app_id: str = "0") -> bool:
        def _run():
            ok = self._apply_gpu_sync(level, int(max_mhz))
            if ok:
                self._save_scope(app_id, {"gpu_level": level, "gpu_max_mhz": int(max_mhz)})
            return ok
        return await asyncio.to_thread(_run)

    async def set_fan_curve(self, curve: list, app_id: str = "0") -> bool:
        def _run():
            pts = [[int(t), int(p)] for t, p in curve][:6]
            ok = self._apply_fan_sync("curve", 60, pts)
            if ok:
                self._save_scope(app_id, {"fan_mode": "curve", "fan_curve": pts})
            return ok
        return await asyncio.to_thread(_run)

    def _scope_for(self, app_id: str) -> dict:
        data = self._load_all()
        if app_id and app_id != "0" and app_id in data["games"]:
            return data["games"][app_id]
        return data["global"]

    async def set_cpu_boost(self, enabled: bool, app_id: str = "0") -> bool:
        def _run():
            ok = write_text(BOOST_PATH, "1" if enabled else "0")
            if ok:
                self._save_scope(app_id, {"boost": enabled})
            return ok
        return await asyncio.to_thread(_run)

    async def set_smt(self, enabled: bool, app_id: str = "0") -> bool:
        def _run():
            ok = write_text(SMT_PATH, "on" if enabled else "off")
            if ok:
                self._save_scope(app_id, {"smt": enabled})
            return ok
        return await asyncio.to_thread(_run)

    async def set_fan(self, mode: str, pct: int, app_id: str = "0") -> bool:
        def _run():
            ok = self._apply_fan_sync(mode, pct)
            if ok:
                self._save_scope(app_id, {"fan_mode": mode, "fan_pct": int(pct)})
            return ok
        return await asyncio.to_thread(_run)

    def _ensure_shutdown_unit_sync(self) -> bool:
        """Kontrolcu modu servisini (acilista xinput, kapanista bayrak varsa desktop) kurar."""
        src = os.path.join(decky.DECKY_PLUGIN_DIR, "claw-mode")
        try:
            os.makedirs(SHUTDOWN_DIR, exist_ok=True)
            shutil.copy2(src, SHUTDOWN_SCRIPT)
            os.chmod(SHUTDOWN_SCRIPT, 0o755)
            if read_text(SHUTDOWN_UNIT, "") != SHUTDOWN_UNIT_TEXT.strip():
                with open(SHUTDOWN_UNIT, "w", encoding="utf-8") as f:
                    f.write(SHUTDOWN_UNIT_TEXT)
                if shutil.which("restorecon", path=CLEAN_ENV["PATH"]):
                    # SELinux (Bazzite/Fedora): yeni dosyalara dogru etiketleri ver.
                    subprocess.run(["restorecon", "-R", SHUTDOWN_DIR, SHUTDOWN_UNIT], env=CLEAN_ENV, timeout=30, check=False)
                subprocess.run(["systemctl", "daemon-reload"], env=CLEAN_ENV, timeout=30, check=False)
            # "enable --now" ExecStart'i calistirir (xinput), ExecStop'u degil: aninda desktop'a gecmez.
            r = subprocess.run(["systemctl", "enable", "--now", SHUTDOWN_UNIT_NAME],
                               env=CLEAN_ENV, timeout=30, capture_output=True, text=True)
            if r.returncode != 0:
                decky.logger.error(f"Kapanis servisi etkinlestirilemedi: {r.stderr.strip()}")
                return False
            return True
        except (OSError, subprocess.SubprocessError) as e:
            decky.logger.error(f"Kapanis servisi kurulamadi: {e}")
            return False

    async def set_desktop_on_shutdown(self, enabled: bool) -> bool:
        def _run():
            if enabled:
                if not self._ensure_shutdown_unit_sync():
                    return False
                try:
                    with open(SHUTDOWN_FLAG, "w", encoding="utf-8") as f:
                        f.write("1\n")
                except OSError as e:
                    decky.logger.error(f"Kapanis bayragi yazilamadi: {e}")
                    return False
            else:
                # Servisi durdurmak ExecStop'u calistirir; sadece bayragi kaldir.
                try:
                    os.remove(SHUTDOWN_FLAG)
                except FileNotFoundError:
                    pass
                except OSError as e:
                    decky.logger.error(f"Kapanis bayragi silinemedi: {e}")
                    return False
            return True
        return await asyncio.to_thread(_run)

    async def set_controller(
        self, gamepad_mode: str, mkeys_function: str, m1: str, m2: str, m1_map: str, m2_map: str,
        rumble_left: int, rumble_right: int, app_id: str = "0",
    ) -> bool:
        def _run():
            if not find_hid_msi_dir():
                return False
            patch = {
                "gamepad_mode": gamepad_mode,
                "rumble_left": int(rumble_left),
                "rumble_right": int(rumble_right),
            }
            if ip_device():
                patch.update({"m1_map": m1_map or "default", "m2_map": m2_map or "default"})
            else:
                patch.update({"mkeys_function": mkeys_function, "m1": m1, "m2": m2})
            self._save_scope(app_id, patch)
            self._apply_controller_sync(self._scope_for(app_id))
            return True
        return await asyncio.to_thread(_run)

    async def reset_controller(self) -> bool:
        """Kontrolcuyu desktop->xinput gecirip yeniden kur, InputPlumber'i yeniden baslat, ayarlari geri yukle."""
        def _run():
            script = os.path.join(decky.DECKY_PLUGIN_DIR, "claw-mode")
            env = CLEAN_ENV
            try:
                for mode in ("desktop", "xinput"):
                    subprocess.run(["/bin/bash", script, mode], env=env, timeout=40, check=False)
                subprocess.run(["systemctl", "try-restart", "inputplumber.service"], env=env, timeout=30, check=False)
            except (OSError, subprocess.SubprocessError) as e:
                decky.logger.error(f"Kontrolcu sifirlanamadi: {e}")
                return False
            time.sleep(3)  # InputPlumber cihazi yeniden bulsun
            self._apply_profile_sync(self._active_scope(self._load_all()))
            decky.logger.info("Kontrolcu sifirlandi.")
            return True
        return await asyncio.to_thread(_run)

    async def write_diagnostics(self) -> str:
        """Destek icin surucu durumlarini ve son logu tek dosyaya yazar; dosya yolunu dondurur."""
        def _run():
            lines = [f"MSI Claw A8 Center teshis - {time.strftime('%Y-%m-%d %H:%M:%S')}"]
            for f in ("/sys/class/dmi/id/product_name", "/sys/class/dmi/id/board_name",
                      "/sys/class/dmi/id/bios_version", "/etc/os-release"):
                lines.append(f"== {f}\n{read_text(f, '-')}")
            lines.append(f"== kernel\n{os.uname().release}")
            for f in [PROFILE_PATH, PROFILE_CHOICES_PATH, BOOST_PATH, SMT_PATH,
                      *sorted(glob.glob(os.path.join(FW_ATTR_DIR, "*", "current_value")))]:
                lines.append(f"{f} = {read_text(f, '-')}")
            hid = find_hid_msi_dir()
            for name in ("gamepad_mode", "mkeys_function", "button_m1", "button_m2",
                         "rumble_intensity_left", "rumble_intensity_right"):
                lines.append(f"hid-msi {name} = {read_text(os.path.join(hid, name), '-') if hid else '-'}")
            led = find_led_dir()
            lines.append(f"led = {led or '-'}")
            msi = find_hwmon("msi_wmi_platform")
            lines.append(f"fan hwmon = {msi or '-'}")
            ip = ip_device()
            lines.append(f"InputPlumber = {ip or '-'} profil={ip_get(ip, 'ProfileName') if ip else '-'}")
            lines.append(f"sarj = {'takili' if find_ac_online() else 'pil'}")
            logs = sorted(glob.glob(os.path.join(decky.DECKY_PLUGIN_LOG_DIR, "*.log")))
            if logs:
                lines.append(f"== son log ({logs[-1]})")
                lines.extend(read_text(logs[-1], "").splitlines()[-60:])
            pw_home = os.path.expanduser(f"~{decky.DECKY_USER}")
            out = os.path.join(pw_home, f"msi-claw-a8-center-teshis-{time.strftime('%Y%m%d-%H%M%S')}.txt")
            try:
                with open(out, "w", encoding="utf-8") as fh:
                    fh.write("\n".join(lines) + "\n")
                os.chown(out, *self._user_ids())
            except OSError as e:
                decky.logger.error(f"Teshis dosyasi yazilamadi: {e}")
                return ""
            return out
        return await asyncio.to_thread(_run)

    def _user_ids(self) -> tuple:
        import pwd
        pw = pwd.getpwnam(decky.DECKY_USER)
        return pw.pw_uid, pw.pw_gid

    async def test_rumble(self) -> bool:
        return await asyncio.to_thread(trigger_rumble_sync)

    async def set_language(self, language: str) -> bool:
        if language not in ("auto", "tr", "en"):
            return False
        def _run():
            data = self._load_all()
            data["global"]["language"] = language
            self._save_all(data)
            return True
        return await asyncio.to_thread(_run)

    async def set_charge_limit(self, limit: int) -> bool:
        def _run():
            bat_dir = find_battery_dir()
            if not bat_dir:
                return False
            val = max(60, min(100, int(limit)))
            ok = write_text(os.path.join(bat_dir, "charge_control_end_threshold"), str(val))
            if ok:
                data = self._load_all()
                data["global"]["charge_limit"] = val
                self._save_all(data)
            return ok
        return await asyncio.to_thread(_run)

    async def set_rgb(self, enabled: bool, effect: str, brightness: int, speed: int, r: int, g: int, b: int, app_id: str = "0") -> bool:
        def _run():
            led_dir = find_led_dir()
            if not led_dir:
                return False
            ok = write_text(os.path.join(led_dir, "enabled"), "true" if enabled else "false")
            if enabled:
                ok &= write_text(os.path.join(led_dir, "effect"), effect)
                ok &= write_text(os.path.join(led_dir, "brightness"), str(int(brightness)))
                ok &= write_text(os.path.join(led_dir, "speed"), str(int(speed)))
                ok &= write_text(os.path.join(led_dir, "multi_intensity"), f"{int(r)} {int(g)} {int(b)}")
            if ok:
                self._save_scope(app_id, {
                    "rgb": {"enabled": enabled, "effect": effect, "brightness": brightness, "speed": speed, "r": r, "g": g, "b": b}
                })
            return ok
        return await asyncio.to_thread(_run)

    async def _sleep_watcher(self):
        """Uykudan donus, sarj takma/cikarma ve TDP'nin disaridan degismesini izler."""
        last_wall = time.time()
        last_ac = find_ac_online()
        while True:
            await asyncio.sleep(5)
            now = time.time()
            data = self._load_all()
            scope = self._active_scope(data)
            if now - last_wall > 15:
                decky.logger.info(f"Uyku sonrasi profil yeniden uygulaniyor (app={self._active_app}).")
                await asyncio.to_thread(self._apply_profile_sync, scope)
            else:
                ac = find_ac_online()
                if ac != last_ac and scope.get("tdp_ac"):
                    decky.logger.info(f"Guc kaynagi degisti ({'sarj' if ac else 'pil'}), TDP uygulaniyor.")
                    await asyncio.to_thread(self._apply_scope_tdp, scope)
                elif scope.get("profile", "custom") == "custom" and getattr(self, "_expected_spl", 0):
                    cur = read_int(os.path.join(FW_ATTR_DIR, "ppt_pl1_spl", "current_value"), 0)
                    if cur and cur != self._expected_spl:
                        decky.logger.info(f"TDP disaridan degismis ({cur}W != {self._expected_spl}W), geri yaziliyor.")
                        await asyncio.to_thread(self._apply_scope_tdp, scope)
                last_ac = ac
            last_wall = now

    async def _main(self):
        data = self._load_all()
        # Genel profilde eksik anahtarlari canli donanimdan doldur; boylece oyundan
        # cikinca oyun profilindeki degerler genel profile "sizmaz".
        snap = await asyncio.to_thread(self._snapshot_sync)
        missing = {k: v for k, v in snap.items() if k not in data["global"]}
        if missing:
            data["global"].update(missing)
            self._save_all(data)
        await asyncio.to_thread(self._apply_profile_sync, data["global"])
        if "charge_limit" in data["global"]:
            bat_dir = find_battery_dir()
            if bat_dir:
                write_text(os.path.join(bat_dir, "charge_control_end_threshold"), str(data["global"]["charge_limit"]))
        if os.path.exists(SHUTDOWN_FLAG):
            # Eklenti guncellenince servis ve betik de guncel kalsin.
            await asyncio.to_thread(self._ensure_shutdown_unit_sync)
        self._watcher_task = asyncio.create_task(self._sleep_watcher())
        decky.logger.info("MSI Claw A8 Center baslatildi.")

    async def _uninstall(self):
        """Eklenti kaldirilinca kapanis servisini ve dosyalarini temizler."""
        def _run():
            # Once bayrak: "disable --now" ExecStop'u calistirir, desktop moduna gecmesin.
            try:
                os.remove(SHUTDOWN_FLAG)
            except OSError:
                pass
            if os.path.exists(SHUTDOWN_UNIT):
                subprocess.run(["systemctl", "disable", "--now", SHUTDOWN_UNIT_NAME], env=CLEAN_ENV, timeout=30, check=False)
                try:
                    os.remove(SHUTDOWN_UNIT)
                except OSError:
                    pass
                subprocess.run(["systemctl", "daemon-reload"], env=CLEAN_ENV, timeout=30, check=False)
            shutil.rmtree(SHUTDOWN_DIR, ignore_errors=True)
        await asyncio.to_thread(_run)
        decky.logger.info("MSI Claw A8 Center kaldirildi; kapanis servisi temizlendi.")

    async def _unload(self):
        if getattr(self, "_watcher_task", None):
            self._watcher_task.cancel()
        decky.logger.info("MSI Claw A8 Center kapatildi.")
