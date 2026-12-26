import { bearing, metres } from "@aayo/transit";
import { Footprints, MapPin } from "lucide-react";
import { useMemo, useState } from "react";
import { showBelow } from "../focus";
import { RoutePreview } from "../map/RoutePreview";
import { useLanguage } from "./language";
import type { Walk } from "./walk";

/** The graph is always searched from pin to stop. Reverse both the drawing
 * and the initial bearing for the walk after alighting. */
export function WalkingLeg({
  value,
  end = false,
  pin,
}: {
  value: Walk;
  end?: boolean;
  pin?: (target: "from" | "to") => void;
}) {
  const { t, name, distance, min, compass } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const label = end
    ? t(`Walk from ${name(value.stop)}`, `${name(value.stop)} बाट पैदल`)
    : t(`Walk to ${name(value.stop)}`, `${name(value.stop)} सम्म पैदल`);
  const path = useMemo(
    () => (end && value.path ? [...value.path].reverse() : value.path),
    [value.path, end],
  );
  const first = path?.[1];
  // Skip the approximate pin connector and very short or coincident vertices.
  const next =
    first && path?.find((point, i) => i >= 2 && i < path.length - 1 && metres(first, point) >= 5);
  const toward = first && next ? compass(bearing(first, next)) : undefined;
  const description = (
    <>
      <Footprints aria-hidden="true" />
      <span>
        {value.minutes === 0
          ? t(`At ${name(value.stop)} · no walk`, `${name(value.stop)} मा · हिँड्नु पर्दैन`)
          : `${label} · ${distance(value.metres)} · ~${min(value.minutes)}`}
        {value.checking
          ? t(" · Checking paths…", " · बाटो खोज्दै…")
          : !value.path && value.metres > 0
            ? t(" · Straight line", " · सिधा दूरी")
            : ""}
      </span>
    </>
  );
  return (
    <div className="walking-leg">
      {pin ? (
        <button type="button" aria-haspopup="dialog" onClick={() => pin(end ? "to" : "from")}>
          {description}
          <MapPin aria-hidden="true" />
        </button>
      ) : (
        <strong className="walk-destination">{description}</strong>
      )}
      {path && (
        <details
          open={expanded}
          onToggle={({ currentTarget }) => {
            setExpanded(currentTarget.open);
            if (currentTarget.open) showBelow(currentTarget);
          }}
        >
          <summary>
            {t("Walking map", "पैदल नक्सा")}
            {toward && t(` · Start ${toward}`, ` · ${toward}तिर सुरु गर्नुहोस्`)}
          </summary>
          {expanded && <RoutePreview shape={path} label={label} color="#155bea" walking />}
          <p>
            {t(
              "Blue: start. Dark: finish. Dotted ends are approximate. Check crossings, steps and access.",
              "निलो: सुरु। गाढा: गन्तव्य। थोप्लाले देखाइएका भाग अनुमानित हुन्। बाटो काट्ने ठाउँ, सिँढी र पहुँच जाँच्नुहोस्।",
            )}
          </p>
        </details>
      )}
    </div>
  );
}
