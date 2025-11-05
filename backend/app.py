"""Flask application exposing the transit tracker API."""

from __future__ import annotations

from datetime import datetime
from http import HTTPStatus
from typing import Any, Dict, Tuple

from flask import Flask, jsonify, request
from flask_cors import CORS

from . import config
from .data_store import store
from .models import VehicleLocation

app = Flask(__name__)
CORS(app)


# Provide static metadata about the transit network.
@app.get("/api/metadata")
def get_metadata() -> Any:
    """Return general metadata for the frontend application."""
    payload: Dict[str, Any] = {
        "city": config.CITY_NAME,
        "country": config.COUNTRY_NAME,
        "deviceHeartbeatSeconds": config.DEVICE_HEARTBEAT_SECONDS,
        "map": {
            "centerLatitude": config.CITY_CENTER_LATITUDE,
            "centerLongitude": config.CITY_CENTER_LONGITUDE,
            "defaultZoom": config.DEFAULT_MAP_ZOOM,
        },
        "walkingSpeedKmph": config.WALKING_SPEED_KMPH,
        "transferPenaltyMinutes": config.TRANSFER_PENALTY_MINUTES,
        "supportedVehicleTypes": [
            {
                "type": vehicle_type,
                "speedKmph": config.VEHICLE_TYPE_SPEED_KMPH[vehicle_type],
                "baseFare": config.VEHICLE_TYPE_BASE_FARE.get(vehicle_type, 0),
            }
            for vehicle_type in config.VEHICLE_TYPE_SPEED_KMPH
        ],
    }
    return jsonify(payload)


# List all transit stops in the city.
@app.get("/api/stops")
def list_stops() -> Any:
    """Return the complete stop catalog."""
    return jsonify(store.list_stops())


# Retrieve a single stop by identifier.
@app.get("/api/stops/<stop_id>")
def get_stop(stop_id: str) -> Tuple[Any, HTTPStatus] | Any:
    """Return a single stop."""
    try:
        return jsonify(store.get_stop(stop_id))
    except KeyError:
        return jsonify({"message": "Stop not found"}), HTTPStatus.NOT_FOUND


# List all routes with details and assigned vehicles.
@app.get("/api/routes")
def list_routes() -> Any:
    """Return all routes."""
    return jsonify(store.list_routes())


# Retrieve a single route by identifier.
@app.get("/api/routes/<route_id>")
def get_route(route_id: str) -> Tuple[Any, HTTPStatus] | Any:
    """Return a single route."""
    try:
        return jsonify(store.get_route(route_id))
    except KeyError:
        return jsonify({"message": "Route not found"}), HTTPStatus.NOT_FOUND


# List latest locations for vehicles, optionally filtered by route.
@app.get("/api/vehicles")
def list_vehicle_locations() -> Any:
    """Return current vehicle locations."""
    route_id = request.args.get("routeId")
    return jsonify(store.list_vehicle_locations(route_id))


# List ETA predictions for all stops along a route.
@app.get("/api/routes/<route_id>/etas")
def list_route_etas(route_id: str) -> Tuple[Any, HTTPStatus] | Any:
    """Return ETA predictions for a route."""
    try:
        return jsonify(store.list_vehicle_etas(route_id))
    except KeyError:
        return jsonify({"message": "Route not found"}), HTTPStatus.NOT_FOUND


# Generate a mock multi-leg trip plan across the network.
@app.get("/api/trip-plan")
def generate_trip_plan() -> Tuple[Any, HTTPStatus] | Any:
    """Return a mock trip plan between two stops."""
    origin = request.args.get("origin")
    destination = request.args.get("destination")

    if not origin or not destination:
        return (
            jsonify({"message": "origin and destination query params are required"}),
            HTTPStatus.BAD_REQUEST,
        )

    return jsonify(store.create_mock_trip_plan(origin, destination))


# Accept telemetry payloads from onboard devices.
@app.post("/api/telemetry")
def ingest_telemetry() -> Tuple[Any, HTTPStatus]:
    """Persist incoming telemetry samples from vehicles."""
    payload: Dict[str, Any] = request.get_json(force=True, silent=True) or {}

    vehicle_id = payload.get("vehicleId")
    latitude = payload.get("latitude")
    longitude = payload.get("longitude")

    if not vehicle_id or latitude is None or longitude is None:
        return (
            jsonify({"message": "vehicleId, latitude, and longitude are required"}),
            HTTPStatus.BAD_REQUEST,
        )

    speed_kmph = float(payload.get("speedKmph", 0.0))
    heading_degrees = float(payload.get("headingDegrees", 0.0))
    recorded_at_raw = payload.get("recordedAt")

    try:
        recorded_at = (
            datetime.fromisoformat(recorded_at_raw)
            if recorded_at_raw
            else datetime.utcnow()
        )
    except ValueError:
        return (
            jsonify({"message": "recordedAt must be ISO formatted"}),
            HTTPStatus.BAD_REQUEST,
        )

    if not store.has_vehicle(vehicle_id):
        return jsonify({"message": "Vehicle not registered"}), HTTPStatus.NOT_FOUND

    location = VehicleLocation(
        vehicle_id=vehicle_id,
        latitude=float(latitude),
        longitude=float(longitude),
        speed_kmph=speed_kmph,
        heading_degrees=heading_degrees,
        recorded_at=recorded_at,
    )
    store.upsert_vehicle_location(location)
    return jsonify({"status": "ok"}), HTTPStatus.ACCEPTED


# Health check endpoint for deployment environments.
@app.get("/healthz")
def health_check() -> Any:
    """Expose a simple health status payload."""
    return jsonify({"status": "healthy"})


# Run the app when executed directly.
def main() -> None:
    """Run the development server."""
    app.run(debug=True, port=5000)


if __name__ == "__main__":
    main()
