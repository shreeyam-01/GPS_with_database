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
    } catch {
      setFailed(true);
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
  if (!trips.length) return null;
  return (
    <>
      <h2 className="section-label">{t("Trips on this device", "यस उपकरणमा राखिएका यात्रा")}</h2>
      {trips.map((id) => {
        const [from, to] = id.split(":");
        const a = index.stops.get(from);
        const b = index.stops.get(to);
        return (
          <div key={id} className="mx-4 flex items-center justify-between gap-3">
            {a && b ? (
              <Link
                className="min-w-0 py-3 font-semibold text-accent"
                to="/plan"
                search={{ from, to }}
              >
                {name(a)} → {name(b)}
              </Link>
            ) : (
              <span>{t("Stop no longer listed", "बिसौनी सूचीमा छैन")}</span>
            )}
            <button
              type="button"
              className="quiet"
              aria-label={
                a && b
                  ? t(
                      `Remove ${name(a)} to ${name(b)}`,
                      `${name(a)} देखि ${name(b)} सम्मको यात्रा हटाउनुहोस्`,
                    )
                  : undefined
              }
              onClick={() => store(trips.filter((v) => v !== id))}
            >
              {t("Remove", "हटाउनुहोस्")}
            </button>
          </div>
        );
      })}
      {failed && <p role="alert">{t("Device storage unavailable", "उपकरणमा राख्न सकिएन")}</p>}
    </>
  );
}
