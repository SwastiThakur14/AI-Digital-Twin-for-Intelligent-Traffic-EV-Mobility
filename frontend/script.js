/**
 * VOLTWAY EV TWIN - Delhi EV Charging Station Finder
 * Frontend Application Controller
 * Handles REST API synchronization, Leaflet geospatial mapping,
 * filtering, pagination, drawer details, and UI views.
 */

// Global State
const state = {
  apiBase: 'http://127.0.0.1:5000',
  stations: [],           // Current filtered stations list
  allMapStations: [],     // All stations for geospatial map rendering
  totalStations: 0,
  currentPage: 1,
  limit: 20,
  totalPages: 1,
  currentSort: 'station_name_asc',
  selectedStation: null,
  activeFilters: {
    search: '',
    vendor: 'All',
    charging_type: 'All',
    charger_type: 'All',
    staff: 'All'
  },
  stats: null,
  isApiOnline: false,
  map: null,
  miniMap: null,
  miniMapMarkerLayer: null,
  markerClusterGroup: null,
  markersMap: new Map(), // station_id -> leaflet marker
  mapSource: null,
  activeViewMode: 'split'
};

// ============================================================
// 1. INITIALIZATION & LIFECYCLE
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  initViewModes();
  initMaps();
  initSearchAndFilters();
  initDrawerAndModals();
  checkApiHealthAndBootstrap();
});

/**
 * Check backend health and bootstrap app data
 */
async function checkApiHealthAndBootstrap() {
  updateApiStatusUI('connecting', 'Connecting API...');

  try {
    const res = await fetch(`${state.apiBase}/api/health`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.status === 'healthy') {
      state.isApiOnline = true;
      updateApiStatusUI('online', `Live API: ${data.dataset.record_count} Stations`);
      showToast('Connected to VoltWay Flask API', 'success');

      // Bootstrap data from backend
      await Promise.all([
        fetchDashboardStats(),
        fetchFilterOptions(),
        fetchAllMapStations(),
        fetchMapSource(),
        fetchStations(1)
      ]);
    } else {
      updateApiStatusUI('offline', 'Backend Degraded');
      showToast('Backend loaded with issues: ' + (data.dataset.issues[0] || 'Unknown issue'), 'warning');
    }
  } catch (err) {
    console.warn('Backend API connection failed:', err);
    state.isApiOnline = false;
    updateApiStatusUI('offline', 'API Offline (Check Terminal)');
    showToast('Flask API offline. Run: python backend/app.py', 'danger');
    renderApiOfflineState();
  }
}

function updateApiStatusUI(status, label) {
  const dot = document.getElementById('statusDot');
  const text = document.getElementById('statusText');
  if (!dot || !text) return;

  dot.className = 'status-dot ' + (status === 'online' ? 'online' : 'offline');
  text.textContent = label;
}

// ============================================================
// 2. DATA FETCHING (REST API CLIENT)
// ============================================================

/**
 * Fetch stations for table/cards with active filters & pagination
 */
async function fetchStations(page = 1) {
  state.currentPage = page;
  renderCardsLoading(true);

  const queryParams = new URLSearchParams({
    page: state.currentPage,
    limit: state.limit,
    search: state.activeFilters.search,
    vendor: state.activeFilters.vendor,
    charging_type: state.activeFilters.charging_type,
    charger_type: state.activeFilters.charger_type,
    staff: state.activeFilters.staff
  });

  // Apply sorting
  if (state.currentSort === 'station_name_asc') {
    queryParams.set('sort_by', 'station_name');
    queryParams.set('sort_order', 'asc');
  } else if (state.currentSort === 'station_name_desc') {
    queryParams.set('sort_by', 'station_name');
    queryParams.set('sort_order', 'desc');
  } else if (state.currentSort === 'cost_asc') {
    queryParams.set('sort_by', 'cost_per_unit');
    queryParams.set('sort_order', 'asc');
  } else if (state.currentSort === 'cost_desc') {
    queryParams.set('sort_by', 'cost_per_unit');
    queryParams.set('sort_order', 'desc');
  } else if (state.currentSort === 'chargers_desc') {
    queryParams.set('sort_by', 'no_of_chargers');
    queryParams.set('sort_order', 'desc');
  }

  try {
    const res = await fetch(`${state.apiBase}/api/stations?${queryParams.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    state.stations = data.stations || [];
    state.totalStations = data.total || 0;
    // Keep the map in sync with the same active filters as the station list.
    renderMapMarkers(getFilteredMapStations());
    updateTopOperatorButtons();
    state.totalPages = data.total_pages || 1;

    renderStationCards(state.stations);
    renderPagination();
    updateFilterStatsBadge();
    syncMapWithFilteredStations();
  } catch (err) {
    console.error('Error fetching stations:', err);
    renderCardsError('Failed to load stations. Please verify backend is running.');
  } finally {
    renderCardsLoading(false);
  }
}

/**
 * Fetch all stations for the map layer (limit=0)
 */
async function fetchAllMapStations() {
  try {
    const res = await fetch(`${state.apiBase}/api/stations?limit=0`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.allMapStations = data.stations || [];
    renderMapMarkers(getFilteredMapStations());
  } catch (err) {
    console.error('Error fetching map points:', err);
  }
}

/**
 * Fetch overall statistics for dashboard & analytics views
 */
async function fetchDashboardStats() {
  try {
    const res = await fetch(`${state.apiBase}/api/stats`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const stats = await res.json();
    state.stats = stats;

    renderStatsUI(stats);
  } catch (err) {
    console.error('Error fetching stats:', err);
  }
}

/**
 * Fetch dropdown options for filters
 */
async function fetchFilterOptions() {
  try {
    const res = await fetch(`${state.apiBase}/api/filters`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const filters = await res.json();

    populateFilterDropdowns(filters);
  } catch (err) {
    console.error('Error fetching filter options:', err);
  }
}

async function fetchMapSource() {
  try {
    const res = await fetch(`${state.apiBase}/api/map/source`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.mapSource = await res.json();
  } catch (err) {
    console.warn('Map source metadata unavailable:', err);
  }
}

// ============================================================
// 3. UI RENDERING & DOM UPDATES
// ============================================================

/**
 * Render dashboard KPIs & charts
 */
function renderStatsUI(stats) {
  if (!stats) return;

  // Header & KPI counters
  const totalSt = stats.total_stations || 891;
  const totalPts = stats.total_charging_points || 6841;
  const avgTariff = stats.avg_tariff ? `₹${stats.avg_tariff.toFixed(2)}` : '₹15.00';
  const totalVendors = stats.total_vendors || 15;
  const swapCount = (stats.charging_types && stats.charging_types['Battery swapping']) || 318;
  const chargingCount = (stats.charging_types && stats.charging_types['Charging']) || 573;

  animateCounter('kpiTotalStations', totalSt);
  animateCounter('heroStatStations', totalSt);
  animateCounter('navStationCount', totalSt);
  animateCounter('kpiTotalPoints', totalPts);
  animateCounter('heroStatPoints', totalPts);
  animateCounter('heroStatTariff', stats.avg_tariff || 15, '₹', 2);
  animateCounter('kpiSwapStations', swapCount);
  animateCounter('kpiTotalVendors', totalVendors);

  // Vendor Progress Bars on Dashboard
  const vendorListEl = document.getElementById('dashboardVendorList');
  if (vendorListEl && stats.top_vendors) {
    vendorListEl.innerHTML = '';
    const maxCount = stats.top_vendors[0]?.count || 1;

    stats.top_vendors.slice(0, 6).forEach(v => {
      const pct = Math.round((v.count / maxCount) * 100);
      const row = document.createElement('div');
      row.className = 'vendor-prog-row';
      row.innerHTML = `
        <div class="vendor-prog-header">
          <span class="vendor-prog-name">${escapeHtml(v.name)}</span>
          <span class="vendor-prog-count">${v.count} stations</span>
        </div>
        <div class="vendor-prog-track">
          <div class="vendor-prog-fill" style="width: ${pct}%"></div>
        </div>
      `;
      vendorListEl.appendChild(row);
    });
  }

  // Analytics View: Charging vs Swapping Ratio
  const totalModality = chargingCount + swapCount;
  const chargingPct = totalModality > 0 ? ((chargingCount / totalModality) * 100).toFixed(1) : 64.3;
  const swapPct = totalModality > 0 ? ((swapCount / totalModality) * 100).toFixed(1) : 35.7;

  const barCharging = document.getElementById('ratioBarCharging');
  const barSwap = document.getElementById('ratioBarSwap');
  if (barCharging && barSwap) {
    barCharging.style.width = `${chargingPct}%`;
    barCharging.textContent = `${chargingPct}% Plug-in`;
    barCharging.dataset.tooltip = `${chargingCount} plug-in stations - ${chargingPct}%`;
    barCharging.setAttribute('aria-label', barCharging.dataset.tooltip);
    barCharging.setAttribute('tabindex', '0');
    barSwap.style.width = `${swapPct}%`;
    barSwap.textContent = `${swapPct}% Swapping`;
    barSwap.dataset.tooltip = `${swapCount} battery-swap stations - ${swapPct}%`;
    barSwap.setAttribute('aria-label', barSwap.dataset.tooltip);
    barSwap.setAttribute('tabindex', '0');
  }
  setText('analyticsChargingCount', `${chargingCount} Stations`);
  setText('analyticsSwapCount', `${swapCount} Stations`);

  // Analytics View: Connector Types
  const plugList = document.getElementById('plugDistributionList');
  if (plugList && stats.top_charger_types) {
    plugList.innerHTML = '';
    stats.top_charger_types.forEach(p => {
      const item = document.createElement('div');
      item.className = 'plug-item';
      item.dataset.tooltip = `${p.count} registered hubs use ${p.type}`;
      item.setAttribute('aria-label', item.dataset.tooltip);
      item.setAttribute('tabindex', '0');
      item.innerHTML = `
        <span class="plug-name"><i class="fa-solid fa-plug"></i> ${escapeHtml(p.type)}</span>
        <span class="plug-count">${p.count} hubs</span>
      `;
      plugList.appendChild(item);
    });
  }

  // Analytics View: Operators Table
  const tableBody = document.getElementById('analyticsOperatorsTable');
  if (tableBody && stats.top_vendors) {
    tableBody.innerHTML = '';
    stats.top_vendors.forEach(v => {
      const share = ((v.count / totalSt) * 100).toFixed(1);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${escapeHtml(v.name)}</strong></td>
        <td><span class="badge badge-teal">${v.count}</span></td>
        <td>${share}%</td>
        <td>${v.name.includes('Smart') ? 'Battery Swapping' : 'Fast AC/DC'}</td>
        <td>₹15.00 / kWh</td>
      `;
      tableBody.appendChild(tr);
    });
  }
}

/**
 * Populate filter select elements
 */
function populateFilterDropdowns(filters) {
  const vendorSelect = document.getElementById('filterVendor');
  const chargerTypeSelect = document.getElementById('filterChargerType');

  if (vendorSelect && filters.vendors) {
    vendorSelect.innerHTML = `<option value="All">All Operators (${filters.vendors.length})</option>`;
    filters.vendors.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      vendorSelect.appendChild(opt);
    });
  }

  if (chargerTypeSelect && filters.charger_types) {
    chargerTypeSelect.innerHTML = `<option value="All">All Connector Types</option>`;
    filters.charger_types.forEach(ct => {
      const opt = document.createElement('option');
      opt.value = ct;
      opt.textContent = ct;
      chargerTypeSelect.appendChild(opt);
    });
  }
}

/**
 * Render Station Cards Grid
 */
function renderStationCards(stations) {
  const container = document.getElementById('stationsCardsContainer');
  if (!container) return;

  if (!stations || stations.length === 0) {
    container.innerHTML = `
      <div class="empty-state-card">
        <i class="fa-solid fa-magnifying-glass-location" style="font-size: 2.2rem; color: var(--navy-300);"></i>
        <h3>No Matching Stations Found</h3>
        <p>Try adjusting your search terms or clearing some filters.</p>
        <button class="btn btn-secondary btn-sm" onclick="resetAllFilters()">
          <i class="fa-solid fa-arrow-rotate-left"></i> Reset Filters
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = '';

  stations.forEach(st => {
    const isSwap = st.charging_type?.toLowerCase() === 'battery swapping';
    const vendorClass = getVendorCssClass(st.vendor);
    const costDisplay = st.cost_per_unit > 0 ? `₹${st.cost_per_unit}/unit` : 'Standard Rate';

    const card = document.createElement('div');
    card.className = 'station-card';
    card.id = `card-${st.station_id}`;

    card.innerHTML = `
      <div class="st-card-top">
        <span class="st-vendor-tag ${vendorClass}">
          <i class="fa-solid ${isSwap ? 'fa-rotate' : 'fa-bolt'}"></i> ${escapeHtml(st.vendor)}
        </span>
        <span class="st-modality-badge ${isSwap ? 'swap' : 'charging'}">
          ${isSwap ? 'Battery Swap' : 'Plug-in EV'}
        </span>
      </div>

      <h4 class="st-card-title">${escapeHtml(st.station_name)}</h4>
      <p class="st-card-address" title="${escapeHtml(st.address)}">
        <i class="fa-solid fa-location-dot" style="color: var(--teal-500); margin-right: 4px;"></i>
        ${escapeHtml(st.address)}
      </p>

      <div class="st-card-pills-row">
        <span class="st-pill"><i class="fa-solid fa-plug"></i> ${escapeHtml(st.charger_type)}</span>
        <span class="st-pill"><i class="fa-solid fa-gauge"></i> ${escapeHtml(st.capacity)}</span>
        <span class="st-pill highlight-tariff"><i class="fa-solid fa-indian-rupee-sign"></i> ${costDisplay}</span>
        <span class="st-pill"><i class="fa-regular fa-clock"></i> ${escapeHtml(st.timing)}</span>
      </div>

      <div class="st-card-bottom">
        <div class="st-points-counter">
          <i class="fa-solid fa-circle-check"></i>
          <span>${st.no_of_chargers || 1} ${isSwap ? 'Dockets' : 'Points'}</span>
        </div>
        <div class="st-card-actions">
          <button class="btn-card-action" onclick="event.stopPropagation(); focusStationOnMap('${st.station_id}')" title="Center on Map">
            <i class="fa-solid fa-crosshairs"></i> Map
          </button>
          <button class="btn-card-action" onclick="event.stopPropagation(); openStationDrawer('${st.station_id}')" title="View Full Details">
            <i class="fa-solid fa-circle-info"></i> Details
          </button>
        </div>
      </div>
    `;

    // Click card opens drawer
    card.addEventListener('click', () => {
      openStationDrawer(st.station_id);
    });

    card.addEventListener('mouseenter', () => {
      const marker = state.markersMap.get(st.station_id);
      if (marker) {
        card.classList.add('active-marker-card');
        marker.openPopup();
        state.map?.panTo(marker.getLatLng(), { animate: true });
      }
    });

    card.addEventListener('mouseleave', () => {
      card.classList.remove('active-marker-card');
    });

    container.appendChild(card);
  });
}

/**
 * Render pagination controls
 */
function renderPagination() {
  const footer = document.getElementById('paginationFooter');
  const info = document.getElementById('paginationInfo');
  const prevBtn = document.getElementById('prevPageBtn');
  const nextBtn = document.getElementById('nextPageBtn');
  const numbersWrap = document.getElementById('pageNumbersWrap');

  if (!footer || !info) return;

  if (state.totalStations === 0) {
    footer.style.display = 'none';
    return;
  }
  footer.style.display = 'flex';

  info.textContent = `Page ${state.currentPage} of ${state.totalPages} (${state.totalStations} stations)`;
  prevBtn.disabled = state.currentPage <= 1;
  nextBtn.disabled = state.currentPage >= state.totalPages;

  prevBtn.onclick = () => {
    if (state.currentPage > 1) fetchStations(state.currentPage - 1);
  };
  nextBtn.onclick = () => {
    if (state.currentPage < state.totalPages) fetchStations(state.currentPage + 1);
  };

  // Render quick page buttons
  numbersWrap.innerHTML = '';
  const maxButtons = 5;
  let startPage = Math.max(1, state.currentPage - 2);
  let endPage = Math.min(state.totalPages, startPage + maxButtons - 1);
  if (endPage - startPage < maxButtons - 1) {
    startPage = Math.max(1, endPage - maxButtons + 1);
  }

  for (let p = startPage; p <= endPage; p++) {
    const btn = document.createElement('button');
    btn.className = 'page-num-btn ' + (p === state.currentPage ? 'active' : '');
    btn.textContent = p;
    btn.onclick = () => fetchStations(p);
    numbersWrap.appendChild(btn);
  }
}

/**
 * Filter stats text and active filter chips
 */
function updateFilterStatsBadge() {
  const statsText = document.getElementById('filterStatsText');
  const chipsContainer = document.getElementById('activeChipsContainer');

  if (statsText) {
    statsText.innerHTML = `Showing <strong>${state.totalStations}</strong> charging hubs in Delhi NCT`;
  }

  if (chipsContainer) {
    chipsContainer.innerHTML = '';

    // Search chip
    if (state.activeFilters.search) {
      chipsContainer.appendChild(createFilterChip(`Search: "${state.activeFilters.search}"`, () => {
        state.activeFilters.search = '';
        const sInput = document.getElementById('explorerSearchInput');
        const tInput = document.getElementById('topSearchInput');
        if (sInput) sInput.value = '';
        if (tInput) tInput.value = '';
        fetchStations(1);
      }));
    }

    // Vendor chip
    if (state.activeFilters.vendor !== 'All') {
      chipsContainer.appendChild(createFilterChip(`Operator: ${state.activeFilters.vendor}`, () => {
        state.activeFilters.vendor = 'All';
        const vSelect = document.getElementById('filterVendor');
        if (vSelect) vSelect.value = 'All';
        fetchStations(1);
      }));
    }

    // Charging Type chip
    if (state.activeFilters.charging_type !== 'All') {
      chipsContainer.appendChild(createFilterChip(`Type: ${state.activeFilters.charging_type}`, () => {
        state.activeFilters.charging_type = 'All';
        const cSelect = document.getElementById('filterChargingType');
        if (cSelect) cSelect.value = 'All';
        fetchStations(1);
      }));
    }

    // Charger Type chip
    if (state.activeFilters.charger_type !== 'All') {
      chipsContainer.appendChild(createFilterChip(`Plug: ${state.activeFilters.charger_type}`, () => {
        state.activeFilters.charger_type = 'All';
        const ctSelect = document.getElementById('filterChargerType');
        if (ctSelect) ctSelect.value = 'All';
        fetchStations(1);
      }));
    }

    // Staffing chip
    if (state.activeFilters.staff !== 'All') {
      chipsContainer.appendChild(createFilterChip(`Staff: ${state.activeFilters.staff}`, () => {
        state.activeFilters.staff = 'All';
        const stSelect = document.getElementById('filterStaff');
        if (stSelect) stSelect.value = 'All';
        fetchStations(1);
      }));
    }
  }
}

function createFilterChip(label, onRemove) {
  const chip = document.createElement('span');
  chip.className = 'filter-chip';
  chip.innerHTML = `
    ${escapeHtml(label)}
    <button class="filter-chip-remove" title="Remove filter"><i class="fa-solid fa-xmark"></i></button>
  `;
  chip.querySelector('button').addEventListener('click', onRemove);
  return chip;
}

function renderCardsLoading(isLoading) {
  const container = document.getElementById('stationsCardsContainer');
  if (!container) return;
  if (isLoading) {
    container.innerHTML = `
      <div class="loading-state-card">
        <div class="spinner"></div>
        <p>Loading Delhi EV Charging Stations...</p>
      </div>
    `;
  }
}

function renderCardsError(message) {
  const container = document.getElementById('stationsCardsContainer');
  if (!container) return;
  container.innerHTML = `
    <div class="empty-state-card">
      <i class="fa-solid fa-triangle-exclamation" style="font-size: 2.2rem; color: #EF4444;"></i>
      <h3>Unable to Connect to Backend</h3>
      <p>${escapeHtml(message)}</p>
      <button class="btn btn-teal btn-sm" onclick="checkApiHealthAndBootstrap()">
        <i class="fa-solid fa-arrows-rotate"></i> Retry Connection
      </button>
    </div>
  `;
}

function renderApiOfflineState() {
  renderCardsError('Flask server is not responding at ' + state.apiBase + '. Run `python backend/app.py` in your terminal.');
}

// ============================================================
// 4. LEAFLET GEOSPATIAL MAP INTEGRATION
// ============================================================

function initMaps() {
  const delhiCoords = [28.6139, 77.2090]; // Delhi Center

  // Main Explorer Leaflet Map
  const mapElement = document.getElementById('delhiLeafletMap');
  if (mapElement && typeof L !== 'undefined') {
    state.map = L.map('delhiLeafletMap', {
      center: delhiCoords,
      zoom: 11,
      zoomControl: true,
      maxZoom: 18,
      minZoom: 9
    });

    // OpenStreetMap standard tiles are used for reliable road/locality context.
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      subdomains: 'abc',
      maxZoom: 19
    }).addTo(state.map);

    // Initialize MarkerClusterGroup
    if (typeof L.markerClusterGroup === 'function') {
      state.markerClusterGroup = L.markerClusterGroup({
        chunkedLoading: true,
        maxClusterRadius: 40,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true
      });
      state.map.addLayer(state.markerClusterGroup);
    }

    // Map Floating Controls
    document.getElementById('mapCenterDelhiBtn')?.addEventListener('click', () => {
      state.map.setView(delhiCoords, 11);
    });

    document.getElementById('mapFitMarkersBtn')?.addEventListener('click', () => {
      if (state.markerClusterGroup && state.markerClusterGroup.getLayers().length > 0) {
        state.map.fitBounds(state.markerClusterGroup.getBounds(), { padding: [30, 30] });
      }
    });
  }

  // Dashboard Mini Map
  const miniMapElement = document.getElementById('miniMap');
  if (miniMapElement && typeof L !== 'undefined') {
    state.miniMap = L.map('miniMap', {
      center: delhiCoords,
      zoom: 10,
      zoomControl: false,
      attributionControl: false
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc',
      maxZoom: 18
    }).addTo(state.miniMap);
    state.miniMapMarkerLayer = L.layerGroup().addTo(state.miniMap);
  }
}

/**
 * Render station markers on Leaflet map
 */
function getFilteredMapStations() {
  const f = state.activeFilters;
  const includes = (value, query) => String(value ?? '').toLowerCase().includes(String(query).toLowerCase());
  return state.allMapStations.filter(st => {
    if (f.vendor !== 'All' && !includes(st.vendor, f.vendor)) return false;
    if (f.charging_type !== 'All' && !includes(st.charging_type, f.charging_type)) return false;
    if (f.charger_type !== 'All' && !includes(st.charger_type, f.charger_type)) return false;
    if (f.staff !== 'All' && !includes(st.staff_status, f.staff)) return false;
    if (f.search) {
      const haystack = [st.station_name, st.address, st.vendor, st.postal_code, st.charger_type, st.city].join(' ').toLowerCase();
      if (!haystack.includes(f.search.toLowerCase())) return false;
    }
    return true;
  });
}

function updateTopOperatorButtons() {
  document.querySelectorAll('.op-chip[data-vendor]').forEach(button => {
    const active = state.activeFilters.vendor.toLowerCase() === button.dataset.vendor.toLowerCase();
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function renderMapMarkers(stations) {
  if (!state.map || !state.markerClusterGroup) return;

  state.markerClusterGroup.clearLayers();
  state.markersMap.clear();

  const validMarkers = [];

  stations.forEach(st => {
    const lat = parseFloat(st.latitude);
    const lng = parseFloat(st.longitude);

    if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return;

    const isSwap = st.charging_type?.toLowerCase() === 'battery swapping';

    // Custom HTML Marker Icon
    const customIcon = L.divIcon({
      className: 'custom-ev-marker-wrapper',
      html: `
        <div class="custom-ev-marker ${isSwap ? 'marker-swap' : ''}" title="${escapeHtml(st.station_name)}">
          <i class="fa-solid ${isSwap ? 'fa-rotate' : 'fa-bolt'}"></i>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
      popupAnchor: [0, -18]
    });

    const marker = L.marker([lat, lng], { icon: customIcon });

    // Popup content
    const popupHtml = `
      <div class="popup-station-title">${escapeHtml(st.station_name)}</div>
      <div class="popup-station-addr">${escapeHtml(st.address)}</div>
      <div class="popup-pill-row">
        <span class="popup-pill">${escapeHtml(st.vendor)}</span>
        <span class="popup-pill">${escapeHtml(st.capacity || '3.3 kW')}</span>
        <span class="popup-pill">₹${st.cost_per_unit || 15}/unit</span>
      </div>
      <a class="popup-btn" onclick="openStationDrawer('${st.station_id}')">
        <i class="fa-solid fa-circle-info"></i> View Full Details
      </a>
    `;

    marker.bindPopup(popupHtml);
    state.markersMap.set(st.station_id, marker);
    validMarkers.push(marker);
  });

  state.markerClusterGroup.addLayers(validMarkers);

  // Also add sample preview markers to mini map on dashboard
  if (state.miniMapMarkerLayer) {
    state.miniMapMarkerLayer.clearLayers();
  }
  if (state.miniMap && state.miniMapMarkerLayer && validMarkers.length > 0) {
    const miniSample = validMarkers.slice(0, 80);
    miniSample.forEach(m => {
      L.circleMarker(m.getLatLng(), {
        radius: 4,
        fillColor: '#C5A46D',
        color: '#202124',
        weight: 1,
        fillOpacity: 0.8
      }).addTo(state.miniMapMarkerLayer);
    });
  }
}

function syncMapWithFilteredStations() {
  if (!state.map) return;

  const filteredStations = getFilteredMapStations();
  const markerEntries = filteredStations
    .map(station => [station, state.markersMap.get(station.station_id)])
    .filter(([, marker]) => Boolean(marker));

  if (markerEntries.length === 0) {
    if (state.activeFilters.search) {
      showToast(`No map locations found for "${state.activeFilters.search}"`, 'warning');
    }
    return;
  }

  setTimeout(() => {
    state.map.invalidateSize();
    if (markerEntries.length === 1) {
      const [station, marker] = markerEntries[0];
      state.map.setView(marker.getLatLng(), 15, { animate: true });
      marker.openPopup();
      document.querySelectorAll('.station-card').forEach(card => card.classList.remove('active-marker-card'));
      document.getElementById(`card-${station.station_id}`)?.classList.add('active-marker-card');
    } else if (state.activeFilters.search || state.activeFilters.vendor !== 'All' ||
               state.activeFilters.charging_type !== 'All' || state.activeFilters.charger_type !== 'All' ||
               state.activeFilters.staff !== 'All') {
      const bounds = L.latLngBounds(markerEntries.map(([, marker]) => marker.getLatLng()));
      state.map.fitBounds(bounds, { padding: [35, 35], maxZoom: 15, animate: true });
    }
  }, 220);
}

/**
 * Focus and zoom map to a specific station
 */
function focusStationOnMap(stationId) {
  // Ensure we are in Explorer view
  switchView('explorer');

  const marker = state.markersMap.get(stationId);
  if (marker && state.map) {
    state.map.setView(marker.getLatLng(), 15, { animate: true });
    setTimeout(() => {
      marker.openPopup();
    }, 300);
  } else {
    showToast('Station coordinates not available on map', 'warning');
  }
}

// ============================================================
// 5. STATION DETAILS DRAWER & MODALS
// ============================================================

function initDrawerAndModals() {
  const drawer = document.getElementById('stationDrawer');
  const overlay = document.getElementById('stationDrawerOverlay');
  const closeBtn = document.getElementById('closeDrawerBtn');

  const closeDrawer = () => {
    drawer?.classList.remove('open');
    overlay?.classList.remove('active');
  };

  closeBtn?.addEventListener('click', closeDrawer);
  overlay?.addEventListener('click', closeDrawer);

  // Copy coordinates button
  document.getElementById('copyCoordsBtn')?.addEventListener('click', () => {
    const coordsText = document.getElementById('drawerCoordinates')?.textContent;
    if (coordsText) {
      navigator.clipboard.writeText(coordsText.trim()).then(() => {
        showToast('GPS Coordinates copied to clipboard', 'success');
      }).catch(() => {
        showToast('Coordinates: ' + coordsText, 'info');
      });
    }
  });

  // Diagnostics Info Modal
  const infoModal = document.getElementById('infoModalBackdrop');
  const openInfoBtn = document.getElementById('openInfoModalBtn');
  const closeInfoBtn = document.getElementById('closeInfoModalBtn');
  const okBtn = document.getElementById('modalOkBtn');

  const openModal = () => infoModal?.classList.add('open');
  const closeModal = () => infoModal?.classList.remove('open');

  openInfoBtn?.addEventListener('click', openModal);
  closeInfoBtn?.addEventListener('click', closeModal);
  okBtn?.addEventListener('click', closeModal);
  infoModal?.addEventListener('click', (e) => {
    if (e.target === infoModal) closeModal();
  });

  // Hero section action buttons
  document.getElementById('heroExploreMapBtn')?.addEventListener('click', () => {
    switchView('explorer');
    setLayoutMode('map');
  });

  document.getElementById('heroCheckDataBtn')?.addEventListener('click', () => {
    switchView('diagnostics');
  });

  document.getElementById('expandToFullMapBtn')?.addEventListener('click', () => {
    switchView('explorer');
    setLayoutMode('map');
  });

  // Diagnostics Refresh Button
  document.getElementById('refreshDiagnosticsBtn')?.addEventListener('click', fetchDiagnosticsReport);
}

/**
 * Open Slide-over Station Details Drawer
 */
async function openStationDrawer(stationId) {
  const drawer = document.getElementById('stationDrawer');
  const overlay = document.getElementById('stationDrawerOverlay');

  // Find in memory or fetch from API
  let station = state.stations.find(s => s.station_id === stationId);
  if (!station) {
    station = state.allMapStations.find(s => s.station_id === stationId);
  }

  if (!station && state.isApiOnline) {
    try {
      const res = await fetch(`${state.apiBase}/api/stations/${encodeURIComponent(stationId)}`);
      if (res.ok) {
        const data = await res.json();
        station = data.station;
      }
    } catch (e) {
      console.warn('Could not fetch station details:', e);
    }
  }

  if (!station) {
    showToast('Station record not found', 'danger');
    return;
  }

  state.selectedStation = station;

  // Populate drawer fields
  setText('drawerStationId', station.station_id);
  setText('drawerStationType', station.charging_type || 'Charging');
  setText('drawerStationName', station.station_name);
  setText('drawerVendorName', station.vendor);
  setText('drawerAddress', station.address);
  setText('drawerCity', station.city || 'Delhi');
  setText('drawerPostalCode', station.postal_code || 'N/A');

  const lat = station.latitude || '';
  const lng = station.longitude || '';
  setText('drawerCoordinates', lat && lng ? `${lat}, ${lng}` : 'Coordinates Not Registered');

  setText('drawerChargerType', station.charger_type || 'Standard Connector');
  setText('drawerCapacity', station.capacity || '3.3 kW');
  setText('drawerTotalChargers', `${station.no_of_chargers || 1} Points`);
  setText('drawerSwapDockets', station.battery_swap_dockets && station.battery_swap_dockets !== 'nil' ? station.battery_swap_dockets : 'N/A');

  setText('drawerTiming', station.timing || '24/7 Open');
  setText('drawerCost', station.cost_per_unit > 0 ? `₹${station.cost_per_unit} / kWh` : 'Standard Regulated Rate');
  setText('drawerPaymentModes', station.payment_modes || 'UPI / Card / Wallet');
  setText('drawerStaff', station.staff_status || 'Self-Service');
  setText('drawerContact', station.contact_number || 'Not Listed');

  // Google Maps Directions Link
  const dirBtn = document.getElementById('drawerDirectionsBtn');
  if (dirBtn) {
    if (lat && lng) {
      dirBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
      dirBtn.style.display = 'inline-flex';
    } else {
      dirBtn.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(station.address + ' Delhi')}`;
    }
  }

  // Locate on Map Button in Drawer
  const locateBtn = document.getElementById('drawerShowOnMapBtn');
  if (locateBtn) {
    locateBtn.onclick = () => {
      drawer?.classList.remove('open');
      overlay?.classList.remove('active');
      focusStationOnMap(station.station_id);
    };
  }

  // Open Drawer UI
  drawer?.classList.add('open');
  overlay?.classList.add('active');
}

/**
 * Fetch and populate Data Diagnostics Report
 */
async function fetchDiagnosticsReport() {
  try {
    const res = await fetch(`${state.apiBase}/api/diagnostics`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const diag = await res.json();

    setText('diagCsvPath', diag.csv_path || 'data/delhi_ev_stations.csv');
    setText('diagRecordsCount', `${diag.records_parsed || 891} Stations`);
    setText('diagFileStatus', diag.loaded_successfully ? 'Verified Valid Tabular CSV' : 'Loading Issue');

    showToast('Diagnostics refreshed successfully', 'success');
  } catch (err) {
    console.error('Error fetching diagnostics:', err);
    showToast('Diagnostics endpoint unreachable', 'warning');
  }
}

// ============================================================
// 6. SEARCH & FILTER CONTROLS
// ============================================================

function initSearchAndFilters() {
  const topInput = document.getElementById('topSearchInput');
  const explorerInput = document.getElementById('explorerSearchInput');
  const clearBtn = document.getElementById('searchClearBtn');

  const vendorSelect = document.getElementById('filterVendor');
  const chargingTypeSelect = document.getElementById('filterChargingType');
  const chargerTypeSelect = document.getElementById('filterChargerType');
  const staffSelect = document.getElementById('filterStaff');
  const resetBtn = document.getElementById('resetFiltersBtn');
  const sortSelect = document.getElementById('sortSelector');

  // Top Operators quick filters use the exact vendor values from the dataset.
  document.querySelectorAll('.op-chip[data-vendor]').forEach(button => {
    button.addEventListener('click', () => {
      const selectedVendor = button.dataset.vendor;
      state.activeFilters.vendor = state.activeFilters.vendor.toLowerCase() === selectedVendor.toLowerCase()
        ? 'All' : selectedVendor;
      if (vendorSelect) vendorSelect.value = state.activeFilters.vendor;
      updateTopOperatorButtons();
      switchView('explorer');
      fetchStations(1);
    });
  });

  // Debounced Search Sync
  let debounceTimer = null;
  const handleSearch = (val) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      state.activeFilters.search = val.trim();
      if (topInput && topInput.value !== val) topInput.value = val;
      if (explorerInput && explorerInput.value !== val) explorerInput.value = val;
      if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';

      // Switch to explorer view on active search
      if (val.trim()) {
        switchView('explorer');
      }
      fetchStations(1);
    }, 280);
  };

  topInput?.addEventListener('input', (e) => handleSearch(e.target.value));
  explorerInput?.addEventListener('input', (e) => handleSearch(e.target.value));

  clearBtn?.addEventListener('click', () => {
    if (topInput) topInput.value = '';
    if (explorerInput) explorerInput.value = '';
    handleSearch('');
  });

  // Dropdown Filter Change Handlers
  vendorSelect?.addEventListener('change', (e) => {
    state.activeFilters.vendor = e.target.value;
    updateTopOperatorButtons();
    fetchStations(1);
  });

  chargingTypeSelect?.addEventListener('change', (e) => {
    state.activeFilters.charging_type = e.target.value;
    fetchStations(1);
  });

  chargerTypeSelect?.addEventListener('change', (e) => {
    state.activeFilters.charger_type = e.target.value;
    fetchStations(1);
  });

  staffSelect?.addEventListener('change', (e) => {
    state.activeFilters.staff = e.target.value;
    fetchStations(1);
  });

  // Sort Selection
  sortSelect?.addEventListener('change', (e) => {
    state.currentSort = e.target.value;
    fetchStations(1);
  });

  // Reset Filters
  resetBtn?.addEventListener('click', resetAllFilters);
}

function resetAllFilters() {
  state.activeFilters = {
    search: '',
    vendor: 'All',
    charging_type: 'All',
    charger_type: 'All',
    staff: 'All'
  };

  const topInput = document.getElementById('topSearchInput');
  const explorerInput = document.getElementById('explorerSearchInput');
  const clearBtn = document.getElementById('searchClearBtn');
  const vSelect = document.getElementById('filterVendor');
  const cSelect = document.getElementById('filterChargingType');
  const ctSelect = document.getElementById('filterChargerType');
  const stSelect = document.getElementById('filterStaff');

  if (topInput) topInput.value = '';
  if (explorerInput) explorerInput.value = '';
  if (clearBtn) clearBtn.style.display = 'none';
  if (vSelect) vSelect.value = 'All';
  if (cSelect) cSelect.value = 'All';
  if (ctSelect) ctSelect.value = 'All';
  if (stSelect) stSelect.value = 'All';
  updateTopOperatorButtons();
  renderMapMarkers(getFilteredMapStations());

  showToast('Filters reset to default', 'info');
  fetchStations(1);
}

// ============================================================
// 7. NAVIGATION & VIEW SWITCHING
// ============================================================

function initNavigation() {
  const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
  const breadcrumb = document.getElementById('breadcrumbCurrent');
  const sidebar = document.getElementById('appSidebar');
  const collapseBtn = document.getElementById('sidebarCollapseBtn');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');

  // Nav item click
  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const targetView = item.getAttribute('data-view');
      switchView(targetView);

      // Mobile close menu
      sidebar?.classList.remove('mobile-open');
    });
  });

  // Sidebar collapse toggle
  collapseBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('collapsed');
  });

  // Mobile menu toggle
  mobileMenuBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('mobile-open');
  });
}

function switchView(viewName) {
  const panels = document.querySelectorAll('.view-panel');
  const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
  const breadcrumb = document.getElementById('breadcrumbCurrent');

  panels.forEach(p => p.classList.remove('active'));
  navItems.forEach(n => n.classList.remove('active'));

  const activePanel = document.getElementById(`view-${viewName}`);
  const activeNav = document.querySelector(`.sidebar-nav [data-view="${viewName}"]`);

  if (activePanel) activePanel.classList.add('active');
  if (activeNav) activeNav.classList.add('active');

  const titles = {
    dashboard: 'Dashboard Overview',
    explorer: 'Delhi EV Explorer',
    analytics: 'Network Analytics',
    diagnostics: 'Data Diagnostics & Provenance'
  };

  if (breadcrumb) {
    breadcrumb.textContent = titles[viewName] || 'Overview';
  }

  // Trigger leaflet map invalidateSize when explorer is opened
  if (viewName === 'explorer' && state.map) {
    setTimeout(() => {
      state.map.invalidateSize();
    }, 200);
  }
}

function initViewModes() {
  const buttons = document.querySelectorAll('.vm-btn');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.getAttribute('data-mode');
      setLayoutMode(mode);
    });
  });
}

function setLayoutMode(mode) {
  state.activeViewMode = mode;
  const layout = document.getElementById('explorerLayout');
  if (!layout) return;

  layout.className = `explorer-layout ${mode}-mode`;

  if (state.map) {
    setTimeout(() => {
      state.map.invalidateSize();
    }, 220);
  }
}

// ============================================================
// 8. UTILITIES & HELPERS
// ============================================================

function setText(elementId, text) {
  const el = document.getElementById(elementId);
  if (el) el.textContent = text;
}

function animateCounter(elementId, value, prefix = '', fractionDigits = 0) {
  const element = document.getElementById(elementId);
  const numericValue = Number(value);
  if (!element || !Number.isFinite(numericValue)) return;

  const formatter = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  });
  const formattedValue = amount => `${prefix}${formatter.format(amount)}`;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.textContent = formattedValue(numericValue);
    return;
  }

  const startTime = performance.now();
  const duration = 720;
  const updateCounter = currentTime => {
    const progress = Math.min((currentTime - startTime) / duration, 1);
    const easedProgress = 1 - Math.pow(1 - progress, 3);
    const currentValue = numericValue * easedProgress;
    element.textContent = formattedValue(fractionDigits ? currentValue : Math.round(currentValue));

    if (progress < 1) requestAnimationFrame(updateCounter);
  };

  requestAnimationFrame(updateCounter);
}

function escapeHtml(unsafe) {
  if (unsafe === null || unsafe === undefined) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getVendorCssClass(vendor) {
  if (!vendor) return '';
  const v = vendor.toLowerCase();
  if (v.includes('massive')) return 'massive';
  if (v.includes('battery smart')) return 'battery-smart';
  if (v.includes('revos')) return 'revos';
  if (v.includes('eesl')) return 'eesl';
  if (v.includes('bses')) return 'bses';
  return '';
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';

  let icon = 'fa-info-circle';
  if (type === 'success') icon = 'fa-circle-check';
  if (type === 'warning') icon = 'fa-triangle-exclamation';
  if (type === 'danger') icon = 'fa-circle-xmark';

  toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 250);
  }, 3500);
}

// Expose global helpers for inline click handlers
window.openStationDrawer = openStationDrawer;
window.focusStationOnMap = focusStationOnMap;
window.resetAllFilters = resetAllFilters;
