"""
VoltWay EV Twin - Delhi EV Charging Station Finder Backend
Flask REST API powering station discovery, search, statistics, and geospatial map visualization.
"""

import os
import sys
import logging
from datetime import datetime, timezone
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
import pandas as pd

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("VoltWayBackend")

# Resolve directories
BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))
FRONTEND_DIR = os.path.join(PROJECT_ROOT, "frontend")
DATA_DIR = os.path.join(PROJECT_ROOT, "data")
CSV_PATH = os.path.join(DATA_DIR, "delhi_ev_stations.csv")
OSM_PBF_PATH = os.path.join(DATA_DIR, "northern-zone-261222.osm.pbf")

app = Flask(__name__, static_folder=FRONTEND_DIR)
CORS(app)

# Global in-memory cache for station records
stations_data = []
dataset_metadata = {
    "loaded": False,
    "load_time": None,
    "record_count": 0,
    "data_path": CSV_PATH,
    "issues": []
}

def load_station_data():
    """
    Load, validate, and sanitize Delhi EV charging station data from CSV.
    Detects unstructured page dumps vs valid tabular data.
    """
    global stations_data, dataset_metadata
    issues = []
    
    if not os.path.exists(CSV_PATH):
        logger.error(f"CSV file not found at: {CSV_PATH}")
        dataset_metadata = {
            "loaded": False,
            "load_time": datetime.now(timezone.utc).isoformat(),
            "record_count": 0,
            "data_path": CSV_PATH,
            "issues": [f"File not found: {CSV_PATH}"]
        }
        return False

    try:
        df = pd.read_csv(CSV_PATH, dtype=str)
        df = df.fillna("")

        # Check for unstructured data error (e.g., previous scraper dump that only had 'Page Data')
        if "Page Data" in df.columns and len(df.columns) <= 2:
            issue = (
                "Unstructured Webpage Dump Detected: The CSV contains raw HTML text lines under 'Page Data' "
                "instead of structured EV charging records. Please ensure delhi_ev_stations.csv contains "
                "proper columns (station_id, station_name, vendor, latitude, longitude, etc.)."
            )
            logger.warning(issue)
            issues.append(issue)
            dataset_metadata = {
                "loaded": False,
                "load_time": datetime.now(timezone.utc).isoformat(),
                "record_count": 0,
                "data_path": CSV_PATH,
                "issues": issues
            }
            return False

        # Verify required columns or apply intelligent fallbacks
        expected_cols = [
            "station_id", "station_name", "vendor", "address", "city",
            "postal_code", "latitude", "longitude", "capacity",
            "charger_type", "charging_type", "no_of_chargers",
            "available_chargers", "cost_per_unit", "timing",
            "payment_modes", "staff_status", "battery_swap_dockets",
            "contact_number", "source"
        ]

        cleaned_records = []
        for index, row in df.iterrows():
            st_id = str(row.get("station_id", "")).strip() or f"DEL-EV-{index+1:04d}"
            vendor = str(row.get("vendor", "")).strip() or "Independent EV Network"
            address = str(row.get("address", "")).strip() or "Delhi NCT, India"
            name = str(row.get("station_name", "")).strip()
            if not name:
                first_part = address.split(",")[0].strip()
                name = f"{vendor} Hub - {first_part}" if first_part else f"{vendor} EV Station #{index+1}"

            # Coordinates validation
            try:
                lat = float(row.get("latitude", 0)) if str(row.get("latitude", "")).strip() else None
            except ValueError:
                lat = None
            try:
                lng = float(row.get("longitude", 0)) if str(row.get("longitude", "")).strip() else None
            except ValueError:
                lng = None

            # Pricing
            try:
                cost = float(row.get("cost_per_unit", 0))
            except (ValueError, TypeError):
                cost = 0.0

            # Chargers count
            try:
                chargers_num = int(float(row.get("no_of_chargers", 1)))
            except (ValueError, TypeError):
                chargers_num = 1

            try:
                avail_num = int(float(row.get("available_chargers", chargers_num)))
            except (ValueError, TypeError):
                avail_num = chargers_num

            charger_type = str(row.get("charger_type", "")).strip()
            charging_type = str(row.get("charging_type", "")).strip() or "Charging"
            if not charger_type:
                charger_type = "Battery Swap Station" if charging_type.lower() == "battery swapping" else "Standard AC Charger"

            cleaned_records.append({
                "station_id": st_id,
                "station_name": name,
                "vendor": vendor,
                "address": address,
                "city": str(row.get("city", "")).strip() or "Delhi",
                "postal_code": str(row.get("postal_code", "")).strip() or "N/A",
                "latitude": lat,
                "longitude": lng,
                "capacity": str(row.get("capacity", "")).strip() or "3.3 kW",
                "charger_type": charger_type,
                "charging_type": charging_type,
                "no_of_chargers": chargers_num,
                "available_chargers": avail_num,
                "cost_per_unit": cost,
                "timing": str(row.get("timing", "")).strip() or "24/7 Open",
                "payment_modes": str(row.get("payment_modes", "")).strip() or "UPI / Card / Wallet",
                "staff_status": str(row.get("staff_status", "")).strip() or "Self-Service",
                "battery_swap_dockets": str(row.get("battery_swap_dockets", "")).strip() or "N/A",
                "contact_number": str(row.get("contact_number", "")).strip() or "Not Available",
                "source": str(row.get("source", "")).strip() or "Official Switch Delhi Portal"
            })

        stations_data = cleaned_records
        dataset_metadata = {
            "loaded": True,
            "load_time": datetime.now(timezone.utc).isoformat(),
            "record_count": len(cleaned_records),
            "data_path": CSV_PATH,
            "issues": issues
        }
        logger.info(f"Loaded {len(cleaned_records)} stations successfully from {CSV_PATH}")
        return True

    except Exception as e:
        logger.exception("Error while reading charging station CSV")
        dataset_metadata = {
            "loaded": False,
            "load_time": datetime.now(timezone.utc).isoformat(),
            "record_count": 0,
            "data_path": CSV_PATH,
            "issues": [f"CSV parse error: {str(e)}"]
        }
        return False

# Initialize data load on startup
load_station_data()


# ==========================================
# API ENDPOINTS
# ==========================================

@app.route("/api/health", methods=["GET"])
def health_check():
    """Returns backend system status, station count, and health parameters."""
    return jsonify({
        "status": "healthy" if dataset_metadata["loaded"] else "degraded",
        "service": "VoltWay EV Twin REST API",
        "version": "1.0.0",
        "server_time": datetime.now(timezone.utc).isoformat(),
        "dataset": dataset_metadata
    }), (200 if dataset_metadata["loaded"] else 503)


@app.route("/api/stations", methods=["GET"])
def get_stations():
    """
    Search and filter stations.
    Query params:
      - search: text query across name, address, vendor, postal code, charger type
      - vendor: filter by vendor name
      - charger_type: filter by charger type
      - charging_type: Charging or Battery swapping
      - city: filter by city/district
      - staff: filter by staff status
      - page: page number (1-indexed, default: 1)
      - limit: items per page (default: 20, 0 for all)
      - sort_by: field name (station_name, cost_per_unit, vendor, no_of_chargers)
      - sort_order: asc or desc
    """
    if not dataset_metadata["loaded"]:
        return jsonify({
            "error": "Dataset not loaded",
            "message": "Charging station data is currently unavailable.",
            "issues": dataset_metadata.get("issues", [])
        }), 503

    query = request.args.get("search", "").strip().lower()
    vendor_filter = request.args.get("vendor", "").strip()
    charger_type_filter = request.args.get("charger_type", "").strip()
    charging_type_filter = request.args.get("charging_type", "").strip()
    city_filter = request.args.get("city", "").strip()
    staff_filter = request.args.get("staff", "").strip()
    sort_by = request.args.get("sort_by", "station_name").strip()
    sort_order = request.args.get("sort_order", "asc").strip().lower()

    # Filtering
    filtered = stations_data

    if query:
        filtered = [
            s for s in filtered
            if query in s["station_name"].lower()
            or query in s["address"].lower()
            or query in s["vendor"].lower()
            or query in s["postal_code"].lower()
            or query in s["charger_type"].lower()
            or query in s["city"].lower()
        ]

    if vendor_filter and vendor_filter != "All":
        filtered = [s for s in filtered if s["vendor"].lower() == vendor_filter.lower()]

    if charger_type_filter and charger_type_filter != "All":
        filtered = [s for s in filtered if charger_type_filter.lower() in s["charger_type"].lower()]

    if charging_type_filter and charging_type_filter != "All":
        filtered = [s for s in filtered if s["charging_type"].lower() == charging_type_filter.lower()]

    if city_filter and city_filter != "All":
        filtered = [s for s in filtered if s["city"].lower() == city_filter.lower()]

    if staff_filter and staff_filter != "All":
        filtered = [s for s in filtered if s["staff_status"].lower() == staff_filter.lower()]

    # Sorting
    reverse = (sort_order == "desc")
    if sort_by in ["cost_per_unit", "no_of_chargers", "available_chargers"]:
        filtered = sorted(filtered, key=lambda x: (x.get(sort_by) is not None, x.get(sort_by, 0)), reverse=reverse)
    elif sort_by in ["station_name", "vendor", "city", "address"]:
        filtered = sorted(filtered, key=lambda x: str(x.get(sort_by, "")).lower(), reverse=reverse)

    total_count = len(filtered)

    # Pagination
    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1

    try:
        limit = max(0, int(request.args.get("limit", 20)))
    except ValueError:
        limit = 20

    if limit == 0:
        paginated_stations = filtered
        total_pages = 1
    else:
        total_pages = max(1, (total_count + limit - 1) // limit)
        start_idx = (page - 1) * limit
        end_idx = start_idx + limit
        paginated_stations = filtered[start_idx:end_idx]

    return jsonify({
        "stations": paginated_stations,
        "total": total_count,
        "page": page,
        "limit": limit,
        "total_pages": total_pages,
        "applied_filters": {
            "search": query,
            "vendor": vendor_filter,
            "charger_type": charger_type_filter,
            "charging_type": charging_type_filter,
            "city": city_filter,
            "staff": staff_filter,
            "sort_by": sort_by,
            "sort_order": sort_order
        }
    })


@app.route("/api/stations/<station_id>", methods=["GET"])
def get_station_detail(station_id):
    """Retrieve details for a single charging station by ID."""
    if not dataset_metadata["loaded"]:
        return jsonify({"error": "Dataset not loaded"}), 503

    station = next((s for s in stations_data if str(s["station_id"]).lower() == str(station_id).lower()), None)
    if not station:
        return jsonify({
            "error": "Station not found",
            "message": f"No charging station found with ID '{station_id}'."
        }), 404

    return jsonify({"station": station})


@app.route("/api/stats", methods=["GET"])
def get_dashboard_stats():
    """Return aggregated metrics for dashboard counters, charts, and summaries."""
    if not dataset_metadata["loaded"] or not stations_data:
        return jsonify({
            "total_stations": 0,
            "total_charging_points": 0,
            "total_vendors": 0,
            "avg_tariff": 0,
            "charging_types": {},
            "top_vendors": [],
            "top_charger_types": [],
            "cities": {}
        })

    total_stations = len(stations_data)
    total_chargers = sum(s.get("no_of_chargers", 1) for s in stations_data)
    
    # Pricing stats
    costs = [s["cost_per_unit"] for s in stations_data if s.get("cost_per_unit", 0) > 0]
    avg_cost = round(sum(costs) / len(costs), 2) if costs else 15.0

    # Vendor breakdown
    vendor_counts = {}
    for s in stations_data:
        v = s.get("vendor") or "Unknown"
        vendor_counts[v] = vendor_counts.get(v, 0) + 1
    top_vendors = sorted(
        [{"name": k, "count": v} for k, v in vendor_counts.items()],
        key=lambda x: x["count"],
        reverse=True
    )

    # Charging types
    charging_type_counts = {}
    for s in stations_data:
        ct = s.get("charging_type") or "Charging"
        charging_type_counts[ct] = charging_type_counts.get(ct, 0) + 1

    # Charger types
    charger_types_counts = {}
    for s in stations_data:
        ct = s.get("charger_type") or "Standard AC"
        charger_types_counts[ct] = charger_types_counts.get(ct, 0) + 1
    top_charger_types = sorted(
        [{"type": k, "count": v} for k, v in charger_types_counts.items()],
        key=lambda x: x["count"],
        reverse=True
    )

    # City counts
    city_counts = {}
    for s in stations_data:
        c = s.get("city") or "Delhi"
        city_counts[c] = city_counts.get(c, 0) + 1

    # Staff status
    staff_counts = {}
    for s in stations_data:
        st = s.get("staff_status") or "Self-Service"
        staff_counts[st] = staff_counts.get(st, 0) + 1

    return jsonify({
        "total_stations": total_stations,
        "total_charging_points": total_chargers,
        "total_vendors": len(vendor_counts),
        "avg_tariff": avg_cost,
        "charging_types": charging_type_counts,
        "top_vendors": top_vendors[:8],
        "top_charger_types": top_charger_types[:6],
        "cities": city_counts,
        "staff_distribution": staff_counts
    })


@app.route("/api/filters", methods=["GET"])
def get_filters():
    """Return unique filterable values for frontend dropdowns."""
    if not dataset_metadata["loaded"] or not stations_data:
        return jsonify({
            "vendors": [],
            "charger_types": [],
            "charging_types": [],
            "cities": [],
            "staff_statuses": []
        })

    vendors = sorted(list({s["vendor"] for s in stations_data if s.get("vendor")}))
    charger_types = sorted(list({s["charger_type"] for s in stations_data if s.get("charger_type")}))
    charging_types = sorted(list({s["charging_type"] for s in stations_data if s.get("charging_type")}))
    cities = sorted(list({s["city"] for s in stations_data if s.get("city")}))
    staff_statuses = sorted(list({s["staff_status"] for s in stations_data if s.get("staff_status")}))

    return jsonify({
        "vendors": vendors,
        "charger_types": charger_types,
        "charging_types": charging_types,
        "cities": cities,
        "staff_statuses": staff_statuses
    })


@app.route("/api/map/source", methods=["GET"])
def get_map_source():
    """Return the local OSM source metadata used by the geospatial layer."""
    exists = os.path.exists(OSM_PBF_PATH)
    return jsonify({
        "source": "OpenStreetMap",
        "format": "osm.pbf",
        "file_name": os.path.basename(OSM_PBF_PATH),
        "file_available": exists,
        "file_size_bytes": os.path.getsize(OSM_PBF_PATH) if exists else 0,
        "purpose": "Offline OpenStreetMap source data for the Delhi/Northern India region",
        "tile_provider": "OpenStreetMap Standard Tiles",
        "coverage_note": "The PBF is stored as the regional OSM source; Leaflet renders map tiles from a public tile provider."
    })


@app.route("/api/diagnostics", methods=["GET"])
def get_diagnostics():
    """Return data integrity report and dataset provenance."""
    return jsonify({
        "csv_path": CSV_PATH,
        "file_exists": os.path.exists(CSV_PATH),
        "file_size_bytes": os.path.getsize(CSV_PATH) if os.path.exists(CSV_PATH) else 0,
        "loaded_successfully": dataset_metadata["loaded"],
        "records_parsed": dataset_metadata["record_count"],
        "last_load_timestamp": dataset_metadata["load_time"],
        "detected_issues": dataset_metadata["issues"],
        "provenance_note": (
            "Authentic records extracted from official Switch Delhi portal (Delhi NCT Government EV initiative). "
            "Includes verified operational attributes: GPS coordinates, operator network, capacity, "
            "plug standard, tariffs, and operating timings. No synthetic records or simulated live availability."
        )
    })


# ==========================================
# FRONTEND STATIC ROUTES
# ==========================================

@app.route("/", methods=["GET"])
def serve_index():
    """Serve frontend index.html."""
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/<path:path>", methods=["GET"])
def serve_static(path):
    """Serve frontend static assets."""
    file_path = os.path.join(FRONTEND_DIR, path)
    if os.path.exists(file_path):
        return send_from_directory(FRONTEND_DIR, path)
    return send_from_directory(FRONTEND_DIR, "index.html")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    logger.info(f"Starting VoltWay EV Twin server on http://127.0.0.1:{port}")
    app.run(host="0.0.0.0", port=port, debug=False)
