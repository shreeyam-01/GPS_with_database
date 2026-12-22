import type { Mode, Stop } from "@aayo/transit";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { useAccount } from "./account";

const modes = {
  bus: ["Bus", "बस"],
  minibus: ["Minibus", "मिनीबस"],
  micro: ["Microbus", "माइक्रोबस"],
  tempo: ["Tempo", "टेम्पो"],
} as const;

export function nepalClock(precision: "minute" | "second") {
  const clock: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kathmandu",
    hour: "numeric",
    minute: "2-digit",
    second: precision === "second" ? "2-digit" : undefined,
    hourCycle: "h12",
  };
  const english = new Intl.DateTimeFormat("en-US", clock);
  // Some browsers omit Nepali locale data. Fall back to a known day period
  // and keep Devanagari digits even when the phone uses another language.
  const nepali = new Intl.DateTimeFormat(["ne-NP", "en-US"], { ...clock, numberingSystem: "deva" });
  return {
    en: english.format,
    ne: (at: number) => nepali.format(at).replace("AM", "पूर्वाह्न").replace("PM", "अपराह्न"),
  };
}

const clock = nepalClock("minute");

function language(ne: boolean, toggle: () => void) {
  const t = (en: string, np: string) => (ne ? np : en);
  return {
    ne,
    t,
    toggle,
    name: (stop: Stop) => t(stop.name, stop.nameNe),
    // A map button needs the stop name as a separate word for voice control.
    changeAt: (stop: Stop, code?: string) =>
      t(
        `Change at ${stop.name}${code ? ` · ${code}` : ""}`,
        code ? `${stop.nameNe} · ${code} मा बदल्नुहोस्` : `${stop.nameNe}मा बदल्नुहोस्`,
      ),
    mode: (mode: Mode) => modes[mode][ne ? 1 : 0],
    time: ne ? clock.ne : clock.en,
    min: (n: number) => t(`${n} min`, `${n} मिनेट`),
    distance: (m: number) =>
      m < 1000 ? `${Math.round(m)} ${t("m", "मि")}` : `${(m / 1000).toFixed(1)} ${t("km", "किमि")}`,
    when: (seconds: number) =>
      seconds < 35
        ? t("Due", "आउँदै")
        : t(`${Math.ceil(seconds / 60)} min`, `${Math.ceil(seconds / 60)} मिनेट`),
    money: (n: number) => t(`Rs ${n}`, `रु ${n}`),
  };
}

const Language = createContext<ReturnType<typeof language> | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { preferences, update } = useAccount();
  const ne = preferences.language === "ne";
  useEffect(() => {
    document.documentElement.lang = ne ? "ne" : "en";
  }, [ne]);
  const value = language(ne, () => {
    void update({ language: ne ? "en" : "ne" }).catch(() => {});
  });
  return <Language.Provider value={value}>{children}</Language.Provider>;
}

export function useLanguage() {
  const value = useContext(Language);
  if (!value) throw new Error("Missing language provider");
  return value;
}
