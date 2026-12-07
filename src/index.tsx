import { callable, definePlugin } from "@decky/api";
import {
  ButtonItem,
  DialogButton,
  DropdownItem,
  Field,
  Focusable,
  PanelSection,
  PanelSectionRow,
  Router,
  SliderField,
  ToggleField,
  staticClasses,
} from "@decky/ui";
import { useEffect, useRef, useState } from "react";
import { LANG_OPTIONS, Lang, setLang, t, tl } from "./i18n";
import { FaBolt, FaCog, FaFan, FaGamepad, FaMicrochip, FaPalette } from "react-icons/fa";

interface Telemetry {
  cpu_temp: number;
  gpu_temp: number;
  fan1_rpm: number;
  fan2_rpm: number;
  bat_capacity: number;
  bat_status: string;
  vram: { vram_used_gb: number; vram_total_gb: number; gtt_used_gb: number; gtt_total_gb: number };
}

interface GameProfileInfo {
  app_id: string;
  name: string;
  profile: string;
  tdp: number | null;
  fan_mode: string;
  active: boolean;
}

interface SystemStatus {
  game_profile_count: number;
  caps: {
    tdp: boolean; boost: boolean; smt: boolean; fan: boolean;
    rgb: boolean; controller: boolean; battery: boolean; charge_limit: boolean;
  };
  has_game_profile: boolean;
  language: Lang;
  desktop_on_shutdown: boolean;
  telemetry: Telemetry;
  device: { product: string; bios: string; kernel: string };
  profile: string;
  profile_choices: string[];
  tdp: number; tdp_min: number; tdp_max: number;
  cpu: { boost: boolean; smt: boolean };
  fan: { mode: string; pct: number; curve: [number, number][] };
  power: {
    ac_online: boolean; tdp_ac: number;
    sppt: number; fppt: number; sppt_cur: number; fppt_cur: number; sppt_max: number; fppt_max: number;
    epp: string; epp_choices: string[];
    gpu_level: string; gpu_min: number; gpu_max: number; gpu_max_mhz: number;
  };
  controller: {
    gamepad_mode: string; gamepad_modes: string[];
    mkeys_function: string; mkeys_functions: string[];
    m1: string; m2: string;
    inputplumber: boolean; m_targets: string[]; m1_map: string; m2_map: string;
    rumble_left: number; rumble_right: number; rumble_min: number; rumble_max: number;
  };
  battery: { cycles: number; health: number; charge_limit: number };
  rgb: {
    enabled: boolean; effect: string; effects: string[];
    brightness: number; max_brightness: number;
    r: number; g: number; b: number;
    speed: number; speed_min: number; speed_max: number;
  };
}

const getSystemStatus = callable<[string], SystemStatus>("get_system_status");
const getTelemetry = callable<[], Telemetry>("get_telemetry");
const setGameProfileEnabled = callable<[string, boolean, string], boolean>("set_game_profile_enabled");
const listGameProfiles = callable<[], GameProfileInfo[]>("list_game_profiles");
const deleteGameProfile = callable<[string], boolean>("delete_game_profile");
const applyActiveProfile = callable<[string], boolean>("apply_active_profile");
const setPlatformProfile = callable<[string, string], boolean>("set_platform_profile");
const setTdp = callable<[number, string], boolean>("set_tdp");
const setCpuBoost = callable<[boolean, string], boolean>("set_cpu_boost");
const setSmt = callable<[boolean, string], boolean>("set_smt");
const setFan = callable<[string, number, string], boolean>("set_fan");
const setDesktopOnShutdown = callable<[boolean], boolean>("set_desktop_on_shutdown");
const setController = callable<[string, string, string, string, string, string, number, number, string], boolean>("set_controller");
const resetController = callable<[], boolean>("reset_controller");
const writeDiagnostics = callable<[], string>("write_diagnostics");
const setTdpAc = callable<[number, string], boolean>("set_tdp_ac");
const setTdpLimits = callable<[number, number, string], boolean>("set_tdp_limits");
const setEpp = callable<[string, string], boolean>("set_epp");
const setGpu = callable<[string, number, string], boolean>("set_gpu");
const setFanCurve = callable<[[number, number][], string], boolean>("set_fan_curve");
const testRumble = callable<[], boolean>("test_rumble");
const setLanguage = callable<[Lang], boolean>("set_language");
const setChargeLimit = callable<[number], boolean>("set_charge_limit");
const setRgb = callable<[boolean, string, number, number, number, number, number, string], boolean>("set_rgb");

const PROFILE_LABELS: Record<string, string> = {
  "low-power": "Sessiz",
  "balanced": "Dengeli",
  "balanced-performance": "Dengeli Performans",
  "performance": "Performans",
  "custom": "Özel TDP",
};

const GAMEPAD_MODE_LABELS: Record<string, string> = {
  xinput: "Gamepad (XInput)",
  dinput: "DInput Modu",
  desktop: "Masaüstü (Donanımsal)",
};

const MKEY_FN_LABELS: Record<string, string> = {
  macro: "Özel Atama (Makro)",
  combination: "MSI Kısayol (Kombinasyon)",
  disabled: "Devre Dışı",
};

const FAN_MODES = [
  { data: "auto", label: "Otomatik (BIOS)" },
  { data: "quiet", label: "Sessiz Eğri" },
  { data: "balanced", label: "Dengeli Eğri" },
  { data: "boost", label: "Cooler Boost (%100)" },
  { data: "custom", label: "Sabit Hız (Termal Korumalı)" },
  { data: "curve", label: "Özel Eğri (6 Nokta)" },
];

const EPP_LABELS: Record<string, string> = {
  default: "Varsayılan",
  performance: "Performans",
  balance_performance: "Dengeli Performans",
  balance_power: "Dengeli Tasarruf",
  power: "Tasarruf",
};

const GPU_LEVELS = [
  { data: "auto", label: "Otomatik" },
  { data: "low", label: "Düşük (Tasarruf)" },
  { data: "high", label: "Yüksek (Sabit Maks)" },
  { data: "manual", label: "Maks. Frekans Sınırı" },
];

const GAMEPAD_BUTTON_LABELS: Record<string, string> = {
  South: "A", East: "B", West: "X", North: "Y",
  LeftBumper: "LB", RightBumper: "RB", LeftTrigger: "LT", RightTrigger: "RT",
  LeftStick: "L3", RightStick: "R3", Start: "Start (Menü)", Select: "Select (Görünüm)",
  Guide: "Steam / Guide", QuickAccess: "Hızlı Erişim (...)", Screenshot: "Ekran Görüntüsü",
  DPadUp: "Yön Yukarı", DPadDown: "Yön Aşağı", DPadLeft: "Yön Sol", DPadRight: "Yön Sağ",
  LeftPaddle1: "L4 (Sol Arka 1)", LeftPaddle2: "L5 (Sol Arka 2)",
  RightPaddle1: "R4 (Sağ Arka 1)", RightPaddle2: "R5 (Sağ Arka 2)",
};

const targetLabel = (cap: string) => {
  const p = cap.split(":");
  if (p[0] === "Gamepad") return `Gamepad: ${t(GAMEPAD_BUTTON_LABELS[p[2]] || p[2])}`;
  if (p[0] === "Mouse") return t("Fare: {b}", { b: p[2] });
  if (p[0] === "Keyboard") return t("Klavye: {k}", { k: p[1].replace(/^Key/, "") });
  return cap;
};

const mkeyOptions = (targets: string[]) => {
  const rank = (c: string) => (c.startsWith("Gamepad") ? 0 : c.startsWith("Mouse") ? 1 : 2);
  return [
    { data: "default", label: t("Steam arka tuşu (varsayılan)") },
    { data: "disabled", label: t("Devre dışı") },
    ...targets
      .filter((c) => !c.endsWith("Touch"))
      .sort((a, b) => rank(a) - rank(b) || targetLabel(a).localeCompare(targetLabel(b)))
      .map((c) => ({ data: c, label: targetLabel(c) })),
  ];
};

const MKEY_OPTIONS = [
  { data: "KEY_RIGHTBRACE", label: "Varsayılan Sağ (])" },
  { data: "KEY_LEFTBRACE", label: "Varsayılan Sol ([)" },
  { data: "BTN_SOUTH", label: "A Tuşu" },
  { data: "BTN_EAST", label: "B Tuşu" },
  { data: "BTN_WEST", label: "X Tuşu" },
  { data: "BTN_NORTH", label: "Y Tuşu" },
  { data: "BTN_TL", label: "LB" },
  { data: "BTN_TR", label: "RB" },
  { data: "BTN_THUMBL", label: "L3 (Sol Analog)" },
  { data: "BTN_THUMBR", label: "R3 (Sağ Analog)" },
  { data: "BTN_TL2", label: "LT" },
  { data: "BTN_TR2", label: "RT" },
  { data: "KEY_ESC", label: "ESC" },
  { data: "KEY_TAB", label: "TAB" },
  { data: "KEY_ENTER", label: "ENTER" },
  { data: "KEY_SPACE", label: "SPACE" },
  { data: "KEY_F12", label: "F12 (Ekran Görüntüsü)" },
  { data: "MD_VOL_UP", label: "Ses Aç" },
  { data: "MD_VOL_DOWN", label: "Ses Kıs" },
  { data: "MD_VOL_MUTE", label: "Sesi Kapat" },
  { data: "DISABLED", label: "Devre Dışı" },
];

const RGB_PRESETS = [
  { id: "red", name: "MSI Kırmızı", r: 255, g: 15, b: 15 },
  { id: "cyan", name: "Camgöbeği", r: 0, g: 220, b: 255 },
  { id: "purple", name: "Mor", r: 170, g: 0, b: 255 },
  { id: "green", name: "Yeşil", r: 0, g: 255, b: 80 },
  { id: "orange", name: "Turuncu", r: 255, g: 110, b: 0 },
  { id: "white", name: "Beyaz", r: 255, g: 255, b: 255 },
  { id: "custom", name: "Özel Renk", r: -1, g: -1, b: -1 },
];

function gameImageCandidates(appId: string): string[] {
  const urls: string[] = [];
  try {
    const store = (window as any).appStore;
    const overview = store?.GetAppOverviewByAppID?.(Number(appId));
    const icon = overview && store?.GetIconURLForApp?.(overview);
    if (icon) urls.push(icon);
  } catch {}
  urls.push(`/assets/${appId}/library_600x900.jpg`, `/assets/${appId}_library_600x900.jpg`);
  return urls;
}

function GameThumb({ appId }: { appId: string }) {
  const [candidates] = useState(() => gameImageCandidates(appId));
  const [idx, setIdx] = useState(0);
  const boxStyle = { width: "32px", height: "32px", flexShrink: 0, borderRadius: "4px" };
  if (idx >= candidates.length) {
    return <div style={{ ...boxStyle, backgroundColor: "rgba(255,255,255,0.1)" }} />;
  }
  return (
    <img
      src={candidates[idx]}
      onError={() => setIdx(idx + 1)}
      style={{ ...boxStyle, objectFit: "cover" }}
    />
  );
}

const TDP_QUICK = [8, 15, 25];
const DEBOUNCE_MS = 300;

type TabKey = "perf" | "rgb" | "fan" | "ctrl" | "bat";
let savedActiveTab: TabKey = "perf";
// Dropdown kapanınca panel yeniden kurulabiliyor; açık bölümler kaybolmasın.
const savedOpen = { advanced: false, customRgb: false };

function Content() {
  const runningApp = Router.MainRunningApp;
  const appId = runningApp?.appid ? String(runningApp.appid) : "0";
  const appName = runningApp?.display_name || t("Genel Profil");

  const [st, setSt] = useState<SystemStatus | null>(null);
  const [loadErr, setLoadErr] = useState<string>("");
  const [actionErr, setActionErr] = useState<string>("");
  const [tab, setTabState] = useState<TabKey>(savedActiveTab);
  const [showAdvanced, setShowAdvancedState] = useState(savedOpen.advanced);
  const setShowAdvanced = (v: boolean) => {
    savedOpen.advanced = v;
    setShowAdvancedState(v);
  };
  const [diagPath, setDiagPath] = useState("");
  const [showCustomRgb, setShowCustomRgbState] = useState<boolean>(savedOpen.customRgb);
  const setShowCustomRgb = (v: boolean) => {
    savedOpen.customRgb = v;
    setShowCustomRgbState(v);
  };
  const [profiles, setProfiles] = useState<GameProfileInfo[] | null>(null);

  const loadProfiles = async () => {
    try {
      setProfiles(await listGameProfiles());
    } catch {
      setProfiles([]);
    }
  };

  const setTab = (next: TabKey) => {
    savedActiveTab = next;
    setTabState(next);
  };

  const loadAll = async () => {
    try {
      setLoadErr("");
      const status = await getSystemStatus(appId);
      setLang(status.language);
      setSt(status);
    } catch (e: any) {
      setLoadErr(String(e || t("Arka plan servisine ulaşılamadı.")));
    }
  };

  useEffect(() => {
    loadAll();
  }, [appId]);

  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const tel = await getTelemetry();
        setSt((prev) => (prev ? { ...prev, telemetry: tel } : prev));
      } catch {}
    }, 2500);
    return () => clearInterval(id);
  }, []);

  const runAction = async (fn: () => Promise<boolean>, errText: string) => {
    let ok = false;
    try {
      ok = await fn();
    } catch {}
    setActionErr(ok ? "" : t(errText));
    return ok;
  };

  // Slider'lar sürüklenirken her adımda donanıma/diske yazmamak için:
  // arayüz anında güncellenir, son değer DEBOUNCE_MS sonra tek seferde gönderilir.
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<string, () => Promise<boolean>>>({});
  useEffect(() => () => {
    // Panel kapanırken bekleyen son değerleri kaybetme: hemen gönder.
    Object.values(timers.current).forEach(clearTimeout);
    Object.values(pending.current).forEach((fn) => fn().catch(() => {}));
    timers.current = {};
    pending.current = {};
  }, []);
  const debounced = (key: string, fn: () => Promise<boolean>, errText: string) => {
    clearTimeout(timers.current[key]);
    pending.current[key] = fn;
    timers.current[key] = setTimeout(() => {
      delete timers.current[key];
      delete pending.current[key];
      runAction(fn, errText);
    }, DEBOUNCE_MS);
  };

  if (loadErr) {
    return (
      <PanelSection title="MSI Claw A8 Center">
        <PanelSectionRow><Field label={t("Bağlantı Hatası")}>{loadErr}</Field></PanelSectionRow>
        <PanelSectionRow><ButtonItem layout="below" onClick={loadAll}>{t("Tekrar Dene")}</ButtonItem></PanelSectionRow>
      </PanelSection>
    );
  }

  if (!st) {
    return (
      <PanelSection title="MSI Claw A8 Center">
        <PanelSectionRow><Field label={t("Durum")}>{t("Yükleniyor...")}</Field></PanelSectionRow>
      </PanelSection>
    );
  }

  const updateRgb = (patch: Partial<SystemStatus["rgb"]>) => {
    const next = { ...st.rgb, ...patch };
    setSt({ ...st, rgb: next });
    debounced(
      "rgb",
      () => setRgb(next.enabled, next.effect, next.brightness, next.speed, next.r, next.g, next.b, appId),
      "RGB ayarı uygulanamadı."
    );
  };

  const updateCtrl = (patch: Partial<SystemStatus["controller"]>) => {
    const next = { ...st.controller, ...patch };
    setSt({ ...st, controller: next });
    debounced(
      "ctrl",
      () => setController(
        next.gamepad_mode, next.mkeys_function, next.m1, next.m2, next.m1_map, next.m2_map,
        next.rumble_left, next.rumble_right, appId,
      ),
      "Kontrolcü ayarı uygulanamadı."
    );
  };

  const applyTdp = (val: number, immediate = false) => {
    setSt({ ...st, tdp: val, profile: "custom" });
    if (immediate) {
      clearTimeout(timers.current["tdp"]);
      delete pending.current["tdp"];
      runAction(() => setTdp(val, appId), "TDP değeri yazılamadı.");
    } else {
      debounced("tdp", () => setTdp(val, appId), "TDP değeri yazılamadı.");
    }
  };

  const tdpQuick = Array.from(new Set([...TDP_QUICK, st.tdp_max]))
    .filter((v) => v >= st.tdp_min && v <= st.tdp_max)
    .sort((a, b) => a - b);

  const matchedPreset = RGB_PRESETS.find((p) => p.r === st.rgb.r && p.g === st.rgb.g && p.b === st.rgb.b)?.id || "custom";

  const tabBtnStyle = (active: boolean) => ({
    flex: 1,
    minWidth: 0,
    padding: "8px 2px",
    fontSize: "16px",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    fontWeight: active ? "bold" : "normal",
    backgroundColor: active ? "#1a9fff" : "rgba(255,255,255,0.08)",
    color: "#ffffff",
  });

  return (
    <>
      <PanelSection>
        <PanelSectionRow>
          <Focusable flow-children="row" style={{ display: "flex", gap: "4px", width: "100%" }}>
            <DialogButton style={tabBtnStyle(tab === "perf")} onClick={() => setTab("perf")}><FaBolt /></DialogButton>
            {st.caps.rgb && <DialogButton style={tabBtnStyle(tab === "rgb")} onClick={() => setTab("rgb")}><FaPalette /></DialogButton>}
            {st.caps.fan && <DialogButton style={tabBtnStyle(tab === "fan")} onClick={() => setTab("fan")}><FaFan /></DialogButton>}
            {st.caps.controller && <DialogButton style={tabBtnStyle(tab === "ctrl")} onClick={() => setTab("ctrl")}><FaGamepad /></DialogButton>}
            <DialogButton style={tabBtnStyle(tab === "bat")} onClick={() => setTab("bat")}><FaCog /></DialogButton>
          </Focusable>
        </PanelSectionRow>
        <PanelSectionRow>
          <Field label={t("Sıcaklık")}>CPU: {st.telemetry.cpu_temp}°C • GPU: {st.telemetry.gpu_temp}°C</Field>
        </PanelSectionRow>
        {st.caps.fan && (
          <PanelSectionRow>
            <Field label={t("Fan Devri")}>{st.telemetry.fan1_rpm} / {st.telemetry.fan2_rpm} RPM</Field>
          </PanelSectionRow>
        )}
        {appId !== "0" && (
          <PanelSectionRow>
            <ToggleField
              label={t("Oyuna Özel Profil")}
              description={appName}
              checked={st.has_game_profile}
              onChange={async (v) => {
                await runAction(() => setGameProfileEnabled(appId, v, appName), "Oyun profili değiştirilemedi.");
                loadAll();
                if (profiles) loadProfiles();
              }}
            />
          </PanelSectionRow>
        )}
        <PanelSectionRow>
          <Field label={t("Düzenlenen Profil")} bottomSeparator="none">
            <span style={{
              padding: "2px 8px",
              borderRadius: "10px",
              fontSize: "12px",
              fontWeight: "bold",
              backgroundColor: st.has_game_profile ? "#1a9fff" : "rgba(255,255,255,0.15)",
            }}>
              {st.has_game_profile ? appName : t("Genel")}
            </span>
          </Field>
        </PanelSectionRow>
        {actionErr && (
          <PanelSectionRow>
            <Field label={t("Uyarı")}>{actionErr}</Field>
          </PanelSectionRow>
        )}
      </PanelSection>

      {tab === "perf" && (
        <PanelSection title={t("Performans ve TDP")}>
          <PanelSectionRow>
            <DropdownItem
              label={t("Güç Senaryosu")}
              rgOptions={st.profile_choices.map((p) => ({ data: p, label: t(PROFILE_LABELS[p] || p) }))}
              selectedOption={st.profile}
              onChange={async (opt) => {
                setSt({ ...st, profile: opt.data });
                await runAction(() => setPlatformProfile(opt.data, appId), "Güç senaryosu uygulanamadı.");
              }}
            />
          </PanelSectionRow>
          {st.caps.tdp && (
            <PanelSectionRow>
              <SliderField
                label={t("TDP Limiti (Watt)")}
                value={st.tdp}
                min={st.tdp_min}
                max={st.tdp_max}
                step={1}
                showValue
                onChange={(val) => applyTdp(val)}
              />
            </PanelSectionRow>
          )}
          {st.caps.tdp && (
            <PanelSectionRow>
              <Focusable flow-children="row" style={{ display: "flex", gap: "4px", width: "100%" }}>
                {tdpQuick.map((w) => {
                  const active = st.profile === "custom" && st.tdp === w;
                  return (
                    <DialogButton
                      key={w}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: "6px 2px",
                        fontSize: "12px",
                        fontWeight: active ? "bold" : "normal",
                        backgroundColor: active ? "#1a9fff" : "rgba(255,255,255,0.08)",
                        color: "#ffffff",
                      }}
                      onClick={() => applyTdp(w, true)}
                    >
                      {w === st.tdp_max ? t("Maks {w}W", { w }) : `${w}W`}
                    </DialogButton>
                  );
                })}
              </Focusable>
            </PanelSectionRow>
          )}
          {st.caps.tdp && (
            <PanelSectionRow>
              <ToggleField
                label={t("Şarjda Ayrı TDP")}
                description={t(st.power.ac_online ? "Şu an şarjda. Şarj takılınca/çıkınca otomatik geçer." : "Şu an pilde. Şarj takılınca/çıkınca otomatik geçer.")}
                checked={st.power.tdp_ac > 0}
                onChange={async (v) => {
                  const val = v ? Math.min(st.tdp_max, Math.max(st.tdp, 25)) : 0;
                  setSt({ ...st, power: { ...st.power, tdp_ac: val } });
                  await runAction(() => setTdpAc(val, appId), "Şarj TDP'si ayarlanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {st.caps.tdp && st.power.tdp_ac > 0 && (
            <PanelSectionRow>
              <SliderField
                label={t("Şarjdayken TDP (Watt)")}
                value={st.power.tdp_ac}
                min={st.tdp_min}
                max={st.tdp_max}
                step={1}
                showValue
                onChange={(v) => {
                  setSt({ ...st, power: { ...st.power, tdp_ac: v } });
                  debounced("tdp_ac", () => setTdpAc(v, appId), "Şarj TDP'si ayarlanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {st.caps.tdp && (
            <PanelSectionRow>
              <ToggleField
                label={t("Gelişmiş Güç Ayarları")}
                description={t("SPPT/FPPT sınırları, CPU enerji tercihi, GPU")}
                checked={showAdvanced}
                onChange={setShowAdvanced}
              />
            </PanelSectionRow>
          )}
          {showAdvanced && st.caps.tdp && (
            <>
              <PanelSectionRow>
                <SliderField
                  label={t("SPPT – Kısa Süreli Güç (0 = otomatik, şu an {w}W)", { w: st.power.sppt_cur })}
                  value={st.power.sppt}
                  min={0}
                  max={st.power.sppt_max}
                  step={1}
                  showValue
                  onChange={(v) => {
                    setSt({ ...st, power: { ...st.power, sppt: v } });
                    debounced("limits", () => setTdpLimits(v, st.power.fppt, appId), "Güç sınırı yazılamadı.");
                  }}
                />
              </PanelSectionRow>
              <PanelSectionRow>
                <SliderField
                  label={t("FPPT – Anlık Güç (0 = otomatik, şu an {w}W)", { w: st.power.fppt_cur })}
                  value={st.power.fppt}
                  min={0}
                  max={st.power.fppt_max}
                  step={1}
                  showValue
                  onChange={(v) => {
                    setSt({ ...st, power: { ...st.power, fppt: v } });
                    debounced("limits", () => setTdpLimits(st.power.sppt, v, appId), "Güç sınırı yazılamadı.");
                  }}
                />
              </PanelSectionRow>
            </>
          )}
          {showAdvanced && st.power.epp_choices.length > 0 && (
            <PanelSectionRow>
              <DropdownItem
                label={t("CPU Enerji Tercihi (EPP)")}
                rgOptions={st.power.epp_choices.map((c) => ({ data: c, label: t(EPP_LABELS[c] || c) }))}
                selectedOption={st.power.epp}
                onChange={async (opt) => {
                  setSt({ ...st, power: { ...st.power, epp: opt.data } });
                  await runAction(() => setEpp(opt.data, appId), "Enerji tercihi uygulanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {showAdvanced && st.power.gpu_level !== "" && (
            <PanelSectionRow>
              <DropdownItem
                label={t("GPU Modu")}
                rgOptions={tl(GPU_LEVELS.filter((l) => l.data !== "manual" || st.power.gpu_max > 0))}
                selectedOption={st.power.gpu_level}
                onChange={async (opt) => {
                  setSt({ ...st, power: { ...st.power, gpu_level: opt.data } });
                  await runAction(() => setGpu(opt.data, st.power.gpu_max_mhz, appId), "GPU modu uygulanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {showAdvanced && st.power.gpu_level === "manual" && (
            <PanelSectionRow>
              <SliderField
                label={t("GPU Maks. Frekans (MHz)")}
                value={st.power.gpu_max_mhz}
                min={st.power.gpu_min}
                max={st.power.gpu_max}
                step={100}
                showValue
                onChange={(v) => {
                  setSt({ ...st, power: { ...st.power, gpu_max_mhz: v } });
                  debounced("gpu", () => setGpu("manual", v, appId), "GPU frekansı uygulanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {st.caps.boost && (
            <PanelSectionRow>
              <ToggleField
                label={t("CPU Boost")}
                checked={st.cpu.boost}
                onChange={async (v) => {
                  setSt({ ...st, cpu: { ...st.cpu, boost: v } });
                  await runAction(() => setCpuBoost(v, appId), "CPU Boost değiştirilemedi.");
                }}
              />
            </PanelSectionRow>
          )}
          {st.caps.smt && (
            <PanelSectionRow>
              <ToggleField
                label={t("SMT (Çoklu İzlek)")}
                checked={st.cpu.smt}
                onChange={async (v) => {
                  setSt({ ...st, cpu: { ...st.cpu, smt: v } });
                  await runAction(() => setSmt(v, appId), "SMT değiştirilemedi.");
                }}
              />
            </PanelSectionRow>
          )}
        </PanelSection>
      )}

      {tab === "rgb" && st.caps.rgb && (
        <PanelSection title={t("Mystic Light (RGB)")}>
          <PanelSectionRow>
            <ToggleField
              label={t("Joystick Aydınlatma")}
              checked={st.rgb.enabled}
              onChange={(v) => updateRgb({ enabled: v })}
            />
          </PanelSectionRow>
          {st.rgb.enabled && (
            <>
              <PanelSectionRow>
                <DropdownItem
                  label={t("Efekt")}
                  rgOptions={st.rgb.effects.map((e) => ({ data: e, label: e.toUpperCase() }))}
                  selectedOption={st.rgb.effect}
                  onChange={(opt) => updateRgb({ effect: opt.data })}
                />
              </PanelSectionRow>
              <PanelSectionRow>
                <SliderField
                  label={t("Parlaklık")}
                  value={st.rgb.brightness}
                  min={0}
                  max={st.rgb.max_brightness}
                  step={1}
                  showValue
                  onChange={(v) => updateRgb({ brightness: v })}
                />
              </PanelSectionRow>
              <PanelSectionRow>
                <SliderField
                  label={t("Animasyon Hızı")}
                  value={st.rgb.speed}
                  min={st.rgb.speed_min}
                  max={st.rgb.speed_max}
                  step={1}
                  showValue
                  onChange={(v) => updateRgb({ speed: v })}
                />
              </PanelSectionRow>
              <PanelSectionRow>
                <DropdownItem
                  label={t("Renk Paleti")}
                  rgOptions={RGB_PRESETS.map((p) => ({ data: p.id, label: t(p.name) }))}
                  selectedOption={matchedPreset}
                  onChange={(opt) => {
                    const p = RGB_PRESETS.find((x) => x.id === opt.data);
                    if (p && p.r >= 0) {
                      updateRgb({ r: p.r, g: p.g, b: p.b });
                    } else {
                      setShowCustomRgb(true);
                    }
                  }}
                />
              </PanelSectionRow>
              <PanelSectionRow>
                <ToggleField
                  label={t("Özel R / G / B Ayarı")}
                  checked={showCustomRgb}
                  onChange={setShowCustomRgb}
                />
              </PanelSectionRow>
              {showCustomRgb && (
                <>
                  <PanelSectionRow><SliderField label={t("Kırmızı")} value={st.rgb.r} min={0} max={255} step={5} showValue onChange={(v) => updateRgb({ r: v })} /></PanelSectionRow>
                  <PanelSectionRow><SliderField label={t("Yeşil")} value={st.rgb.g} min={0} max={255} step={5} showValue onChange={(v) => updateRgb({ g: v })} /></PanelSectionRow>
                  <PanelSectionRow><SliderField label={t("Mavi")} value={st.rgb.b} min={0} max={255} step={5} showValue onChange={(v) => updateRgb({ b: v })} /></PanelSectionRow>
                </>
              )}
            </>
          )}
        </PanelSection>
      )}

      {tab === "fan" && st.caps.fan && (
        <PanelSection title={t("Fan")}>
          <PanelSectionRow>
            <DropdownItem
              label={t("Fan Profili")}
              rgOptions={tl(FAN_MODES)}
              selectedOption={st.fan.mode}
              onChange={async (opt) => {
                setSt({ ...st, fan: { ...st.fan, mode: opt.data } });
                await runAction(
                  () => (opt.data === "curve" ? setFanCurve(st.fan.curve, appId) : setFan(opt.data, st.fan.pct, appId)),
                  "Fan profili uygulanamadı.",
                );
              }}
            />
          </PanelSectionRow>
          {st.fan.mode === "custom" && (
            <PanelSectionRow>
              <SliderField
                label={t("Taban Fan Hızı (%)")}
                value={st.fan.pct}
                min={20}
                max={100}
                step={5}
                showValue
                onChange={(v) => {
                  setSt({ ...st, fan: { ...st.fan, pct: v } });
                  debounced("fan", () => setFan("custom", v, appId), "Fan hızı uygulanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          {st.fan.mode === "curve" &&
            st.fan.curve.map(([temp, pct], i) => (
              <PanelSectionRow key={temp}>
                <SliderField
                  label={temp >= 80 ? t("{c}°C (koruma: %100)", { c: temp }) : `${temp}°C`}
                  value={temp >= 80 ? 100 : pct}
                  min={0}
                  max={100}
                  step={5}
                  showValue
                  disabled={temp >= 80}
                  onChange={(v) => {
                    // Eğri bir sonraki noktadan yüksek olmasın, öncekinden düşük olmasın.
                    const curve = st.fan.curve.map(([t, p], j): [number, number] =>
                      j === i ? [t, v] : j < i ? [t, Math.min(p, v)] : [t, Math.max(p, v)]);
                    setSt({ ...st, fan: { ...st.fan, curve } });
                    debounced("fan", () => setFanCurve(curve, appId), "Fan eğrisi uygulanamadı.");
                  }}
                />
              </PanelSectionRow>
            ))}
        </PanelSection>
      )}

      {tab === "ctrl" && st.caps.controller && (
        <PanelSection title={t("Kontrolcü (M1/M2 ve Titreşim)")}>
          <PanelSectionRow>
            <ToggleField
              label={t("Kapanışta fare moduna al")}
              checked={st.desktop_on_shutdown}
              onChange={async (v) => {
                setSt({ ...st, desktop_on_shutdown: v });
                await runAction(() => setDesktopOnShutdown(v), "Kapanış ayarı uygulanamadı.");
              }}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <DropdownItem
              label={t("Kontrolcü Modu")}
              rgOptions={st.controller.gamepad_modes.map((m) => ({ data: m, label: t(GAMEPAD_MODE_LABELS[m] || m) }))}
              selectedOption={st.controller.gamepad_mode}
              onChange={(opt) => updateCtrl({ gamepad_mode: opt.data })}
            />
          </PanelSectionRow>
          {st.controller.inputplumber ? (
            <>
              {(["m1", "m2"] as const).map((k) => (
                <PanelSectionRow key={k}>
                  <DropdownItem
                    label={t(k === "m1" ? "M1 (Sağ Arka Tuş)" : "M2 (Sol Arka Tuş)")}
                    rgOptions={mkeyOptions(st.controller.m_targets)}
                    selectedOption={st.controller[`${k}_map`]}
                    onChange={(opt) => updateCtrl({ [`${k}_map`]: opt.data })}
                  />
                </PanelSectionRow>
              ))}
            </>
          ) : (
            <>
              <PanelSectionRow>
                <DropdownItem
                  label={t("M-Tuş İşlevi")}
                  rgOptions={st.controller.mkeys_functions.map((f) => ({ data: f, label: t(MKEY_FN_LABELS[f] || f) }))}
                  selectedOption={st.controller.mkeys_function}
                  onChange={(opt) => updateCtrl({ mkeys_function: opt.data })}
                />
              </PanelSectionRow>
              {st.controller.mkeys_function === "macro" && (
                <>
                  <PanelSectionRow>
                    <DropdownItem
                      label={t("M1 Arka Tuş")}
                      rgOptions={tl(MKEY_OPTIONS)}
                      selectedOption={st.controller.m1}
                      onChange={(opt) => updateCtrl({ m1: opt.data })}
                    />
                  </PanelSectionRow>
                  <PanelSectionRow>
                    <DropdownItem
                      label={t("M2 Arka Tuş")}
                      rgOptions={tl(MKEY_OPTIONS)}
                      selectedOption={st.controller.m2}
                      onChange={(opt) => updateCtrl({ m2: opt.data })}
                    />
                  </PanelSectionRow>
                </>
              )}
            </>
          )}
          <PanelSectionRow>
            <SliderField
              label={t("Sol Titreşim (%)")}
              value={st.controller.rumble_left}
              min={st.controller.rumble_min}
              max={st.controller.rumble_max}
              step={5}
              showValue
              onChange={(v) => updateCtrl({ rumble_left: v })}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <SliderField
              label={t("Sağ Titreşim (%)")}
              value={st.controller.rumble_right}
              min={st.controller.rumble_min}
              max={st.controller.rumble_max}
              step={5}
              showValue
              onChange={(v) => updateCtrl({ rumble_right: v })}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem layout="below" onClick={() => runAction(() => testRumble(), "Titreşim testi gönderilemedi.")}>
              {t("Titreşimi Test Et")}
            </ButtonItem>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              description={t("Tuşlar veya titreşim takılırsa: kontrolcüyü yeniden kurar ve ayarları geri yükler (birkaç saniye sürer).")}
              onClick={async () => {
                await runAction(() => resetController(), "Kontrolcü sıfırlanamadı.");
                loadAll();
              }}
            >
              {t("Kontrolcüyü Sıfırla")}
            </ButtonItem>
          </PanelSectionRow>
        </PanelSection>
      )}

      {tab === "bat" && (
        <PanelSection title={t("Pil, Bellek ve Cihaz")}>
          <PanelSectionRow>
            <DropdownItem
              label="Dil / Language"
              rgOptions={tl(LANG_OPTIONS)}
              selectedOption={st.language}
              onChange={(opt) => {
                setLang(opt.data);
                setSt({ ...st, language: opt.data });
                runAction(() => setLanguage(opt.data), "Dil ayarı kaydedilemedi.");
              }}
            />
          </PanelSectionRow>
          {st.caps.battery && (
            <PanelSectionRow>
              <Field label={t("Pil")}>{t("%{c} ({s}) • Sağlık %{h} ({n} döngü)", { c: st.telemetry.bat_capacity, s: st.telemetry.bat_status, h: st.battery.health, n: st.battery.cycles })}</Field>
            </PanelSectionRow>
          )}
          {st.caps.charge_limit && (
            <PanelSectionRow>
              <SliderField
                label={t("Şarj Limiti (%)")}
                value={st.battery.charge_limit}
                min={60}
                max={100}
                step={5}
                showValue
                onChange={(v) => {
                  setSt({ ...st, battery: { ...st.battery, charge_limit: v } });
                  debounced("charge", () => setChargeLimit(v), "Şarj limiti ayarlanamadı.");
                }}
              />
            </PanelSectionRow>
          )}
          <PanelSectionRow>
            <Field label={t("VRAM / Dinamik GTT")}>
              {st.telemetry.vram.vram_used_gb}/{st.telemetry.vram.vram_total_gb} GB • GTT {st.telemetry.vram.gtt_used_gb}/{st.telemetry.vram.gtt_total_gb} GB
            </Field>
          </PanelSectionRow>
          <PanelSectionRow>
            <Field label={t("Cihaz / BIOS")}>{st.device.product} • {st.device.bios}</Field>
          </PanelSectionRow>
          <PanelSectionRow>
            <Field label={t("Çekirdek")}>{st.device.kernel}</Field>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              description={diagPath ? t("Kaydedildi: {p}", { p: diagPath }) : t("Sürücü durumları ve son log tek dosyada (hata bildirimi için).")}
              onClick={async () => {
                let path = "";
                try {
                  path = await writeDiagnostics();
                } catch {}
                setDiagPath(path);
                setActionErr(path ? "" : t("Teşhis dosyası yazılamadı."));
              }}
            >
              {t("Teşhis Dosyası Oluştur")}
            </ButtonItem>
          </PanelSectionRow>
        </PanelSection>
      )}

      {tab === "bat" && (
        <PanelSection title={t("Oyun Profilleri ({n})", { n: profiles ? profiles.length : st.game_profile_count })}>
          {profiles === null ? (
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={loadProfiles}>{t("Kayıtlı Profilleri Göster")}</ButtonItem>
            </PanelSectionRow>
          ) : profiles.length === 0 ? (
            <PanelSectionRow>
              <Field label={t("Kayıtlı profil yok")} description={t("Bir oyun açıkken 'Oyuna Özel Profil' anahtarını aç.")} />
            </PanelSectionRow>
          ) : (
            profiles.map((p) => (
              <PanelSectionRow key={p.app_id}>
                <Field
                  icon={<GameThumb appId={p.app_id} />}
                  label={`${p.active ? "● " : ""}${p.name}`}
                  description={`${t(PROFILE_LABELS[p.profile] || p.profile)}${p.profile === "custom" && p.tdp ? ` ${p.tdp}W` : ""} • Fan: ${t(FAN_MODES.find((f) => f.data === p.fan_mode)?.label || p.fan_mode)}`}
                  childrenContainerWidth="min"
                >
                  <DialogButton
                    style={{ minWidth: "64px", padding: "4px 10px" }}
                    onClick={async () => {
                      await runAction(() => deleteGameProfile(p.app_id), "Profil silinemedi.");
                      loadProfiles();
                      if (p.app_id === appId) loadAll();
                    }}
                  >
                    {t("Sil")}
                  </DialogButton>
                </Field>
              </PanelSectionRow>
            ))
          )}
        </PanelSection>
      )}
    </>
  );
}

export default definePlugin(() => {
  let lastApp = "0";
  const checkApp = () => {
    const cur = Router.MainRunningApp?.appid ? String(Router.MainRunningApp.appid) : "0";
    if (cur !== lastApp) {
      lastApp = cur;
      applyActiveProfile(cur).catch(() => {});
    }
  };

  // Steam oyun başlat/kapat olayı: profil anında değişsin (polling yalnızca yedek)
  let lifetimeReg: { unregister: () => void } | null = null;
  try {
    lifetimeReg = SteamClient.GameSessions.RegisterForAppLifetimeNotifications(() => {
      setTimeout(checkApp, 500);
      setTimeout(checkApp, 2000);
    });
  } catch {}
  const watcher = setInterval(checkApp, 5000);
  checkApp();

  return {
    name: "MSI Claw A8 Center",
    titleView: <div className={staticClasses.Title}>MSI Claw A8 Center</div>,
    content: <Content />,
    icon: <FaMicrochip />,
    onDismount() {
      clearInterval(watcher);
      lifetimeReg?.unregister();
    },
  };
});
