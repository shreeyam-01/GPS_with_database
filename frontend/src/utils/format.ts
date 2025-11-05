export const MINUTES_PER_HOUR = 60;
export const METERS_PER_KILOMETER = 1000;

// Format meters into a human readable distance string.
export function formatDistance(meters: number): string {
  if (meters >= METERS_PER_KILOMETER) {
    return `${(meters / METERS_PER_KILOMETER).toFixed(1)} km`;
  }
  return `${meters.toFixed(0)} m`;
}

// Format a duration measured in minutes into hours and minutes.
export function formatDuration(minutes: number): string {
  if (minutes >= MINUTES_PER_HOUR) {
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    const remainder = Math.round(minutes % MINUTES_PER_HOUR);
    return `${hours}h ${remainder}m`;
  }
  return `${minutes.toFixed(0)} min`;
}

// Format a timestamp string into a local time representation.
export function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
