import type { Line } from "@aayo/transit";
import { Compass } from "lucide-react";
import { useMemo } from "react";
import { type Filter, ModeFilter, RouteRow } from "./common";
import { GuideLink } from "./GuideLink";
import { useLanguage } from "./language";
import type { Feed } from "./network";

type Props = {
  lines: Line[];
  feed: Feed;
  filter: Filter;
  setFilter: (value: Filter) => void;
  onCoverage: () => void;
  onRoute: (id: string) => void;
};

export function RoutesPanel({ lines, feed, filter, setFilter, onCoverage, onRoute }: Props) {
  const { t } = useLanguage();
  const counts = useMemo(() => {
    const byLine = new Map<string, number>();
    for (const { routeId } of feed.fresh) byLine.set(routeId, (byLine.get(routeId) ?? 0) + 1);
    return byLine;
  }, [feed.fresh]);
  return (
    <>
      <div className="page-title">
        <h1 tabIndex={-1}>{t("Routes", "मार्गहरू")}</h1>
        <span className="mr-auto">{lines.length}</span>
        <button type="button" className="quiet" aria-haspopup="dialog" onClick={onCoverage}>
          <Compass /> {t("Coverage", "पहुँच")}
        </button>
      </div>
      <ModeFilter value={filter} onChange={setFilter} />
      <div className="guide-links">
        <GuideLink to="/fares">{t("Fares & discounts", "भाडा र छुट")}</GuideLink>
        {feed.online ? (
          <GuideLink to="/contribute">
            {t("Add or correct a route", "मार्ग थप्नुहोस् वा सच्याउनुहोस्")}
          </GuideLink>
        ) : (
          <span className="self-center">
            {t("Connect to suggest changes.", "सुझाव दिन इन्टरनेट जोड्नुहोस्।")}
          </span>
        )}
      </div>
      {lines.map((l) => (
        <RouteRow
          key={l.route.id}
          line={l}
          count={feed.loading ? undefined : (counts.get(l.route.id) ?? 0)}
          onSelect={() => onRoute(l.route.id)}
        />
      ))}
    </>
  );
}
