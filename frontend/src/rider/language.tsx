import type { Mode, Route, Stop } from "@aayo/transit";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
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
const compass = {
  en: "north northeast east southeast south southwest west northwest".split(" "),
  short: "N NE E SE S SW W NW".split(" "),
  ne: "उत्तर उत्तरपूर्व पूर्व दक्षिणपूर्व दक्षिण दक्षिणपश्चिम पश्चिम उत्तरपश्चिम".split(" "),
};

function language(ne: boolean, toggle: () => void) {
  const t = (en: string, np: string) => (ne ? np : en);
  return {
    ne,
    t,
    toggle,
    name: (stop: Stop) => t(stop.name, stop.nameNe),
    compass: (degrees: number, short = false) =>
      compass[ne ? "ne" : short ? "short" : "en"][Math.round(degrees / 45) % 8],
    // A map button needs the stop name as a separate word for voice control.
    changeAt: (stop: Stop, code?: string) =>
      t(
        `Change at ${stop.name}${code ? ` · ${code}` : ""}`,
        code ? `${stop.nameNe} · ${code} मा बदल्नुहोस्` : `${stop.nameNe}मा बदल्नुहोस्`,
      ),
    mode: (mode: Mode) => modes[mode][ne ? 1 : 0],
    frequency: ({ min, max }: NonNullable<Route["frequency"]>) =>
      t(`Usually every ${min}–${max} min`, `सामान्यतया ${min}–${max} मिनेटमा`),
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
  const { preferences, update, session, offlineAccount } = useAccount();
  // A fresh offline tab doesn't yet know its account. Keep an explicit
  // choice through the first session response without queuing any write.
  // Signing in, signing out and reloading all start a new document.
  const [temporary, setTemporary] = useState<boolean>();
  const ne = temporary ?? preferences.language === "ne";
  useEffect(() => {
    document.documentElement.lang = ne ? "ne" : "en";
  }, [ne]);
  const value = language(ne, () => {
    if (offlineAccount || !session) return setTemporary(!ne);
    setTemporary(undefined);
    void update({ language: ne ? "en" : "ne" }).catch(() => {});
  });
  return <Language.Provider value={value}>{children}</Language.Provider>;
}

export function useLanguage() {
  const value = useContext(Language);
  if (!value) throw new Error("Missing language provider");
  return value;
}
