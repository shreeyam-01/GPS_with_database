import type { Stop } from "@aayo/transit";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

const key = "aayo:journeys";
const limit = 20;
function read(): string[] {
  try {
    const ids = (localStorage.getItem(key) ?? "").split(",").filter(Boolean);
    return [...new Set(ids)].slice(0, limit);
  } catch {
    return [];
  }
}
function useTrips() {
  const [trips, setTrips] = useState(read);
  const [failed, setFailed] = useState(false);
  function store(trips: string[]) {
    try {
      localStorage.setItem(key, trips.join(","));
      setFailed(false);
      setTrips(trips);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }
  return { trips, store, failed };
}

export function SaveJourney({ from, to }: { from: Stop; to: Stop }) {
  const { t } = useLanguage();
  const { trips, store, failed } = useTrips();
  const id = `${from.id}:${to.id}`;
  const active = trips.includes(id);
  const full = !active && trips.length >= limit;
  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-pressed={active}
        disabled={full}
        onClick={() => store(active ? trips.filter((v) => v !== id) : [id, ...trips])}
      >
        {full
          ? t("20 trips saved · remove one first", "२० यात्रा सुरक्षित छन् · पहिले एउटा हटाउनुहोस्")
          : active
            ? t("Remove saved trip", "सुरक्षित यात्रा हटाउनुहोस्")
            : t("Save trip on device", "यात्रा यही उपकरणमा राख्नुहोस्")}
      </button>
      {failed && <span role="alert">{t("Device storage unavailable", "उपकरणमा राख्न सकिएन")}</span>}
    </>
  );
}

export function SavedJourneys() {
  const { t, name } = useLanguage();
  const { index } = useNetwork();
  const { trips, store, failed } = useTrips();
  // Keep the last removed row in place for a one-step undo. The change
  // takes effect in storage immediately, even when leaving this screen.
  const [removed, setRemoved] = useState<{ id: string; rows: string[] }>();
  const rows = removed?.rows ?? trips;
  if (!rows.length) return null;
  return (
    <>
      <h2 className="section-label">{t("Trips on this device", "यस उपकरणमा राखिएका यात्रा")}</h2>
      {rows.map((id) => {
        const [from, to] = id.split(":");
        const a = index.stops.get(from);
        const b = index.stops.get(to);
        const undo = removed?.id === id;
        const label =
          a && b ? `${name(a)} → ${name(b)}` : t("Stop no longer listed", "बिसौनी सूचीमा छैन");
        return (
          <div
            key={id}
            className="mx-4 flex items-center justify-between gap-3 [overflow-wrap:anywhere]"
          >
            {undo ? (
              <span role="status" className="py-3 text-muted">
                {t("Removed", "हटाइयो")} · {label}
              </span>
            ) : a && b ? (
              <Link
                className="min-w-0 py-3 font-semibold text-accent"
                to="/plan"
                data-item={`trip:${id}`}
                search={{ from, to }}
              >
                {label}
              </Link>
            ) : (
              <span>{label}</span>
            )}
            <button
              type="button"
              className="quiet max-w-1/2 shrink-0"
              aria-label={
                !undo && a && b
                  ? t(
                      `Remove ${name(a)} to ${name(b)}`,
                      `${name(a)} देखि ${name(b)} सम्मको यात्रा हटाउनुहोस्`,
                    )
                  : undefined
              }
              onClick={() => {
                if (undo) {
                  if (store(rows)) setRemoved(undefined);
                } else if (store(trips.filter((v) => v !== id))) setRemoved({ id, rows: trips });
              }}
            >
              {undo ? t("Undo", "फिर्ता ल्याउनुहोस्") : t("Remove", "हटाउनुहोस्")}
            </button>
          </div>
        );
      })}
      {failed && <p role="alert">{t("Device storage unavailable", "उपकरणमा राख्न सकिएन")}</p>}
    </>
  );
}
