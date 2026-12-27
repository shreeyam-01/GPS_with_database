"""Estimate origin egress for Aayo. See docs/capacity.md for assumptions."""

import argparse
import json
import math

# Rounded mature replay sizes, current guest sample and prior HTTP/2 overhead.
# GPS count: (response overhead, immediate update/full, promoted update/full).
FLEETS = {300: (151, 3191, 9203, 2908, 8344), 2000: (214, 17131, 46968, 15772, 43084)}
IMMUTABLE, OTHER = 471930, 22693


def estimate(riders, gps, link, hits=0, guests=2, promoted=False):
    """Rates are decimal Mbit/s. Hits and guests are percentages."""
    if (riders < 1 or link <= 0 or not math.isfinite(link)
            or not 0 <= hits <= 100 or not 0 <= guests <= 100):
        raise ValueError("Use a positive load and link, and percentages from 0 to 100.")
    header, update, full, smaller_update, smaller_full = FLEETS[gps]
    if promoted:
        update, full = smaller_update, smaller_full
    polls = riders / 5
    arrivals = polls * guests / 100
    replies = gps / 10 * 116
    static = arrivals * IMMUTABLE
    other = replies + arrivals * (OTHER + 5000) + static * (1 - hits / 100)
    warm = other + polls * (header + update) + arrivals * (full - update)
    recovery = other + polls * (header + full)
    factor = 8 * 1.06 / 1_000_000
    budget = link * 0.70
    # Solve for the fraction of immutable bytes the edge has to serve.
    # Even a perfect cache cannot reduce the live fleet or private traffic.
    floor = (replies + arrivals * (OTHER + 5000) + polls * (header + full)) * factor
    required = 0
    if floor > budget:
        required = None
    elif floor + static * factor > budget:
        required = math.ceil(1000 * (1 - (budget - floor) / (static * factor))) / 10
    return {
        "polls_per_s": polls, "gps_per_s": gps / 10, "guests_per_s": arrivals,
        "warm_Mbps": round(warm * factor, 2), "full_Mbps": round(recovery * factor, 2),
        "budget_Mbps": round(budget, 2), "spare_within_budget_Mbps": round(budget - recovery * factor, 2),
        "full_at_100_pct_hits_Mbps": round(floor, 2), "minimum_immutable_hit_pct": required,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("riders", type=int)
    parser.add_argument("gps", type=int, choices=FLEETS)
    parser.add_argument("link", type=float, help="sustained outbound Mbit/s")
    parser.add_argument("--hits", type=float, default=0, help="percent of immutable bytes offloaded")
    parser.add_argument("--guests", type=float, default=2, help="percent of polls by new arrivals")
    parser.add_argument("--promoted", action="store_true",
                        help="optimistic case: background compression finishes for every read")
    args = parser.parse_args()
    try:
        rates = estimate(**vars(args))
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(rates, indent=2))


if __name__ == "__main__":
    main()
