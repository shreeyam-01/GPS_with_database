import { QueryClientProvider } from "@tanstack/react-query";
import {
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
import { LanguageProvider } from "./rider/language";
import { accountSearch, parameters, parseSearch, stringifySearch } from "./rider/navigation";
import { Loader, NetworkProvider, useNetwork } from "./rider/network";
import { Rider } from "./rider/Rider";
import { riderTabs } from "./rider/tabs";
import { suggestionSearch } from "./suggestions/links";
import "./index.css";

const Admin = lazy(() => import("./admin/Admin"));
const AccountPage = lazy(() => import("./account/AccountPage"));
const Tracker = lazy(() => import("./tracker/Tracker"));
const Inbox = lazy(() => import("./suggestions/Inbox"));
const Suggest = lazy(() => import("./suggestions/Suggest"));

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
  component: function Suggestion() {
    const search = suggest.useSearch();
    return (
      <Suspense fallback={<Loader />}>
        <Suggest key={`${search.vehicle}:${search.box}`} {...search} />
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
const router = createRouter({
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
  ]),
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
