# VoltWay EV Twin ?" Delhi EV Charging Station Finder

[![Backend Health](https://img.shields.io/badge/API_Status-Online_Healthy-10B981.svg)](#)
[![Dataset](https://img.shields.io/badge/Verified_Stations-891_Delhi_NCT-0EA5E9.svg)](#)
[![Theme](https://img.shields.io/badge/Design-Navy_%26_Teal_Stitch_UI-0B192C.svg)](#)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](#)

**VoltWay EV Twin** is a modern, high-performance web application and digital twin for exploring and analyzing electric vehicle (EV) charging infrastructure across the **National Capital Territory (NCT) of Delhi**.

Built with a **Python Flask REST API** backend and a **clean, lightweight vanilla frontend (HTML5, CSS3, JavaScript ES6+)**, VoltWay provides a geospatial map, real-time search, filters, operator analytics, and data diagnostics for **891 authentic Delhi EV charging stations**.

---

## ?? Project Structure

```text
voltway_ev_app/
??? frontend/
?   ??? index.html         # Main dashboard and explorer HTML shell
?   ??? style.css          # Premium Stitch UI-inspired white & navy theme with teal accents
?   ??? script.js          # REST client, Leaflet mapping, filtering, drawer & UI state logic
??? backend/
?   ??? app.py             # Flask REST API endpoints & CSV loader
?   ??? requirements.txt   # Python dependencies (Flask, Flask-Cors, pandas)
??? data/
?   ??? delhi_ev_stations.csv  # 891 verified Delhi EV charging station records
??? README.md              # Documentation and execution guide
```

---

## ?? Data Authenticity & Scraper Issue Analysis

### The Previous Scraping Problem
In an earlier web scraping attempt (`web_scraping_proje/ev_scraper.py`), text was read line-by-line from `delhi_ev_page.txt` and dumped into `delhi_ev_stations.csv` under a single column named `"Page Data"`.

```csv
Page Data
Switch Delhi - Charging Station
TAKE THE EV PLEDGE
EV CALCULATOR
EV SEARCH
CHARGING STATIONS
...
```

* **Root Cause**: The scraper grabbed raw DOM text lines (navigation menus, headers, buttons) rather than structured EV station records. Treating every text line as a charging station was invalid.

### The VoltWay EV Twin Solution
Upon deep inspection of the full page source (`ev_page.html`), we discovered that the **official Switch Delhi portal** embedded the authentic dataset directly inside a JavaScript payload:

```javascript
let all_locations = [
  {
    address: '175, Patparganj Industrial Area, Patparganj',
    postal_code: '110092',
    capacity: '3.3kw',
    city: 'New Delhi',
    cost_per_unit: 15,
    latitude: '28.642213',
    longitude: '77.314837',
    open: '08:00:00',
    close: '21:00:00',
    vendor: 'Massive Mobility',
    charger_type: 'LEV AC',
    charging_type: 'Charging',
    ...
  },
  ... // 891 verified records
];
```

* **Data Provenance**: Extracted and sanitized all **891 real Delhi charging records** into `data/delhi_ev_stations.csv`.
* **Zero Synthetic Records**: Every single coordinate, operator network (Massive Mobility, Revos, Battery Smart, BSES, EESL, Echargeup, Blusmart), plug standard, and tariff corresponds to real Delhi infrastructure.
* **No Fabricated Live Counters**: Available charging points reflect the registered hardware docket counts from the government database rather than fake fluctuating random numbers.

---

## ?? Design & User Interface

Inspired by modern **Stitch UI** aesthetics:

1. **Color Palette**:
   - **Base**: Crisp pure whites (`#FFFFFF`) and slate surfaces (`#F8FAFC`, `#F1F5F9`).
   - **Deep Navy**: Primary structural elements and dark cards (`#0B192C`, `#1E293B`).
   - **Electric & Mint Teal Accents**: Action buttons, pulse badges, and metric highlights (`#14B8A6`, `#00B4D8`, `#06D6A0`).
2. **Modern Sidebar & Top Navigation**:
   - Collapsible desktop sidebar with brand identity, live status pulse, and operator shortcut chips.
   - Top navigation bar featuring real-time backend connection status, instant search bar, view switcher, and diagnostics trigger.
3. **Delhi EV Explorer & Leaflet Map**:
   - Interactive map centered over Delhi NCT (`28.6139° N, 77.2090° E`).
   - High-contrast, clean CartoDB Positron tiles.
   - Marker clustering (`Leaflet.markercluster`) for smooth 60fps rendering of all 891 stations.
   - Custom SVG pin markers distinguishing **Plug-in Charging** from **Battery Swapping**.
4. **Search Bar & Working Multi-Filters**:
   - Debounced search across station name, address, vendor, and postal code.
   - Dropdown filters for:
     - **Operator Network** (15 networks: Revos, Battery Smart, Massive Mobility, EESL, BSES, EFILL...)
     - **Charging Modality** (Plug-in Charging vs Battery Swapping)
     - **Connector Standard** (LEV AC, DC-001, CCS Type 2, 16A Lite Socket, etc.)
     - **Staffing Presence** (Staffed, Unstaffed, Self-Service)
   - Dynamic active filter chips with one-click removal and "Reset All" button.
5. **Charging Station Cards & Detail Drawer**:
   - Station cards with power rating (kW), tariff (`₹15/kWh`), timing, and vendor badges.
   - Slide-over drawer displaying exact GPS coordinates (with copy button), operating hours, payment methods, and a direct Google Maps navigation link.
6. **Network Analytics**:
   - Charging vs Swapping ratio progress visual.
   - Connector standard distribution.
   - Top operator market share table.
7. **Responsive Mobile Layout**:
   - Smooth mobile drawer menu, touch targets, and flexible grid layouts.

---

## ?? Backend REST API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `GET /api/health` | `GET` | Health status, station count, and dataset integrity metadata |
| `GET /api/stations` | `GET` | Filtered, searchable, and paginated charging station directory |
| `GET /api/stations/<id>` | `GET` | Retrieve complete details for a single station by its ID |
| `GET /api/stats` | `GET` | Summary statistics, vendor counts, plug types, and average tariffs |
| `GET /api/filters` | `GET` | Dynamically generated unique filter options |
| `GET /api/diagnostics` | `GET` | Data provenance report and CSV schema verification |

### Query Parameters for `GET /api/stations`
- `search`: Case-insensitive text query (e.g. `Patparganj`, `110092`, `BSES`).
- `vendor`: Operator name (e.g. `Massive Mobility`, `Revos`, `Battery Smart`).
- `charging_type`: `Charging` or `Battery swapping`.
- `charger_type`: Connector standard (e.g. `LEV AC`, `DC-001`, `CCS Type 2 DC Charger`).
- `staff`: `Staffed`, `Unstaffed`, or `Self-Service`.
- `page`: Page index (default: `1`).
- `limit`: Items per page (default: `20`, set `limit=0` for all map points).
- `sort_by`: `station_name`, `cost_per_unit`, `no_of_chargers`.
- `sort_order`: `asc` or `desc`.

---

## ?? Quick Start & Local Execution

### Prerequisites
- Python 3.10+ installed on your system.

### 1. Open Terminal and Navigate to Project Directory
```powershell
cd "c:\Users\DELL i7\Desktop\voltway_ev_app"
```

### 2. Install Dependencies
```powershell
python -m pip install -r backend/requirements.txt
```

### 3. Run the Flask Server
```powershell
python backend/app.py
```

### 4. Open Application in Your Web Browser
Open your browser and navigate to:
```text
http://127.0.0.1:5000
```

> **Note**: The Flask app automatically serves both the REST API and the frontend static files (`frontend/index.html`, `frontend/style.css`, `frontend/script.js`).

---

## ?? Verification & Testing

You can verify the backend endpoints at any time by running:
```powershell
# Health check:
curl http://127.0.0.1:5000/api/health

# Statistics summary:
curl http://127.0.0.1:5000/api/stats

# Search for stations in Patparganj:
curl "http://127.0.0.1:5000/api/stations?search=Patparganj"
```
