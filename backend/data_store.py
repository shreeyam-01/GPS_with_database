"""In-memory mock data store for transit information."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timedelta
from threading import Lock
from typing import Dict, List

from . import config
from .models import (
    Route,
    RouteStopProjection,
    Stop,
    TransitPlan,
    TransitLeg,
    Vehicle,
    VehicleEta,
    VehicleLocation,
)


class DataStore:
    """Provides thread-safe access to mock transit data."""

    # Initialize the in-memory structures and seed data.
    def __init__(self) -> None:
        self._lock = Lock()
        self._stops: Dict[str, Stop] = {}
        self._routes: Dict[str, Route] = {}
        self._route_stop_projections: Dict[str, List[RouteStopProjection]] = {}
        self._vehicles: Dict[str, Vehicle] = {}
        self._vehicle_locations: Dict[str, VehicleLocation] = {}
        self._seed_data()

    # Populate the store with representative Kathmandu transit data.
    def _seed_data(self) -> None:
        """Populate the in-memory store with representative data."""
        self._stops = {
            "ratna-park": Stop(
                identifier="ratna-park",
                name="Ratna Park",
                latitude=27.7067,
                longitude=85.3157,
                ward="Kathmandu-28",
                major_landmark="Central Bus Hub",
            ),
            "kalanki": Stop(
                identifier="kalanki",
                name="Kalanki",
                latitude=27.6934,
                longitude=85.2807,
                ward="Kathmandu-14",
                major_landmark="Kalanki Chowk",
            ),
            "lagankhel": Stop(
                identifier="lagankhel",
                name="Lagankhel",
                latitude=27.6679,
                longitude=85.3250,
                ward="Lalitpur-13",
                major_landmark="Lagankhel Bus Park",
            ),
            "baneshwor": Stop(
                identifier="baneshwor",
                name="New Baneshwor",
                latitude=27.6870,
                longitude=85.3420,
                ward="Kathmandu-10",
                major_landmark="Parliament Building",
            ),
            "gongabu": Stop(
                identifier="gongabu",
                name="Gongabu",
                latitude=27.7325,
                longitude=85.3080,
                ward="Kathmandu-26",
                major_landmark="New Bus Park",
            ),
            "airport": Stop(
                identifier="airport",
                name="Tribhuvan Airport",
                latitude=27.6988,
                longitude=85.3591,
                ward="Kathmandu-9",
                major_landmark="International Airport",
            ),
            "balaju": Stop(
                identifier="balaju",
                name="Balaju",
                latitude=27.7321,
                longitude=85.3123,
                ward="Kathmandu-16",
                major_landmark="Balaju Industrial Area",
            ),
            "sanepa": Stop(
                identifier="sanepa",
                name="Sanepa",
                latitude=27.6854,
                longitude=85.3001,
                ward="Lalitpur-3",
                major_landmark="Sanepa Height",
            ),
        }

        ring_road_stop_ids = [
            "kalanki",
            "balaju",
            "gongabu",
            "ratna-park",
            "baneshwor",
        ]
        lagankhel_loop_stop_ids = [
            "ratna-park",
            "sanepa",
            "lagankhel",
            "baneshwor",
        ]
        airport_shuttle_stop_ids = [
            "ratna-park",
            "baneshwor",
            "airport",
        ]

        self._routes = {
            "ring-road-bus": Route(
                identifier="ring-road-bus",
                name="Ring Road Bus",
                description="Frequent buses circling Kathmandu Ring Road from Kalanki to New Baneshwor.",
                stop_ids=ring_road_stop_ids,
                supported_vehicle_types=["bus"],
                base_fares_by_vehicle={"bus": config.VEHICLE_TYPE_BASE_FARE["bus"]},
                total_distance_km=16.0,
            ),
            "lagankhel-loop": Route(
                identifier="lagankhel-loop",
                name="Lagankhel Loop",
                description="Microbus loop connecting Ratna Park to Lagankhel via Sanepa.",
                stop_ids=lagankhel_loop_stop_ids,
                supported_vehicle_types=["micro", "tempo"],
                base_fares_by_vehicle={
                    "micro": config.VEHICLE_TYPE_BASE_FARE["micro"],
                    "tempo": config.VEHICLE_TYPE_BASE_FARE["tempo"],
                },
                total_distance_km=11.5,
            ),
            "airport-shuttle": Route(
                identifier="airport-shuttle",
                name="Airport Shuttle",
                description="Direct shuttle from Ratna Park to Tribhuvan Airport via New Baneshwor.",
                stop_ids=airport_shuttle_stop_ids,
                supported_vehicle_types=["micro"],
                base_fares_by_vehicle={"micro": 35},
                total_distance_km=7.2,
            ),
        }

        self._route_stop_projections = {
            "ring-road-bus": [
                RouteStopProjection(stop_id="kalanki", cumulative_distance_km=0.0),
                RouteStopProjection(stop_id="balaju", cumulative_distance_km=4.5),
                RouteStopProjection(stop_id="gongabu", cumulative_distance_km=7.8),
                RouteStopProjection(stop_id="ratna-park", cumulative_distance_km=12.1),
                RouteStopProjection(stop_id="baneshwor", cumulative_distance_km=16.0),
            ],
            "lagankhel-loop": [
                RouteStopProjection(stop_id="ratna-park", cumulative_distance_km=0.0),
                RouteStopProjection(stop_id="sanepa", cumulative_distance_km=3.1),
                RouteStopProjection(stop_id="lagankhel", cumulative_distance_km=6.4),
                RouteStopProjection(stop_id="baneshwor", cumulative_distance_km=11.5),
            ],
            "airport-shuttle": [
                RouteStopProjection(stop_id="ratna-park", cumulative_distance_km=0.0),
                RouteStopProjection(stop_id="baneshwor", cumulative_distance_km=3.4),
                RouteStopProjection(stop_id="airport", cumulative_distance_km=7.2),
            ],
        }

        self._vehicles = {
            "bus-rr-01": Vehicle(
                identifier="bus-rr-01",
                display_name="RR Express 01",
                vehicle_type="bus",
                route_id="ring-road-bus",
                operator_name="Sajha Yatayat",
                capacity=60,
            ),
            "bus-rr-02": Vehicle(
                identifier="bus-rr-02",
                display_name="RR Express 02",
                vehicle_type="bus",
                route_id="ring-road-bus",
                operator_name="Sajha Yatayat",
                capacity=55,
            ),
            "micro-ll-01": Vehicle(
                identifier="micro-ll-01",
                display_name="Lagankhel Micro 01",
                vehicle_type="micro",
                route_id="lagankhel-loop",
                operator_name="Lalitpur Transit",
                capacity=18,
            ),
            "tempo-ll-01": Vehicle(
                identifier="tempo-ll-01",
                display_name="Lagankhel Tempo 01",
                vehicle_type="tempo",
                route_id="lagankhel-loop",
                operator_name="Lalitpur Transit",
                capacity=12,
            ),
            "micro-as-01": Vehicle(
                identifier="micro-as-01",
                display_name="Airport Micro 01",
                vehicle_type="micro",
                route_id="airport-shuttle",
                operator_name="Airport Express",
                capacity=16,
            ),
        }

        now = datetime.utcnow()
        self._vehicle_locations = {
            "bus-rr-01": VehicleLocation(
                vehicle_id="bus-rr-01",
                latitude=27.7005,
                longitude=85.3012,
                speed_kmph=18.0,
                heading_degrees=92.0,
                recorded_at=now - timedelta(seconds=10),
            ),
            "bus-rr-02": VehicleLocation(
                vehicle_id="bus-rr-02",
                latitude=27.7204,
                longitude=85.3125,
                speed_kmph=22.0,
                heading_degrees=140.0,
                recorded_at=now - timedelta(seconds=20),
            ),
            "micro-ll-01": VehicleLocation(
                vehicle_id="micro-ll-01",
                latitude=27.6812,
                longitude=85.3095,
                speed_kmph=15.5,
                heading_degrees=110.0,
                recorded_at=now - timedelta(seconds=15),
            ),
            "tempo-ll-01": VehicleLocation(
                vehicle_id="tempo-ll-01",
                latitude=27.6730,
                longitude=85.3204,
                speed_kmph=12.0,
                heading_degrees=60.0,
                recorded_at=now - timedelta(seconds=5),
            ),
            "micro-as-01": VehicleLocation(
                vehicle_id="micro-as-01",
                latitude=27.6953,
                longitude=85.3492,
                speed_kmph=20.0,
                heading_degrees=80.0,
                recorded_at=now - timedelta(seconds=25),
            ),
        }

    # Normalize timestamps that fall outside the freshness threshold.
    def _ensure_recent_timestamp(self, recorded_at: datetime) -> datetime:
        """Clamp stale timestamps to the current time window."""
        now = datetime.utcnow()
        if recorded_at < now - config.STALE_LOCATION_THRESHOLD:
            return now - timedelta(seconds=config.DEVICE_HEARTBEAT_SECONDS)
        return recorded_at

    # Retrieve all transit stops.
    def list_stops(self) -> List[Dict[str, object]]:
        """Return all stops as dictionaries for serialization."""
        with self._lock:
            return [asdict(stop) for stop in self._stops.values()]

    # Retrieve a single stop by identifier.
    def get_stop(self, stop_id: str) -> Dict[str, object]:
        """Fetch a single stop."""
        with self._lock:
            stop = self._stops[stop_id]
            return asdict(stop)

    # Retrieve all routes with their stop projections.
    def list_routes(self) -> List[Dict[str, object]]:
        """Return all routes."""
        with self._lock:
            routes = []
            for route in self._routes.values():
                payload = asdict(route)
                payload["stops"] = [asdict(self._stops[stop_id]) for stop_id in route.stop_ids]
                payload["stop_projections"] = [
                    asdict(projection)
                    for projection in self._route_stop_projections[route.identifier]
                ]
                routes.append(payload)
            return routes

    # Retrieve a single route by identifier.
    def get_route(self, route_id: str) -> Dict[str, object]:
        """Fetch a single route."""
        with self._lock:
            route = self._routes[route_id]
            payload = asdict(route)
            payload["stops"] = [asdict(self._stops[stop_id]) for stop_id in route.stop_ids]
            payload["stop_projections"] = [
                asdict(projection) for projection in self._route_stop_projections[route_id]
            ]
            payload["vehicles"] = [
                asdict(vehicle)
                for vehicle in self._vehicles.values()
                if vehicle.route_id == route_id
            ]
            return payload

    # Retrieve latest vehicle locations with optional route filter.
    def list_vehicle_locations(self, route_id: str | None = None) -> List[Dict[str, object]]:
        """Return the latest known locations with freshness metadata."""
        with self._lock:
            payload = []
            for vehicle_id, location in self._vehicle_locations.items():
                vehicle = self._vehicles[vehicle_id]
                if route_id and vehicle.route_id != route_id:
                    continue
                normalized_location = location
                normalized_location = VehicleLocation(
                    vehicle_id=location.vehicle_id,
                    latitude=location.latitude,
                    longitude=location.longitude,
                    speed_kmph=location.speed_kmph,
                    heading_degrees=location.heading_degrees,
                    recorded_at=self._ensure_recent_timestamp(location.recorded_at),
                )
                entry = asdict(normalized_location)
                entry["vehicle"] = asdict(vehicle)
                payload.append(entry)
            return payload

    # Insert or update a vehicle location sample.
    def upsert_vehicle_location(self, location: VehicleLocation) -> None:
        """Update the location for a vehicle."""
        with self._lock:
            self._vehicle_locations[location.vehicle_id] = location

    # Compute ETA predictions for a given route.
    def list_vehicle_etas(self, route_id: str) -> List[Dict[str, object]]:
        """Return computed ETA data for the route."""
        locations = self.list_vehicle_locations(route_id)
        stop_projections = self._route_stop_projections[route_id]
        etas: List[VehicleEta] = []
        for location in locations:
            vehicle = self._vehicles[location["vehicle_id"]]
            projection_list = self._route_stop_projections[vehicle.route_id]
            for projection in projection_list:
                eta_minutes = self._calculate_eta_minutes(location, projection)
                etas.append(
                    VehicleEta(
                        vehicle_id=vehicle.identifier,
                        stop_id=projection.stop_id,
                        eta_minutes=eta_minutes,
                        distance_remaining_km=max(
                            projection.cumulative_distance_km
                            - self._distance_travelled_for_vehicle(vehicle, location),
                            0.05,
                        ),
                    )
                )
        return [asdict(eta) for eta in etas]

    # Estimate arrival time for a vehicle at a particular stop.
    def _calculate_eta_minutes(self, location: Dict[str, object], projection: RouteStopProjection) -> float:
        """Calculate ETA minutes for a vehicle relative to a stop projection."""
        vehicle = self._vehicles[location["vehicle_id"]]
        route_projections = self._route_stop_projections[vehicle.route_id]
        vehicle_distance = self._distance_travelled_for_vehicle(vehicle, location)
        remaining_distance = max(
            projection.cumulative_distance_km - vehicle_distance,
            0.1,
        )
        avg_speed = config.VEHICLE_TYPE_SPEED_KMPH[vehicle.vehicle_type]
        return (remaining_distance / max(avg_speed, 5)) * 60 + config.AVERAGE_SEGMENT_BUFFER_MINUTES

    # Estimate travelled distance along a route for a vehicle.
    def _distance_travelled_for_vehicle(
        self, vehicle: Vehicle, location: Dict[str, object]
    ) -> float:
        """Estimate the completed distance along a route for a vehicle."""
        route_projections = self._route_stop_projections[vehicle.route_id]
        latest_projection = route_projections[int(datetime.utcnow().timestamp()) % len(route_projections)]
        return latest_projection.cumulative_distance_km * 0.8

    # Synthesize a mock trip plan between two stops.
    def create_mock_trip_plan(
        self,
        origin: str,
        destination: str,
    ) -> Dict[str, object]:
        """Return a composed multi-leg plan from origin to destination."""
        with self._lock:
            legs: List[TransitLeg] = []
            origin_stop = self._stops.get(origin, next(iter(self._stops.values())))
            destination_stop = self._stops.get(destination, next(iter(self._stops.values())))

            if origin_stop.identifier == destination_stop.identifier:
                return asdict(
                    TransitPlan(
                        origin_label=origin_stop.name,
                        destination_label=destination_stop.name,
                        total_duration_minutes=10.0,
                        total_distance_meters=500,
                        legs=[
                            TransitLeg(
                                leg_type="walk",
                                title="Walk to Destination",
                                from_point=origin_stop.name,
                                to_point=destination_stop.name,
                                vehicle_type=None,
                                route_id=None,
                                duration_minutes=10.0,
                                distance_meters=500,
                            )
                        ],
                    )
                )

            legs.append(
                TransitLeg(
                    leg_type="walk",
                    title="Walk to nearest stop",
                    from_point="Origin",
                    to_point=origin_stop.name,
                    vehicle_type=None,
                    route_id=None,
                    duration_minutes=12.0,
                    distance_meters=900,
                )
            )

            legs.append(
                TransitLeg(
                    leg_type="ride",
                    title="Ride ring road bus",
                    from_point=origin_stop.name,
                    to_point=destination_stop.name,
                    vehicle_type="bus",
                    route_id="ring-road-bus",
                    duration_minutes=32.0,
                    distance_meters=6200,
                )
            )

            legs.append(
                TransitLeg(
                    leg_type="walk",
                    title="Walk to destination",
                    from_point=destination_stop.name,
                    to_point="Destination",
                    vehicle_type=None,
                    route_id=None,
                    duration_minutes=8.0,
                    distance_meters=600,
                )
            )

            plan = TransitPlan(
                origin_label=origin_stop.name,
                destination_label=destination_stop.name,
                total_duration_minutes=sum(leg.duration_minutes for leg in legs),
                total_distance_meters=sum(leg.distance_meters for leg in legs),
                legs=legs,
            )
            return asdict(plan)

    # Determine whether the vehicle is registered in the system.
    def has_vehicle(self, vehicle_id: str) -> bool:
        """Return True if the vehicle exists."""
        with self._lock:
            return vehicle_id in self._vehicles


store = DataStore()
