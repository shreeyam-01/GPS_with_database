import { MapContainer, Marker, Polyline, Popup, TileLayer } from 'react-leaflet';
import { useMemo, type CSSProperties } from 'react';

import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL, MAX_RECENT_LOCATIONS } from '../constants';
import { RouteSummary, VehicleLocation } from '../types';

const MAP_CONTAINER_STYLE: CSSProperties = { height: '480px', width: '100%' };

interface MapPanelProps {
  center: [number, number];
  zoom: number;
  vehicles: VehicleLocation[];
  selectedRoute?: RouteSummary;
}

// Render a Leaflet map with vehicle markers and optional route overlay.
export function MapPanel({ center, zoom, vehicles, selectedRoute }: MapPanelProps): JSX.Element {
  const routePolylinePositions = useMemo(() => {
    if (!selectedRoute) {
      return [];
    }
    return selectedRoute.stops.map((stop) => [stop.latitude, stop.longitude] as [number, number]);
  }, [selectedRoute]);

  const markersToRender = useMemo(() => {
    return vehicles.slice(0, MAX_RECENT_LOCATIONS);
  }, [vehicles]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="text-lg font-semibold text-slate-900">Live Kathmandu Transit Map</h2>
      </div>
      <div className="p-6">
        <MapContainer center={center} zoom={zoom} style={MAP_CONTAINER_STYLE} scrollWheelZoom>
          <TileLayer attribution={MAP_TILE_ATTRIBUTION} url={MAP_TILE_URL} />
          {routePolylinePositions.length > 1 && (
            <Polyline positions={routePolylinePositions} color="#2563EB" weight={4} opacity={0.8} />
          )}
          {markersToRender.map((vehicle) => (
            <Marker key={vehicle.vehicle_id} position={[vehicle.latitude, vehicle.longitude]}>
              <Popup>
                <div className="space-y-1">
                  <div className="font-semibold">{vehicle.vehicle.display_name}</div>
                  <div className="text-sm text-slate-600">{vehicle.vehicle.vehicle_type.toUpperCase()}</div>
                  <div className="text-sm text-slate-600">Speed: {vehicle.speed_kmph.toFixed(1)} km/h</div>
                  <div className="text-sm text-slate-600">
                    Updated: {new Date(vehicle.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </div>
  );
}
