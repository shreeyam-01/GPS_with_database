import { useParams } from 'react-router-dom';
import { useMemo } from 'react';

import { useRoute, useRouteEtas, useVehicleLocations } from '../api/hooks';
import { ErrorAlert } from '../components/ErrorAlert';
import { formatDuration } from '../utils/format';

// Render detailed information about a specific route including ETAs.
export function RouteDetailsPage(): JSX.Element {
  const { routeId } = useParams<{ routeId: string }>();
  const { data: route, isLoading: routeLoading, error: routeError } = useRoute(routeId);
  const { data: etas, isLoading: etasLoading } = useRouteEtas(routeId ?? '');
  const { data: vehicles } = useVehicleLocations(routeId);

  const etasByStop = useMemo(() => {
    if (!etas) return new Map();
    const grouped = new Map<string, typeof etas>();
    etas.forEach((eta) => {
      const existing = grouped.get(eta.stop_id) ?? [];
      grouped.set(eta.stop_id, [...existing, eta]);
    });
    return grouped;
  }, [etas]);

  if (routeLoading) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-primary" />
      </div>
    );
  }

  if (routeError || !route) {
    return <ErrorAlert message="Failed to load route details" />;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h1 className="text-2xl font-bold text-slate-900">{route.name}</h1>
          <p className="mt-1 text-slate-600">{route.description}</p>
        </div>
        <div className="p-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs uppercase text-slate-500">Total Distance</div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">
                {route.total_distance_km.toFixed(1)} km
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs uppercase text-slate-500">Active Vehicles</div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">
                {vehicles?.length ?? 0}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs uppercase text-slate-500">Total Stops</div>
              <div className="mt-1 text-2xl font-semibold text-slate-900">
                {route.stops.length}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">Stops & ETAs</h2>
        </div>
        <div className="divide-y divide-slate-200">
          {route.stops.map((stop, index) => {
            const stopEtas = etasByStop.get(stop.identifier) ?? [];
            return (
              <div key={stop.identifier} className="px-6 py-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-4">
                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                      {index + 1}
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900">{stop.name}</h3>
                      <p className="text-sm text-slate-600">{stop.ward}</p>
                      {stop.major_landmark && (
                        <p className="text-xs text-slate-500">{stop.major_landmark}</p>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    {etasLoading ? (
                      <div className="text-sm text-slate-500">Loading ETAs...</div>
                    ) : stopEtas.length > 0 ? (
                      <div className="space-y-1">
                        {stopEtas.slice(0, 3).map((eta) => (
                          <div
                            key={eta.vehicle_id}
                            className="rounded bg-green-50 px-3 py-1 text-sm font-medium text-green-900"
                          >
                            {formatDuration(eta.eta_minutes)}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-sm text-slate-500">No vehicles nearby</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {route.vehicles && route.vehicles.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-lg font-semibold text-slate-900">Assigned Vehicles</h2>
          </div>
          <div className="divide-y divide-slate-200">
            {route.vehicles.map((vehicle) => (
              <div key={vehicle.identifier} className="px-6 py-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-slate-900">{vehicle.display_name}</h3>
                    <p className="text-sm text-slate-600">
                      {vehicle.vehicle_type.toUpperCase()} • Capacity: {vehicle.capacity}
                    </p>
                    <p className="text-xs text-slate-500">{vehicle.operator_name}</p>
                  </div>
                  {vehicle.contact_number && (
                    <div className="text-sm text-slate-600">{vehicle.contact_number}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
