import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { LanguageProvider } from "./rider/language";
import { parameters } from "./rider/navigation";
import { Loader, NetworkProvider, useNetwork } from "./rider/network";
import { Rider } from "./rider/Rider";
import "./index.css";

const Admin = lazy(() => import("./admin/Admin"));
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 2000 } } });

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
const map = createRoute({ getParentRoute: () => rider, path: "/" });
const routes = createRoute({ getParentRoute: () => rider, path: "/routes" });
const plan = createRoute({ getParentRoute: () => rider, path: "/plan" });
const saved = createRoute({ getParentRoute: () => rider, path: "/saved" });
const admin = createRoute({
  getParentRoute: () => root,
  path: "/admin",
  component: function Portal() {
    const { network } = useNetwork();
    return (
      <Suspense fallback={<Loader />}>
        <Admin network={network} />
      </Suspense>
    );
  },
});
const router = createRouter({
  routeTree: root.addChildren([rider.addChildren([map, routes, plan, saved]), admin]),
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
      <LanguageProvider>
        <RouterProvider router={router} />
      </LanguageProvider>
    </QueryClientProvider>
  </StrictMode>,
);
