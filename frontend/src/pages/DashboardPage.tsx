import { useMemo, useState } from 'react';

import { useMetadata, useRoutes, useVehicleLocations } from '../api/hooks';
import { FALLBACK_CITY_CENTER, FALLBACK_MAP_ZOOM } from '../constants';
import { MapPanel } from '../components/MapPanel';
import { formatTimestamp } from '../utils/format';

const UNASSIGNED_ROUTE = '';

// Render the live dashboard with route insights and map visualisation.
export function DashboardPage(): JSX.Element {
  const [selectedRouteId, setSelectedRouteId] = useState<string>(UNASSIGNED_ROUTE);
  const { data: metadata, isLoading: metadataLoading } = useMetadata();
  const { data: routes, isLoading: routesLoading } = useRoutes();
  const { data: vehicles, isLoading: vehiclesLoading } = useVehicleLocations(
    selectedRouteId || undefined
  );

  const mapCenter = useMemo(() => {
    if (metadata?.map) {
      return [metadata.map.centerLatitude, metadata.map.centerLongitude] as [number, number];
    }
    return FALLBACK_CITY_CENTER;
  }, [metadata]);

  const mapZoom = useMemo(() => metadata?.map.defaultZoom ?? FALLBACK_MAP_ZOOM, [metadata]);

  const selectedRoute = useMemo(
    () => routes?.find((route) => route.identifier === selectedRouteId),
    [routes, selectedRouteId]
  );

  if (metadataLoading || routesLoading) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">Route Overview</h2>
        </div>
        <div className="p-6">
          <div className="grid gap-4 md:grid-cols-3">
            <label className="flex flex-col text-sm font-medium text-slate-600">
              Select Route
              <select
                value={selectedRouteId}
                onChange={(event) => setSelectedRouteId(event.target.value)}
                className="mt-1 rounded border border-slate-300 px-3 py-2"
              >
                <option value={UNASSIGNED_ROUTE}>All active routes</option>
                {routes?.map((route) => (
                  <option key={route.identifier} value={route.identifier}>
                    {route.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs uppercase text-slate-500">Vehicles tracking</div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">
                {vehicles?.length ?? 0}
              </div>
              <div className="text-xs text-slate-500">Devices reporting within the last cycle</div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs uppercase text-slate-500">Data freshness</div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">
                {vehicles && vehicles.length > 0
                  ? formatTimestamp(vehicles[0].recorded_at)
                  : 'No data'}
              </div>
              <div className="text-xs text-slate-500">Latest heartbeat received</div>
            </div>
          </div>
        </div>
      </div>

      <MapPanel
        center={mapCenter}
        zoom={mapZoom}
        vehicles={vehicles ?? []}
        selectedRoute={selectedRoute}
      />

      {vehiclesLoading && (
        <div className="flex justify-center py-6">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-slate-300 border-t-primary" />
        </div>
      )}
    </div>
  );
}
