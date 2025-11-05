// API endpoints
export const API_BASE_URL = 'http://localhost:5000/api';
export const POLLING_INTERVAL_MS = 5000;

// Mapping configuration
export const MAP_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const MAP_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const MAX_RECENT_LOCATIONS = 20;
export const FALLBACK_CITY_CENTER: [number, number] = [27.7172, 85.324];
export const FALLBACK_MAP_ZOOM = 13;
