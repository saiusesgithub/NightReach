"""Geographic primitives for the Hyderabad synthetic scenario."""

from math import asin, cos, radians, sin, sqrt

EARTH_RADIUS_M = 6_371_008.8


def validate_point(latitude, longitude) -> None:
    if (type(latitude) not in (int, float) or not -90 <= latitude <= 90
            or type(longitude) not in (int, float) or not -180 <= longitude <= 180):
        raise ValueError("coordinates must be finite WGS84 latitude and longitude in degrees")


def great_circle_m(lat_a: float, lon_a: float, lat_b: float, lon_b: float) -> int:
    """Return haversine distance in whole meters using the IUGG mean Earth radius."""
    validate_point(lat_a, lon_a)
    validate_point(lat_b, lon_b)
    phi_a, phi_b = radians(lat_a), radians(lat_b)
    h = sin((phi_b - phi_a) / 2) ** 2 + cos(phi_a) * cos(phi_b) * sin(radians(lon_b - lon_a) / 2) ** 2
    return round(2 * EARTH_RADIUS_M * asin(sqrt(min(1, h))))


def local_m(latitude: float, longitude: float, origin: tuple[float, float]) -> tuple[int, int]:
    """Project a local point to approximate east/north offsets for legacy displays."""
    lat_0, lon_0 = origin
    validate_point(latitude, longitude)
    validate_point(lat_0, lon_0)
    longitude_offset = (longitude - lon_0 + 180) % 360 - 180
    east = EARTH_RADIUS_M * radians(longitude_offset) * cos(radians(lat_0))
    north = EARTH_RADIUS_M * radians(latitude - lat_0)
    return round(east), round(north)
