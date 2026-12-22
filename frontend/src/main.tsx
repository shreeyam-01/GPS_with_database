import { QueryClientProvider } from "@tanstack/react-query";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { client } from "./queries";
import { AccountProvider, useAccount } from "./rider/account";
import { LanguageProvider, useLanguage } from "./rider/language";
import { accountSearch, parameters, parseSearch, stringifySearch } from "./rider/navigation";
import { Loader, NetworkProvider, useNetwork } from "./rider/network";
import { Rider } from "./rider/Rider";
import { riderTabs } from "./rider/tabs";
import { preview } from "./site";
import { focusHeading, suggestionSearch, useVehicleCard } from "./suggestions/links";
import "./index.css";

const Admin = lazy(() => import("./admin/Admin"));
const AccountPage = lazy(() => import("./account/AccountPage"));
const Tracker = lazy(() => import("./tracker/Tracker"));
const Inbox = lazy(() => import("./suggestions/Inbox"));
const Suggest = lazy(() => import("./suggestions/Suggest"));
const Community = lazy(() => import("./community/Community"));
const Fares = lazy(() => import("./fares/Fares"));
const Offline = lazy(() => import("./offline/Offline"));

const root = createRootRoute({
  component: () => (
    <NetworkProvider>
      <Outlet />
    </NetworkProvider>
  ),
  errorComponent: () => (
    <main className="message">
      <h1>Couldn’t open this page</h1>
      <a href="/">Return to the map</a>
    </main>
  ),
});
const rider = createRoute({
  getParentRoute: () => root,
  id: "rider",
  component: Rider,
  validateSearch: parameters,
});
const map = createRoute({ getParentRoute: () => rider, path: riderTabs.map });
const routes = createRoute({ getParentRoute: () => rider, path: riderTabs.routes });
const plan = createRoute({ getParentRoute: () => rider, path: riderTabs.plan });
const saved = createRoute({ getParentRoute: () => rider, path: riderTabs.saved });
const suggest = createRoute({
  getParentRoute: () => root,
  path: "/suggest",
  validateSearch: suggestionSearch,
  errorComponent: function SuggestionError() {
    const { t } = useLanguage();
    const { vehicle, box } = suggest.useSearch();
    const back = useVehicleCard(vehicle, box)?.back;
    return (
      <main className="message">
        <h1 tabIndex={-1} ref={focusHeading}>
          {t("Couldn’t open the suggestion form", "सुझाव फारम खोल्न सकिएन")}
        </h1>
        <p>{t("Check your connection and try again.", "इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।")}</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          {t("Try again", "फेरि प्रयास गर्नुहोस्")}
        </button>
        {back ? (
          <button type="button" className="min-h-11 font-semibold text-accent" onClick={back}>
            {t("Back to vehicle", "सवारीमा फर्कनुहोस्")}
          </button>
        ) : (
          <a href="/">{t("Open the map", "नक्सा खोल्नुहोस्")}</a>
        )}
      </main>
    );
  },
  component: function Suggestion() {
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
  component: () => (
    <Suspense fallback={<Loader />}>
      <Tracker />
    </Suspense>
  ),
});
const login = createRoute({
  getParentRoute: () => root,
  path: "/login",
  validateSearch: accountSearch,
  component: function SignIn() {
    const { next } = login.useSearch();
    return (
      <Suspense fallback={<Loader />}>
        <AccountPage next={next ?? "/"} />
      </Suspense>
    );
  },
});
const account = createRoute({
  getParentRoute: () => root,
  path: "/account",
  validateSearch: accountSearch,
  component: function Account() {
    const { next } = account.useSearch();
    return (
      <Suspense fallback={<Loader />}>
        <AccountPage next={next ?? "/"} />
      </Suspense>
    );
  },
});
const admin = createRoute({
  getParentRoute: () => root,
  path: "/admin",
  component: function Portal() {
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
  getParentRoute: () => root,
  path: "/contribute",
  component: () => (
    <Suspense fallback={<Loader />}>
      <Community />
    </Suspense>
  ),
});
const contributions = createRoute({
  getParentRoute: () => root,
  path: "/contributions",
  component: () => (
    <Suspense fallback={<Loader />}>
      <Community review />
    </Suspense>
  ),
});
const fares = createRoute({
  getParentRoute: () => root,
  path: "/fares",
  component: () => (
    <Suspense fallback={<Loader />}>
      <Fares />
    </Suspense>
  ),
});
const offline = createRoute({
  getParentRoute: () => root,
  path: "/offline",
  component: () => (
    <Suspense fallback={<Loader />}>
      <Offline />
    </Suspense>
  ),
});
const router = createRouter({
  history: preview ? createHashHistory() : undefined,
  parseSearch,
  stringifySearch,
  routeTree: root.addChildren([
    rider.addChildren([map, routes, plan, saved]),
    admin,
    login,
    account,
    tracker,
    suggest,
    inbox,
    contribute,
    contributions,
    fares,
    offline,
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
createRoot(element).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <AccountProvider>
        <LanguageProvider>
          <RouterProvider router={router} />
        </LanguageProvider>
      </AccountProvider>
    </QueryClientProvider>
  </StrictMode>,
);
