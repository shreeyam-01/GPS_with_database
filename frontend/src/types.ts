export interface Stop {
  identifier: string;
  name: string;
  latitude: number;
  longitude: number;
  ward: string;
  major_landmark?: string | null;
}

export interface RouteStopProjection {
  stop_id: string;
  cumulative_distance_km: number;
}

export interface Vehicle {
  identifier: string;
  display_name: string;
  vehicle_type: string;
  route_id: string;
  operator_name: string;
  capacity: number;
  contact_number?: string | null;
}

export interface RouteSummary {
  identifier: string;
  name: string;
  description: string;
  stop_ids: string[];
  supported_vehicle_types: string[];
  base_fares_by_vehicle: Record<string, number>;
  total_distance_km: number;
  stops: Stop[];
  stop_projections: RouteStopProjection[];
  vehicles?: Vehicle[];
}

export interface VehicleLocation {
  vehicle_id: string;
  latitude: number;
  longitude: number;
  speed_kmph: number;
  heading_degrees: number;
  recorded_at: string;
  vehicle: Vehicle;
}

export interface VehicleEta {
  vehicle_id: string;
  stop_id: string;
  eta_minutes: number;
  distance_remaining_km: number;
}

export interface TransitLeg {
  leg_type: 'walk' | 'ride';
  title: string;
  from_point: string;
  to_point: string;
  vehicle_type: string | null;
  route_id: string | null;
  duration_minutes: number;
  distance_meters: number;
}

export interface TransitPlan {
  origin_label: string;
  destination_label: string;
  total_duration_minutes: number;
  total_distance_meters: number;
  legs: TransitLeg[];
}

export interface AppMetadata {
  city: string;
  country: string;
  deviceHeartbeatSeconds: number;
  walkingSpeedKmph: number;
  transferPenaltyMinutes: number;
  map: {
    centerLatitude: number;
    centerLongitude: number;
    defaultZoom: number;
  };
  supportedVehicleTypes: Array<{
    type: string;
    speedKmph: number;
    baseFare: number;
  }>;
}
