export function suggestionLink(vehicle: string, box: string, poster = false) {
  return `/suggest?${new URLSearchParams({ vehicle, box, ...(poster ? { poster: "1" } : {}) })}`;
}

export function suggestionSearch({ vehicle, box, poster }: Record<string, unknown>) {
  return {
    vehicle:
      typeof vehicle === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$/.test(vehicle)
        ? vehicle
        : "",
    box: typeof box === "string" && /^[a-f0-9-]{36}$/.test(box) ? box : "",
    // Validation also runs on the router's normalized search parameters.
    poster: poster === "1" ? "1" : undefined,
  };
}

export function remoteSite(demo: boolean) {
  return (
    !demo &&
    location.protocol === "https:" &&
    !/^(?:.*\.)?localhost\.?$|^127\.|^\[::1\]$/.test(location.hostname)
  );
}
