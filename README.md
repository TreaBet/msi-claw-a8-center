# MSI Claw A8 Center

Decky Loader plugin for the **MSI Claw A8 (BZ2EM)** on Linux. UI languages: English and Turkish (follows the Steam language; can be changed in the System tab).

- **Power:** TDP (SPL) with quick buttons, separate TDP on charger (switches automatically),
  optional SPPT/FPPT limits, CPU energy preference (EPP), GPU mode and max clock, CPU boost, SMT.
  If something else changes the TDP, the plugin writes it back.
- **Fan:** BIOS auto, presets, fixed speed, or a 6-point custom curve (100% at 80 °C is enforced).
- **RGB:** joystick ring effects, brightness, speed, colour.
- **Controller:** mode (xinput/dinput/desktop), M1/M2 remapped through InputPlumber to any gamepad
  button, keyboard key or nothing, rumble strength and test, "reset controller" button, optional
  desktop (mouse) mode at shutdown.
- **Per-game profiles:** every setting above can be stored per game and is applied when the game starts.
- **System:** battery health, charge limit, VRAM, and a diagnostics file for bug reports.

Made for the Claw A8 (BZ2EM). It works on any Linux distribution where Decky Loader runs and
the kernel has the Claw drivers. If a driver is missing, its tab is hidden; the plugin does
not crash.

## Distributions
| | CachyOS | Bazzite | SteamOS | Other (Arch, Fedora, ...) |
|---|---|---|---|---|
| Tested | yes | no | no | no |
| Decky folder | `~/homebrew` | `~/homebrew` | `~/homebrew` | `~/homebrew` |
| Claw drivers | in the kernel | in the Bazzite kernel | stock kernel may lack them | needs a recent kernel |

Nothing in the plugin is distribution-specific: it reads and writes sysfs and, for the
shutdown option, installs a systemd unit under `/etc` (writable on SteamOS and Bazzite too).

## Kernel interfaces used
| Feature | Needs |
|---|---|
| TDP | `/sys/class/firmware-attributes/msi-wmi-platform/attributes/ppt_pl1_spl` |
| Power profile, boost, SMT | `platform_profile`, cpufreq `boost`, `smt/control` |
| Fan curve | `msi_wmi_platform` hwmon |
| RGB | `go:rgb:joystick_rings` LED |
| Controller mode, rumble | `hid-msi` sysfs attributes |
| M1/M2 remap | InputPlumber (D-Bus). Without InputPlumber, the old `hid-msi` macro keys are shown |
| EPP, GPU | `amd-pstate-epp`, amdgpu `power_dpm_force_performance_level` / `pp_od_clk_voltage` |
| Charger detection | `/sys/class/power_supply/*` with `type=Mains` |
| Charge limit | `charge_control_end_threshold` |

## Desktop (mouse) mode at shutdown
Controller tab → "Mouse mode at shutdown". When on, the plugin installs
`/etc/systemd/system/msi-claw-a8-center-mode.service` and `/etc/msi-claw-a8-center/claw-mode`.
At shutdown the controller switches to desktop mode, so the joysticks work as a mouse in the BIOS
and bootloader; at boot it goes back to xinput. Turning the option off only removes the flag file
`/etc/msi-claw-a8-center/desktop-on-shutdown`.

- SteamOS and Bazzite keep `/etc` across system updates, so the service survives updates.
- The script runs through `/bin/bash`, so it does not need the executable bit and works with
  SELinux on Bazzite (labels are fixed with `restorecon` when available).
- With the Claw kernel driver it uses `gamepad_mode`; without it, it sends the mode command
  to the controller over hidraw.
- Uninstalling the plugin removes the service, the script and the flag file.

## Install
The plugin is not in the Decky store. Install it from GitHub Releases:

**From URL (easiest):** in Decky, Settings → General → turn on Developer mode, then
Developer → Install Plugin from URL, and paste:
```
https://github.com/TreaBet/msi-claw-a8-center/releases/latest/download/MSI-Claw-A8-Center.zip
```
The same link always gives the latest version; install it again to update.

**From a zip:** download `MSI-Claw-A8-Center.zip` from
[Releases](https://github.com/TreaBet/msi-claw-a8-center/releases) (or build it with
`scripts/make-zip.sh`), then Developer → Install Plugin from ZIP.

**From source** (needs `sudo`; Node/pnpm only if `dist/` is missing):
```bash
git clone https://github.com/TreaBet/msi-claw-a8-center && cd msi-claw-a8-center
./deploy.sh        # DECKY_HOME=/path if Decky is not in ~/homebrew
```
SteamOS: set a password first (`passwd`) so `sudo` works.

Settings from the earlier "Handheld Center" / "claw-center" plugins are copied over on first start.

## About
Written with AI assistance (Claude) and tested by the author on an MSI Claw A8 running CachyOS.
Reports from Bazzite and SteamOS users are welcome:
[open an issue](https://github.com/TreaBet/msi-claw-a8-center/issues).

## License
BSD-3-Clause (see LICENSE).
