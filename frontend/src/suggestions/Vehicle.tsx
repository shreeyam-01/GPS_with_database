import type { SuggestionLink } from "@aayo/transit";
import { Building2, UserRound } from "lucide-react";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";

export function Vehicle({ link }: { link: SuggestionLink }) {
  const { t, name, mode } = useLanguage();
  const { index } = useNetwork();
  const { vehicle, office } = link;
  const line = index.lines.get(vehicle.routeId);
  return (
    <div className="grid gap-2 rounded-2xl bg-soft p-4">
      <div className="flex items-start gap-3">
        <span
          className="min-w-10 rounded-lg px-2 py-1.5 text-center font-bold text-white"
          style={{ background: line?.route.color ?? "#152439" }}
        >
          {line?.route.code ?? vehicle.routeId}
        </span>
        <div>
          <strong className="block text-base">{vehicle.name}</strong>
          <span className="text-sm text-muted">
            {line && `${mode(line.route.mode)} · `}
            {vehicle.id}
          </span>
          {line && (
            <p className="mt-1 text-sm">
              {name(line.stops[0])} ↔ {name(line.stops[line.stops.length - 1])}
            </p>
          )}
        </div>
      </div>
      <div className="mt-1 flex items-center gap-2 border-t border-line pt-3 font-semibold text-ink">
        {office ? <Building2 /> : <UserRound />}
        <span>
          {office
            ? t(`Fleet office: ${office}`, `कम्पनीको कार्यालय: ${office}`)
            : t("This vehicle’s driver", "यस सवारीको चालक")}
        </span>
      </div>
    </div>
  );
}
