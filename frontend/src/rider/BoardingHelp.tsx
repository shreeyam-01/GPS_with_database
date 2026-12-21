import { boardingAt, type Direction, type Line, type Stop } from "@aayo/transit";
import { ChevronRight, MapPin, Signpost, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { RoutePreview } from "../map/RoutePreview";
import { Badge } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
import { Modal } from "./Search";

type Props = {
  stop: Stop;
  line?: Line;
  direction?: Direction;
  openRoute?: (id: string, direction: Direction) => void;
};

export function BoardingHelp(props: Props) {
  const { trigger, dialog } = useBoardingHelp(props);
  return (
    <>
      {trigger}
      {dialog}
    </>
  );
}

// A GPS update can remove the button or the whole vehicle card. Own the
// dialog in the surrounding view and keep the stop and direction it opened on.
export function useBoardingHelp(props?: Props, fallback?: () => HTMLElement | null) {
  const [open, setOpen] = useState<(Props & { host: Element }) | null>();
  const button = useRef<HTMLButtonElement>(null);
  const { t, name } = useLanguage();
  const title = t("Where to board", "कहाँ चढ्ने?");
  useLayoutEffect(() => {
    if (open === null && fallback) (button.current ?? fallback())?.focus();
  }, [open, fallback]);
  const trigger = props && (
    <button
      ref={button}
      className="boarding-help"
      type="button"
      aria-label={props.line && `${title} · ${props.line.route.code} · ${name(props.stop)}`}
      aria-haspopup="dialog"
      onClick={(e) => {
        const host = e.currentTarget.closest("dialog, .rider");
        if (host) setOpen({ ...props, host });
      }}
    >
      <Signpost />
      {title}
    </button>
  );
  const dialog = open && (
    <Guide
      {...open}
      title={title}
      expired={
        !props ||
        open.stop !== props.stop ||
        open.line !== props.line ||
        open.direction !== props.direction
      }
      close={() => setOpen(null)}
    />
  );
  return { trigger, dialog };
}

function Guide({
  stop,
  line,
  direction,
  openRoute,
  title,
  expired,
  close,
  host,
}: Props & { host: Element; title: string; expired: boolean; close: () => void }) {
  const { t, name, mode } = useLanguage();
  const { index, network } = useNetwork();
  const lines = line ? [line] : (index.serving.get(stop.id) ?? []);
  const directions = direction ? [direction] : ([1, -1] as const);
  // Reordering a route section moves its DOM nodes. Portal outside that
  // section so the native dialog retains modal focus.
  return (
    <Modal label={title} close={close} host={host}>
      <div className="modal-head">
        <Signpost />
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Close", "बन्द")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="modal-scroll boarding-body">
        <h3>{name(stop)}</h3>
        {expired && (
          <p className="warning" role="status">
            {t(
              "Check departures. This boarding time is no longer available.",
              "प्रस्थान समय फेरि हेर्नुहोस्। यो सवारीमा चढ्ने समय अब उपलब्ध छैन।",
            )}
          </p>
        )}
        <p className="boarding-area">
          <MapPin />
          {stop.nearbyNode
            ? t("Mapped stop nearby", "नजिकै नक्सामा बिसौनी छ")
            : t("Approximate stop area", "बिसौनीको अनुमानित क्षेत्र")}
        </p>
        <p>
          {network.source === "pilot"
            ? t(
                "Pilot route. The pin marks the area. Confirm the signed stop and destination before boarding.",
                "नमुना मार्ग। चिन्हले क्षेत्र देखाउँछ। चढ्नुअघि तोकिएको बिसौनी र गन्तव्य पक्का गर्नुहोस्।",
              )
            : t(
                "Check the destination and boarding side. Use a designated stop and wait for the vehicle to stop.",
                "गन्तव्य र चढ्ने छेउ पक्का गर्नुहोस्। तोकिएको बिसौनीमा सवारी रोकिएपछि मात्र चढ्नुहोस्।",
              )}
        </p>
        {lines.flatMap((l) =>
          directions.map((d) => {
            const info = boardingAt(l, stop.id, d);
            if (!info) return null;
            const { next, guide, end } = info;
            const { route } = l;
            const summary = (
              <>
                <Badge route={route} />
                <span className="row-text">
                  <strong>
                    {t("Towards", "गन्तव्य")} {name(end)}
                  </strong>
                  <small>
                    {mode(route.mode)} · {t("Next", "अर्को")}: {name(next)}
                  </small>
                </span>
              </>
            );
            return (
              <div key={`${route.id}:${d}`} className="boarding-side">
                {openRoute ? (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      openRoute(route.id, d);
                    }}
                  >
                    {summary}
                    <ChevronRight className="chevron" />
                  </button>
                ) : (
                  <div className="flex items-center gap-3">{summary}</div>
                )}
                {guide && (
                  <>
                    <p className="boarding-note">
                      <strong>
                        {guide.kind === "fixed"
                          ? t("Fixed stop", "तोकिएको बिसौनी")
                          : t("Request stop", "अनुरोधमा रोकिने बिसौनी")}
                      </strong>
                      {" · "}
                      {t(guide.note, guide.noteNe)}
                    </p>
                    {guide.point && (
                      <RoutePreview
                        shape={route.shape}
                        color={route.color}
                        bay={guide.point}
                        label={t("Boarding point", "चढ्ने ठाउँ")}
                      />
                    )}
                  </>
                )}
              </div>
            );
          }),
        )}
        {stop.nearbyNode && (
          <p className="boarding-source">
            <a
              href={`https://www.openstreetmap.org/node/${stop.nearbyNode}`}
              rel="noreferrer"
              target="_blank"
            >
              OpenStreetMap
            </a>
            {t(
              " shows a transport stop within 100 m. The correct bay can vary by route.",
              " मा १०० मिटरभित्र बिसौनी छ। चढ्ने ठाउँ मार्गअनुसार फरक हुन सक्छ।",
            )}
          </p>
        )}
      </div>
    </Modal>
  );
}
