import { Languages, Map as MapIcon, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { useLanguage } from "../rider/language";
import { asset, pageLink } from "../site";
import "./account.css";

export type Back = string | (() => void);

export function BackAction({
  back,
  children,
  className,
}: {
  back: Back;
  children: ReactNode;
  className: string;
}) {
  return typeof back === "string" ? (
    <a href={pageLink(back)} className={className}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={back} className={className}>
      {children}
    </button>
  );
}

export function Page({ back = "/", children }: { back?: Back; children: ReactNode }) {
  const { ne, t, toggle } = useLanguage();
  return (
    <div className="account-page" lang={ne ? "ne" : "en"}>
      <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 sm:gap-5 sm:px-6 sm:py-4">
        <a
          href={pageLink("/")}
          className="flex items-center gap-2 text-[27px] font-extrabold tracking-[-.058em]"
          lang="en"
        >
          <img src={asset("/aayo.svg")} width="36" height="36" alt="" />
          Aayo
        </a>
        <span className="hidden items-center gap-1.5 border-l border-line pl-5 text-[13px] font-medium text-muted sm:flex">
          <MapPin />
          {t("Kathmandu Valley", "काठमाडौं उपत्यका")}
        </span>
        <button
          type="button"
          onClick={toggle}
          className="account-link ml-auto"
          lang={ne ? "en" : "ne"}
          aria-label={ne ? "Switch to English" : "नेपालीमा हेर्नुहोस्"}
        >
          <Languages className="hidden sm:block" />
          {t("नेपाली", "English")}
        </button>
        <BackAction back={back} className="account-link border border-line">
          <MapIcon />
          {typeof back === "string" && back.startsWith("/plan")
            ? t("Back to trip", "योजनामा फर्कनुहोस्")
            : back === "/"
              ? t("Map", "नक्सा")
              : t("Back", "पछाडि")}
        </BackAction>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-3 py-4 sm:p-8">
        {children}
      </main>
    </div>
  );
}
