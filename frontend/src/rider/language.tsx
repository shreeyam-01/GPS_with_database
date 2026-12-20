import type { Mode, Stop } from "@aayo/transit";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

const modes = {
  bus: ["Bus", "बस"],
  minibus: ["Minibus", "मिनीबस"],
  micro: ["Microbus", "माइक्रोबस"],
  tempo: ["Tempo", "टेम्पो"],
} as const;

export function preference(key: string) {
  try {
    return localStorage.getItem(`aayo:${key}`);
  } catch {
    return null;
  }
}
export function remember(key: string, value: string) {
  try {
    localStorage.setItem(`aayo:${key}`, value);
  } catch {
    /* Use in-memory state when storage is unavailable. */
  }
}

function language(ne: boolean, toggle: () => void) {
  const t = (en: string, np: string) => (ne ? np : en);
  const format = new Intl.DateTimeFormat(ne ? "ne-NP" : "en-US", {
    timeZone: "Asia/Kathmandu",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return {
    ne,
    t,
    toggle,
    name: (stop: Stop) => t(stop.name, stop.nameNe),
    mode: (mode: Mode) => modes[mode][ne ? 1 : 0],
    time: (at: number) => format.format(at),
    min: (n: number) => t(`${n} min`, `${n} मिनेट`),
    when: (seconds: number) =>
      seconds < 35
        ? t("Due", "आउँदै")
        : t(`${Math.ceil(seconds / 60)} min`, `${Math.ceil(seconds / 60)} मिनेट`),
    money: (n: number) => t(`Rs ${n}`, `रु ${n}`),
  };
}

const Language = createContext<ReturnType<typeof language> | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [ne, setNe] = useState(() => preference("language") === "ne");
  const value = useMemo(
    () =>
      language(ne, () => {
        remember("language", ne ? "en" : "ne");
        setNe(!ne);
      }),
    [ne],
  );
  return <Language.Provider value={value}>{children}</Language.Provider>;
}

export function useLanguage() {
  const value = useContext(Language);
  if (!value) throw new Error("Missing language provider");
  return value;
}
