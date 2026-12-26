import { QueryClientProvider } from "@tanstack/react-query";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { type ComponentType, lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { focusHeading } from "./focus";
import { useOnline } from "./online";
import { client } from "./queries";
import { AccountProvider, useAccount } from "./rider/account";
import { useRiderBack } from "./rider/GuideLink";
import { LanguageProvider, useLanguage } from "./rider/language";
import { accountSearch, parameters, parseSearch, stringifySearch } from "./rider/navigation";
import { Loader, NetworkProvider, useNetwork } from "./rider/network";
import { Rider } from "./rider/Rider";
import { RiderLayout } from "./rider/RiderLayout";
import { riderTabs } from "./rider/tabs";
import { pageLink, preview } from "./site";
import { suggestionSearch, useVehicleCard } from "./suggestions/links";
import "./index.css";

// React.lazy also caches a rejected download. Keep the wrapper stable for
// this visit, above Suspense, so reopening the page or resetting its error
// boundary can retry the import without reloading the rider's trip.
type PageLoader<P = object> = () => Promise<{ default: ComponentType<P> }>;

function usePage<P>(load: PageLoader<P>) {
  const [Page] = useState(() => lazy(load));
  return Page;
}

function LoadError({
  retry,
  back,
  suggestion,
}: {
  retry: () => void;
  back?: () => void;
  suggestion?: boolean;
}) {
  const { t } = useLanguage();
  const online = useOnline();
  return (
    <main className="message">
      <h1 tabIndex={-1} ref={focusHeading}>
        {suggestion
          ? t("Couldn’t open the suggestion form", "सुझाव फारम खोल्न सकिएन")
          : t("Couldn’t open this page", "यो पृष्ठ खोल्न सकिएन")}
      </h1>
      {online ? (
        <button type="button" className="primary" onClick={retry}>
          {t("Try again", "फेरि प्रयास गर्नुहोस्")}
        </button>
      ) : (
        <p>{t("Reconnect to try again.", "फेरि प्रयास गर्न इन्टरनेट जोड्नुहोस्।")}</p>
      )}
      {back ? (
        <button type="button" className="min-h-11 font-semibold text-accent" onClick={back}>
          {suggestion ? t("Back to vehicle", "सवारीमा फर्कनुहोस्") : t("Back", "पछाडि")}
        </button>
      ) : (
        <a href={pageLink("/")}>{t("Return to the map", "नक्सामा फर्कनुहोस्")}</a>
      )}
    </main>
  );
}

function PageError({ reset }: ErrorComponentProps) {
  return <LoadError retry={reset} back={useRiderBack()} />;
}

function Guide({ load }: { load: PageLoader }) {
  const Page = usePage(load);
  const back = useRiderBack();
  return (
    <Suspense fallback={<Loader back={back} />}>
      <Page />
    </Suspense>
  );
}

function Account({ next }: { next?: string }) {
  const AccountPage = usePage(() => import("./account/AccountPage"));
  const back = useRiderBack();
  return (
    <Suspense fallback={<Loader back={back} />}>
      <AccountPage next={next ?? "/"} />
    </Suspense>
  );
}

// Distinguish tabs and history entries without putting names, stops, private
// notes or the selected vehicle in browser history titles.
const titles: Record<string, [string, string]> = {
  "/": ["Transit map", "यातायात नक्सा"],
  "/routes": ["Routes", "मार्गहरू"],
  "/plan": ["Plan a trip", "यात्रा योजना"],
  "/saved": ["Saved", "सुरक्षित"],
  "/login": ["Sign in", "साइन इन"],
  "/account": ["My account", "मेरो खाता"],
  "/fares": ["Fares and discounts", "भाडादर र छुट"],
  "/offline": ["Offline routes and map", "अफलाइन मार्ग र नक्सा"],
  "/contribute": ["Suggest a route update", "मार्गबारे सुझाव दिनुहोस्"],
  "/contributions": ["Review reports", "सुझाव समीक्षा"],
  "/suggest": ["Leave a suggestion", "सुझाव दिनुहोस्"],
  "/inbox": ["Suggestion inbox", "सुझाव पेटिका"],
  "/admin": ["Operator dashboard", "सञ्चालक ड्यासबोर्ड"],
  "/tracker": ["Vehicle GPS sender", "गाडीको GPS प्रेषक"],
};

function PageTitle() {
  const path = useLocation({ select: (location) => location.pathname });
  const { ne } = useLanguage();
  useEffect(() => {
    const title = titles[path]?.[ne ? 1 : 0];
    document.title = title ? `${title} · Aayo` : "Aayo";
  }, [path, ne]);
  return null;
}

const root = createRootRoute({
  component: () => (
    <NetworkProvider>
      <PageTitle />
      <Outlet />
    </NetworkProvider>
  ),
  errorComponent: PageError,
});
const trip = createRoute({
  getParentRoute: () => root,
  id: "trip",
  component: RiderLayout,
});
const rider = createRoute({
  getParentRoute: () => trip,
  id: "rider",
  component: Rider,
  validateSearch: parameters,
});
const map = createRoute({ getParentRoute: () => rider, path: riderTabs.map });
const routes = createRoute({ getParentRoute: () => rider, path: riderTabs.routes });
const plan = createRoute({ getParentRoute: () => rider, path: riderTabs.plan });
const saved = createRoute({ getParentRoute: () => rider, path: riderTabs.saved });
const suggest = createRoute({
  getParentRoute: () => trip,
  path: "/suggest",
  validateSearch: suggestionSearch,
  errorComponent: function SuggestionError({ reset }) {
    const { vehicle, box } = suggest.useSearch();
    const back = useVehicleCard(vehicle, box)?.back;
    return <LoadError retry={reset} back={back} suggestion />;
  },
  component: function Suggestion() {
    const Suggest = usePage(() => import("./suggestions/Suggest"));
    const search = suggest.useSearch();
    const source = useVehicleCard(search.vehicle, search.box);
    return (
      <Suspense fallback={<Loader back={source?.back} />}>
        <Suggest key={`${search.vehicle}:${search.box}`} {...search} source={source} />
      </Suspense>
    );
  },
});
const inbox = createRoute({
  getParentRoute: () => root,
  path: "/inbox",
  component: function PrivateInbox() {
    const Inbox = usePage(() => import("./suggestions/Inbox"));
    const { session, loading } = useAccount();
    if (loading) return <Loader />;
    if (!session?.user) return <Navigate to="/login" search={{ next: "/inbox" }} replace />;
    return (
      <Suspense fallback={<Loader />}>
        <Inbox key={session.user.username} user={session.user} />
      </Suspense>
    );
  },
});
const tracker = createRoute({
  getParentRoute: () => root,
  path: "/tracker",
  component: function Sender() {
    const Tracker = usePage(() => import("./tracker/Tracker"));
    return (
      <Suspense fallback={<Loader />}>
        <Tracker />
      </Suspense>
    );
  },
});
const login = createRoute({
  getParentRoute: () => trip,
  path: "/login",
  validateSearch: accountSearch,
  errorComponent: PageError,
  component: () => <Account next={login.useSearch().next} />,
});
const account = createRoute({
  getParentRoute: () => trip,
  path: "/account",
  validateSearch: accountSearch,
  errorComponent: PageError,
  component: () => <Account next={account.useSearch().next} />,
});
const admin = createRoute({
  getParentRoute: () => root,
  path: "/admin",
  component: function Portal() {
    const Admin = usePage(() => import("./admin/Admin"));
    const { network } = useNetwork();
    const { session, loading } = useAccount();
    if (loading) return <Loader />;
    if (!session?.user) return <Navigate to="/login" search={{ next: "/admin" }} replace />;
    if (session.user.role !== "admin")
      return (
        <main className="message" lang="en">
          <h1>Operator access required</h1>
          <p>This account can view departures and manage saved stops.</p>
          <a href="/">Rider map</a>
          <a href="/account">Manage account</a>
        </main>
      );
    return (
      <Suspense fallback={<Loader />}>
        <Admin network={network} />
      </Suspense>
    );
  },
});
const contribute = createRoute({
  getParentRoute: () => trip,
  path: "/contribute",
  errorComponent: PageError,
  component: () => <Guide load={() => import("./community/Community")} />,
});
const contributions = createRoute({
  getParentRoute: () => root,
  path: "/contributions",
  component: function Reports() {
    const Community = usePage(() => import("./community/Community"));
    return (
      <Suspense fallback={<Loader />}>
        <Community review />
      </Suspense>
    );
  },
});
const fares = createRoute({
  getParentRoute: () => trip,
  path: "/fares",
  errorComponent: PageError,
  component: () => <Guide load={() => import("./fares/Fares")} />,
});
const offline = createRoute({
  getParentRoute: () => trip,
  path: "/offline",
  errorComponent: PageError,
  component: () => <Guide load={() => import("./offline/Offline")} />,
});
const router = createRouter({
  history: preview ? createHashHistory() : undefined,
  parseSearch,
  stringifySearch,
  routeTree: root.addChildren([
    trip.addChildren([
      rider.addChildren([map, routes, plan, saved]),
      login,
      account,
      suggest,
      contribute,
      fares,
      offline,
    ]),
    admin,
    tracker,
    inbox,
    contributions,
  ]),
});
if (preview)
  router.subscribe("onBeforeNavigate", ({ toLocation }) => {
    if (
      !["/", "/plan", "/routes", "/saved", "/contribute", "/fares", "/offline"].includes(
        toLocation.pathname,
      )
    ) {
      location.replace(`${import.meta.env.BASE_URL}app.html#/`);
    }
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const element = document.getElementById("root");
if (!element) throw new Error("Missing application root");
// Read the router's initial query so guide links also work in the hash-based preview.
const lang = new URLSearchParams(router.history.location.search).get("lang");
createRoot(element).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <AccountProvider guideLanguage={lang === "ne" || lang === "en" ? lang : undefined}>
        <LanguageProvider>
          <RouterProvider router={router} />
        </LanguageProvider>
      </AccountProvider>
    </QueryClientProvider>
  </StrictMode>,
);
