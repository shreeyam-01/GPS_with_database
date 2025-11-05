"""Application-wide configuration constants for the transit backend."""

from datetime import timedelta

# General application configuration constants
CITY_NAME = "Kathmandu"
COUNTRY_NAME = "Nepal"
CITY_CENTER_LATITUDE = 27.7172
CITY_CENTER_LONGITUDE = 85.3240
DEFAULT_MAP_ZOOM = 13
EARTH_RADIUS_KM = 6371.0

# Vehicle update settings
DEVICE_HEARTBEAT_SECONDS = 5
STALE_LOCATION_THRESHOLD = timedelta(minutes=5)

# Transit system heuristics
METERS_PER_KILOMETER = 1000
AVERAGE_SEGMENT_BUFFER_MINUTES = 2

VEHICLE_TYPE_SPEED_KMPH = {
    "bus": 20,
    "micro": 25,
    "tempo": 18,
}

VEHICLE_TYPE_BASE_FARE = {
    "bus": 20,
    "micro": 25,
    "tempo": 15,
}

TRANSFER_PENALTY_MINUTES = 8
WALKING_SPEED_KMPH = 4
MAX_DIRECT_DISTANCE_METERS = 750
