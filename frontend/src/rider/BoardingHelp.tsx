import { boardingAt, type Direction, type Line, type Stop } from "@aayo/transit";
import { ChevronRight, MapPin, Signpost, X } from "lucide-react";
import { useState } from "react";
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

export function BoardingHelp({ stop, line, direction, openRoute }: Props) {
  // Reordering a route section after a GPS update moves its DOM nodes.
  // Keep the native dialog outside that section or it loses modal focus.
  const [host, setHost] = useState<Element | null>(null);
  const { t, name, mode } = useLanguage();
  const { index, network } = useNetwork();
  const title = t("Where to board", "कहाँ चढ्ने?");
  const lines = line ? [line] : (index.serving.get(stop.id) ?? []);
  const directions = direction ? [direction] : ([1, -1] as const);
  return (
    <>
      <button
        className="boarding-help"
        type="button"
        aria-label={line && `${title} · ${line.route.code} · ${name(stop)}`}
        aria-haspopup="dialog"
        onClick={(e) => setHost(e.currentTarget.closest("dialog, .rider"))}
      >
        <Signpost />
        {title}
      </button>
      {host && (
        <Modal label={title} close={() => setHost(null)} host={host}>
          <div className="modal-head">
            <Signpost />
            <h2 className="flex-1 font-semibold">{title}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Close", "बन्द")}
              onClick={() => setHost(null)}
            >
              <X />
            </button>
          </div>
          <div className="modal-scroll boarding-body">
            <h3>{name(stop)}</h3>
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
                          setHost(null);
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
      )}
    </>
  );
}
