// Arayüz dili: yalnızca Türkçe ve İngilizce.
// Metinler Türkçe yazılır ve anahtar olarak kullanılır; İngilizce karşılığı EN'de durur.
// "{x}" yer tutucuları t(..., { x }) ile doldurulur.
import { EXTRA_EN } from "./i18n_extra";

export type Lang = "auto" | "tr" | "en";

export const LANG_OPTIONS: { data: Lang; label: string }[] = [
  { data: "auto", label: "Otomatik (Steam dili)" },
  { data: "tr", label: "Türkçe" },
  { data: "en", label: "English" },
];

const steamLanguage = (): string => {
  try {
    const lm = (window as any).LocalizationManager;
    const locale = lm?.m_rgLocalesToUse?.[0] || navigator.language || "";
    return String(locale).toLowerCase();
  } catch {
    return "";
  }
};

let active: "tr" | "en" = steamLanguage().startsWith("tr") ? "tr" : "en";

export const setLang = (lang: Lang) => {
  active = lang === "auto" ? (steamLanguage().startsWith("tr") ? "tr" : "en") : lang;
};

const EN: Record<string, string> = {
  // Genel
  "Arka plan servisine ulaşılamadı.": "Could not reach the backend service.",
  "Bağlantı Hatası": "Connection Error",
  "Tekrar Dene": "Retry",
  "Durum": "Status",
  "Yükleniyor...": "Loading...",
  "Uyarı": "Warning",
  "Genel": "Global",
  "Genel Profil": "Global Profile",
  "Sıcaklık": "Temperature",
  "Fan Devri": "Fan Speed",
  "Oyuna Özel Profil": "Per-Game Profile",
  "Düzenlenen Profil": "Editing Profile",
  "Oyun profili değiştirilemedi.": "Could not change the game profile.",
  "Dil": "Language",
  "Otomatik (Steam dili)": "Automatic (Steam language)",

  // Performans
  "Performans ve TDP": "Performance & TDP",
  "Güç Senaryosu": "Power Profile",
  "Güç senaryosu uygulanamadı.": "Could not apply the power profile.",
  "Sessiz": "Silent",
  "Dengeli": "Balanced",
  "Dengeli Performans": "Balanced Performance",
  "Performans": "Performance",
  "Özel TDP": "Custom TDP",
  "TDP Limiti (Watt)": "TDP Limit (Watts)",
  "TDP değeri yazılamadı.": "Could not write the TDP value.",
  "Maks {w}W": "Max {w}W",
  "Şarjda Ayrı TDP": "Separate TDP on Charger",
  "Şu an şarjda. Şarj takılınca/çıkınca otomatik geçer.":
    "Now on charger. Switches automatically when plugged or unplugged.",
  "Şu an pilde. Şarj takılınca/çıkınca otomatik geçer.":
    "Now on battery. Switches automatically when plugged or unplugged.",
  "Şarj TDP'si ayarlanamadı.": "Could not set the charger TDP.",
  "Şarjdayken TDP (Watt)": "TDP on Charger (Watts)",
  "Gelişmiş Güç Ayarları": "Advanced Power Settings",
  "SPPT/FPPT sınırları, CPU enerji tercihi, GPU": "SPPT/FPPT limits, CPU energy preference, GPU",
  "SPPT – Kısa Süreli Güç (0 = otomatik, şu an {w}W)": "SPPT – Short-Term Power (0 = auto, now {w}W)",
  "FPPT – Anlık Güç (0 = otomatik, şu an {w}W)": "FPPT – Peak Power (0 = auto, now {w}W)",
  "Güç sınırı yazılamadı.": "Could not write the power limit.",
  "CPU Enerji Tercihi (EPP)": "CPU Energy Preference (EPP)",
  "Enerji tercihi uygulanamadı.": "Could not apply the energy preference.",
  "Varsayılan": "Default",
  "Dengeli Tasarruf": "Balanced Power Saving",
  "Tasarruf": "Power Saving",
  "GPU Modu": "GPU Mode",
  "GPU modu uygulanamadı.": "Could not apply the GPU mode.",
  "Otomatik": "Automatic",
  "Düşük (Tasarruf)": "Low (Power Saving)",
  "Yüksek (Sabit Maks)": "High (Fixed Max)",
  "Maks. Frekans Sınırı": "Max Clock Limit",
  "GPU Maks. Frekans (MHz)": "GPU Max Clock (MHz)",
  "GPU frekansı uygulanamadı.": "Could not apply the GPU clock.",
  "CPU Boost": "CPU Boost",
  "CPU Boost değiştirilemedi.": "Could not change CPU Boost.",
  "SMT (Çoklu İzlek)": "SMT (Multithreading)",
  "SMT değiştirilemedi.": "Could not change SMT.",

  // RGB
  "Mystic Light (RGB)": "Mystic Light (RGB)",
  "Joystick Aydınlatma": "Joystick Lighting",
  "Efekt": "Effect",
  "Parlaklık": "Brightness",
  "Animasyon Hızı": "Animation Speed",
  "Renk Paleti": "Color Palette",
  "Özel R / G / B Ayarı": "Custom R / G / B",
  "Kırmızı": "Red",
  "Yeşil": "Green",
  "Mavi": "Blue",
  "MSI Kırmızı": "MSI Red",
  "Camgöbeği": "Cyan",
  "Mor": "Purple",
  "Turuncu": "Orange",
  "Beyaz": "White",
  "Özel Renk": "Custom Color",
  "RGB ayarı uygulanamadı.": "Could not apply the RGB setting.",

  // Fan
  "Fan": "Fan",
  "Fan Profili": "Fan Profile",
  "Fan profili uygulanamadı.": "Could not apply the fan profile.",
  "Otomatik (BIOS)": "Automatic (BIOS)",
  "Sessiz Eğri": "Silent Curve",
  "Dengeli Eğri": "Balanced Curve",
  "Cooler Boost (%100)": "Cooler Boost (100%)",
  "Sabit Hız (Termal Korumalı)": "Fixed Speed (Thermal Protected)",
  "Özel Eğri (6 Nokta)": "Custom Curve (6 Points)",
  "Taban Fan Hızı (%)": "Base Fan Speed (%)",
  "Fan hızı uygulanamadı.": "Could not apply the fan speed.",
  "{c}°C (koruma: %100)": "{c}°C (protection: 100%)",
  "Fan eğrisi uygulanamadı.": "Could not apply the fan curve.",

  // Kontrolcü
  "Kontrolcü (M1/M2 ve Titreşim)": "Controller (M1/M2 & Rumble)",
  "Kapanışta fare moduna al": "Mouse mode at shutdown",
  "Eski claw-desktop-on-shutdown servisi de kurulu; çakışmaması için onu devre dışı bırakın.":
    "The old claw-desktop-on-shutdown service is also installed; disable it to avoid conflicts.",
  "Kapatırken kontrolcü desktop moduna geçer; BIOS ve önyükleyicide joystick fare gibi çalışır. Açılışta xinput'a döner.":
    "At shutdown the controller switches to desktop mode, so the joystick works as a mouse in the BIOS and bootloader. It returns to xinput at boot.",
  "Kapanış ayarı uygulanamadı.": "Could not apply the shutdown setting.",
  "Kontrolcü Modu": "Controller Mode",
  "Gamepad (XInput)": "Gamepad (XInput)",
  "DInput Modu": "DInput Mode",
  "Masaüstü (Donanımsal)": "Desktop (Hardware)",
  "M1 (Sağ Arka Tuş)": "M1 (Right Back Button)",
  "M2 (Sol Arka Tuş)": "M2 (Left Back Button)",
  "Steam arka tuşu (varsayılan)": "Steam back button (default)",
  "Devre dışı": "Disabled",
  "Devre Dışı": "Disabled",
  "Fare: {b}": "Mouse: {b}",
  "Klavye: {k}": "Keyboard: {k}",
  "A": "A",
  "B": "B",
  "X": "X",
  "Y": "Y",
  "LB": "LB",
  "RB": "RB",
  "LT": "LT",
  "RT": "RT",
  "L3": "L3",
  "R3": "R3",
  "Start (Menü)": "Start (Menu)",
  "Select (Görünüm)": "Select (View)",
  "Steam / Guide": "Steam / Guide",
  "Hızlı Erişim (...)": "Quick Access (...)",
  "Ekran Görüntüsü": "Screenshot",
  "Yön Yukarı": "D-Pad Up",
  "Yön Aşağı": "D-Pad Down",
  "Yön Sol": "D-Pad Left",
  "Yön Sağ": "D-Pad Right",
  "L4 (Sol Arka 1)": "L4 (Left Back 1)",
  "L5 (Sol Arka 2)": "L5 (Left Back 2)",
  "R4 (Sağ Arka 1)": "R4 (Right Back 1)",
  "R5 (Sağ Arka 2)": "R5 (Right Back 2)",
  "M-Tuş İşlevi": "M-Key Function",
  "Özel Atama (Makro)": "Custom Mapping (Macro)",
  "MSI Kısayol (Kombinasyon)": "MSI Shortcut (Combination)",
  "M1 Arka Tuş": "M1 Back Button",
  "M2 Arka Tuş": "M2 Back Button",
  "Varsayılan Sağ (])": "Default Right (])",
  "Varsayılan Sol ([)": "Default Left ([)",
  "A Tuşu": "A Button",
  "B Tuşu": "B Button",
  "X Tuşu": "X Button",
  "Y Tuşu": "Y Button",
  "L3 (Sol Analog)": "L3 (Left Stick)",
  "R3 (Sağ Analog)": "R3 (Right Stick)",
  "ESC": "ESC",
  "TAB": "TAB",
  "ENTER": "ENTER",
  "SPACE": "SPACE",
  "F12 (Ekran Görüntüsü)": "F12 (Screenshot)",
  "Ses Aç": "Volume Up",
  "Ses Kıs": "Volume Down",
  "Sesi Kapat": "Mute",
  "Kontrolcü ayarı uygulanamadı.": "Could not apply the controller setting.",
  "Sol Titreşim (%)": "Left Rumble (%)",
  "Sağ Titreşim (%)": "Right Rumble (%)",
  "Titreşimi Test Et": "Test Rumble",
  "Titreşim testi gönderilemedi.": "Could not send the rumble test.",
  "Kontrolcüyü Sıfırla": "Reset Controller",
  "Tuşlar veya titreşim takılırsa: kontrolcüyü yeniden kurar ve ayarları geri yükler (birkaç saniye sürer).":
    "If buttons or rumble get stuck: re-initializes the controller and restores your settings (takes a few seconds).",
  "Kontrolcü sıfırlanamadı.": "Could not reset the controller.",

  // Sistem
  "Pil, Bellek ve Cihaz": "Battery, Memory & Device",
  "Pil": "Battery",
  "%{c} ({s}) • Sağlık %{h} ({n} döngü)": "{c}% ({s}) • Health {h}% ({n} cycles)",
  "Şarj Limiti (%)": "Charge Limit (%)",
  "Şarj limiti ayarlanamadı.": "Could not set the charge limit.",
  "VRAM / Dinamik GTT": "VRAM / Dynamic GTT",
  "Cihaz / BIOS": "Device / BIOS",
  "Çekirdek": "Kernel",
  "Teşhis Dosyası Oluştur": "Create Diagnostics File",
  "Sürücü durumları ve son log tek dosyada (hata bildirimi için).":
    "Driver states and the latest log in one file (for bug reports).",
  "Kaydedildi: {p}": "Saved: {p}",
  "Teşhis dosyası yazılamadı.": "Could not write the diagnostics file.",
  "Oyun Profilleri ({n})": "Game Profiles ({n})",
  "Kayıtlı Profilleri Göster": "Show Saved Profiles",
  "Kayıtlı profil yok": "No saved profiles",
  "Bir oyun açıkken 'Oyuna Özel Profil' anahtarını aç.": "Turn on 'Per-Game Profile' while a game is running.",
  "Sil": "Delete",
  "Profil silinemedi.": "Could not delete the profile.",
  "Dil ayarı kaydedilemedi.": "Could not save the language setting.",
  ...EXTRA_EN,
};

export const t = (tr: string, vars?: Record<string, string | number>): string => {
  let s = active === "en" ? EN[tr] ?? tr : tr;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
};

export const tl = <T extends { label: string }>(opts: T[]): T[] => opts.map((o) => ({ ...o, label: t(o.label) }));
