import { MAX_SAVED, type Stop } from "@aayo/transit";
import { Link } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import { useOnline } from "../online";
import { preview } from "../site";
import { useAccount } from "./account";
import { Empty, type Favorites, RouteRow, StopRow } from "./common";
import { GuideLink } from "./GuideLink";
import { SavedJourneys } from "./Journeys";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

function BookmarkSync({ saved, known, readOnly }: Favorites) {
  const { t } = useLanguage();
  const { session, guestSaved, update } = useAccount();
  const online = useOnline();
  if (readOnly)
    return (
      <div className="sync-note">
        {t(
          "Connect to edit account bookmarks.",
          "खातामा राखिएका बिसौनी वा मार्ग बदल्न इन्टरनेट जोड्नुहोस्।",
        )}
      </div>
    );
  if (!online || !session) return null;
  if (!session.user) {
    return (
      <div className="sync-note">
        {t("Bookmarks stay on this device.", "सुरक्षित जानकारी यही उपकरणमा रहन्छ।")}{" "}
        {!preview && (
          <Link to="/login" search={{ next: "/saved" }} state={{ fromRider: true }}>
            {t("Sign in to sync", "साइन इन गर्नुहोस्")}
          </Link>
        )}
      </div>
    );
  }
  // Guest bookmarks remain local until the rider explicitly copies them.
  const pending = guestSaved.filter((key) => !saved.has(key) && known(key));
  if (!pending.length) return null;
  const available = Math.max(0, MAX_SAVED - saved.size);
  function copy() {
    void update({ saved: [...saved, ...pending.slice(0, available)] }).catch(() => {});
  }
  return (
    <div className="sync-note">
      {t(
        pending.length === 1
          ? "1 guest bookmark on this device."
          : `${pending.length} guest bookmarks on this device.`,
        `यस उपकरणमा ${pending.length} सुरक्षित छन्।`,
      )}{" "}
      {available === 0 ? (
        t("Remove a bookmark to make room.", "थप्न पहिले एउटा हटाउनुहोस्।")
      ) : (
        <button type="button" onClick={copy}>
          {pending.length <= available
            ? t("Copy to my account", "मेरो खातामा राख्नुहोस्")
            : t(
                `Copy first ${available} to my account`,
                `पहिलो ${available} मेरो खातामा राख्नुहोस्`,
              )}
        </button>
      )}
    </div>
  );
}

type Props = {
  favorites: Favorites;
  search: () => void;
  onStop: (stop: Stop) => void;
  onRoute: (id: string) => void;
};

export function SavedPanel({ favorites, search, onStop, onRoute }: Props) {
  const { t } = useLanguage();
  const { network, index } = useNetwork();
  const stops = network.stops.filter((s) => favorites.saved.has(`stop:${s.id}`));
  const lines = [...index.lines.values()].filter((l) => favorites.saved.has(`line:${l.route.id}`));
  return (
    <>
      <div className="page-title">
        <h1 tabIndex={-1}>{t("Saved", "सुरक्षित")}</h1>
        <GuideLink className="quiet" to="/offline">
          {t("Offline map", "अफलाइन नक्सा")}
        </GuideLink>
      </div>
      <BookmarkSync {...favorites} />
      <SavedJourneys />
      {!favorites.saved.size && (
        <Empty icon={Bookmark} title={t("Save your usual stops", "मनपर्ने बिसौनी राख्नुहोस्")}>
          {t(
            "Tap the bookmark on a stop or route to keep it here.",
            "बिसौनी वा मार्गमा रहेको चिन्ह थिच्नुहोस्।",
          )}
          <button
            type="button"
            className="quiet mx-auto mt-2"
            aria-haspopup="dialog"
            onClick={search}
          >
            {t("Find a stop or route", "बिसौनी वा मार्ग खोज्नुहोस्")}
          </button>
        </Empty>
      )}
      {!!stops.length && <h2 className="section-label">{t("Stops", "बिसौनीहरू")}</h2>}
      {stops.map((s) => (
        <StopRow key={s.id} stop={s} onSelect={() => onStop(s)} />
      ))}
      {!!lines.length && <h2 className="section-label">{t("Routes", "मार्गहरू")}</h2>}
      {lines.map((l) => (
        <RouteRow key={l.route.id} line={l} onSelect={() => onRoute(l.route.id)} />
      ))}
    </>
  );
}
