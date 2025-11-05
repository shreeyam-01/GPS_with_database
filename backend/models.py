"""Dataclass models for the Kathmandu transit tracker backend."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Dict, List, Optional


@dataclass(slots=True)
class Stop:
    """Represents a transit stop within the city."""

    identifier: str
    name: str
    latitude: float
    longitude: float
    ward: str
    major_landmark: Optional[str] = None


@dataclass(slots=True)
class Route:
    """Describes an ordered collection of stops serviced by vehicle types."""

    identifier: str
    name: str
    description: str
    stop_ids: List[str]
    supported_vehicle_types: List[str]
    base_fares_by_vehicle: Dict[str, int]
    total_distance_km: float


@dataclass(slots=True)
class Vehicle:
    """Captures identifying information about a vehicle assigned to a route."""

    identifier: str
    display_name: str
    vehicle_type: str
    route_id: str
    operator_name: str
    capacity: int
    contact_number: Optional[str] = None


@dataclass(slots=True)
class VehicleLocation:
    """Stores the latest telemetry for a given vehicle."""

    vehicle_id: str
    latitude: float
    longitude: float
    speed_kmph: float
    heading_degrees: float
    recorded_at: datetime


@dataclass(slots=True)
class RouteStopProjection:
    """Provides distance metadata for a stop along a route."""

    stop_id: str
    cumulative_distance_km: float


@dataclass(slots=True)
class VehicleEta:
    """Represents an ETA prediction for a vehicle reaching a stop."""

    vehicle_id: str
    stop_id: str
    eta_minutes: float
    distance_remaining_km: float


@dataclass(slots=True)
class TransitLeg:
    """Defines a segment within a suggested trip plan."""

    leg_type: str
    title: str
    from_point: str
    to_point: str
    vehicle_type: Optional[str]
    route_id: Optional[str]
    duration_minutes: float
    distance_meters: float


@dataclass(slots=True)
class TransitPlan:
    """Aggregates a full trip plan comprised of multiple legs."""

    origin_label: str
    destination_label: str
    total_duration_minutes: float
    total_distance_meters: float
    legs: List[TransitLeg] = field(default_factory=list)
