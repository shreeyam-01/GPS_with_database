import { useQuery, useMutation } from '@tanstack/react-query';

import { getJson } from './client';
import {
  AppMetadata,
  RouteSummary,
  Stop,
  TransitPlan,
  VehicleEta,
  VehicleLocation,
} from '../types';
import { POLLING_INTERVAL_MS } from '../constants';

const QUERY_KEYS = {
  metadata: ['metadata'] as const,
  routes: ['routes'] as const,
  route: (routeId: string) => ['routes', routeId] as const,
  vehicleLocations: (routeId?: string) => ['vehicles', routeId ?? 'all'] as const,
  routeEtas: (routeId: string) => ['routes', routeId, 'etas'] as const,
  tripPlan: (origin: string, destination: string) =>
    ['trip-plan', origin, destination] as const,
  stops: ['stops'] as const,
};

// Fetch application metadata from the backend.
export function useMetadata() {
  return useQuery<AppMetadata>({
    queryKey: QUERY_KEYS.metadata,
    queryFn: () => getJson<AppMetadata>('/metadata'),
    staleTime: 1000 * 60 * 10,
  });
}

// Fetch all routes with stops and vehicles.
export function useRoutes() {
  return useQuery<RouteSummary[]>({
    queryKey: QUERY_KEYS.routes,
    queryFn: () => getJson<RouteSummary[]>('/routes'),
  });
}

// Fetch a single route detail set from the backend.
export function useRoute(routeId: string | undefined) {
  return useQuery<RouteSummary>({
    queryKey: QUERY_KEYS.route(routeId ?? ''),
    queryFn: () => getJson<RouteSummary>(`/routes/${routeId}`),
    enabled: Boolean(routeId),
  });
}

// Fetch all stops available across the network.
export function useStops() {
  return useQuery<Stop[]>({
    queryKey: QUERY_KEYS.stops,
    queryFn: () => getJson('/stops'),
  });
}

// Fetch the current vehicle locations, optionally filtered by route.
export function useVehicleLocations(routeId?: string) {
  return useQuery<VehicleLocation[]>({
    queryKey: QUERY_KEYS.vehicleLocations(routeId),
    queryFn: () =>
      getJson<VehicleLocation[]>(routeId ? `/vehicles?routeId=${routeId}` : '/vehicles'),
    refetchInterval: POLLING_INTERVAL_MS,
  });
}

// Fetch ETAs for a given route.
export function useRouteEtas(routeId: string) {
  return useQuery<VehicleEta[]>({
    queryKey: QUERY_KEYS.routeEtas(routeId),
    queryFn: () => getJson<VehicleEta[]>(`/routes/${routeId}/etas`),
    enabled: Boolean(routeId),
    refetchInterval: POLLING_INTERVAL_MS,
  });
}

// Request a trip plan between an origin and destination stop.
export function useTripPlanner() {
  return useMutation<TransitPlan, Error, { origin: string; destination: string }>(
    {
      mutationFn: ({ origin, destination }) =>
        getJson<TransitPlan>(`/trip-plan?origin=${origin}&destination=${destination}`),
    }
  );
}
