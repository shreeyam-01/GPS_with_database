import { useState } from 'react';
import { useTripPlanner, useStops } from '../api/hooks';
import { ErrorAlert } from '../components/ErrorAlert';
import { formatDistance, formatDuration } from '../utils/format';
import { TransitPlan } from '../types';

// Render the journey planner interface for multi-leg trip planning.
export function JourneyPlannerPage(): JSX.Element {
  const [origin, setOrigin] = useState<string>('');
  const [destination, setDestination] = useState<string>('');
  const [plan, setPlan] = useState<TransitPlan | null>(null);

  const { data: stops, isLoading: stopsLoading } = useStops();
  const tripPlannerMutation = useTripPlanner();

  // Request a trip plan from the backend.
  const handlePlanTrip = (): void => {
    if (!origin || !destination) {
      return;
    }
    tripPlannerMutation.mutate(
      { origin, destination },
      {
        onSuccess: (data) => {
          setPlan(data);
        },
      }
    );
  };

  if (stopsLoading) {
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
          <h2 className="text-lg font-semibold text-slate-900">Plan Your Journey</h2>
          <p className="mt-1 text-sm text-slate-600">
            Find the best route between two stops in Kathmandu
          </p>
        </div>
        <div className="p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col text-sm font-medium text-slate-700">
              Origin Stop
              <select
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                className="mt-1 rounded border border-slate-300 px-3 py-2"
              >
                <option value="">Select origin</option>
                {stops?.map((stop) => (
                  <option key={stop.identifier} value={stop.identifier}>
                    {stop.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              Destination Stop
              <select
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="mt-1 rounded border border-slate-300 px-3 py-2"
              >
                <option value="">Select destination</option>
                {stops?.map((stop) => (
                  <option key={stop.identifier} value={stop.identifier}>
                    {stop.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            onClick={handlePlanTrip}
            disabled={!origin || !destination || tripPlannerMutation.isPending}
            className="mt-4 rounded bg-primary px-6 py-2 font-medium text-white transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {tripPlannerMutation.isPending ? 'Planning...' : 'Plan Trip'}
          </button>
        </div>
      </div>

      {tripPlannerMutation.isError && (
        <ErrorAlert message={tripPlannerMutation.error?.message ?? 'Failed to plan trip'} />
      )}

      {plan && (
        <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-lg font-semibold text-slate-900">
              {plan.origin_label} → {plan.destination_label}
            </h2>
            <div className="mt-2 flex gap-4 text-sm text-slate-600">
              <span>Duration: {formatDuration(plan.total_duration_minutes)}</span>
              <span>Distance: {formatDistance(plan.total_distance_meters)}</span>
            </div>
          </div>
          <div className="divide-y divide-slate-200">
            {plan.legs.map((leg, index) => (
              <div key={index} className="px-6 py-4">
                <div className="flex items-start gap-4">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700">
                    {index + 1}
                  </div>
                  <div className="flex-1">
                    <h3 className="font-semibold text-slate-900">{leg.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">
                      {leg.from_point} → {leg.to_point}
                    </p>
                    <div className="mt-2 flex gap-4 text-xs text-slate-500">
                      <span>{formatDuration(leg.duration_minutes)}</span>
                      <span>{formatDistance(leg.distance_meters)}</span>
                      {leg.vehicle_type && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-medium uppercase">
                          {leg.vehicle_type}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
