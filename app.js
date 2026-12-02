/**
 * AeroTrack Pro - Client Application Controller (Version 2)
 * Orchestrates Leaflet Radar Map, Flight telemetry drawer, predictive search, and live FR24 integrations.
 */

document.addEventListener('DOMContentLoaded', () => {
    // Clean up any update query parameters to keep the URL pristine
    if (window.location.search && (window.location.search.includes('?u=') || window.location.search.includes('&u='))) {
        try {
            const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
            window.history.replaceState({ path: cleanUrl }, '', cleanUrl);
        } catch (e) {
            // ignore
        }
    }

    // PWA Cache Update Detector
    const APP_VERSION = '8.6';

    function compareVersions(a, b) {
        const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
        const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
        const len = Math.max(pa.length, pb.length);
        for (let i = 0; i < len; i++) {
            const diff = (pa[i] || 0) - (pb[i] || 0);
            if (diff !== 0) return diff;
        }
        return 0;
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatAircraftModelName(manufacturer, modelName) {
        const cleanModel = (modelName || '').trim();
        const cleanMfg = (manufacturer || '').trim();
        if (!cleanModel) return cleanMfg || 'Commercial Aircraft';
        if (!cleanMfg || cleanMfg === 'Aviation Manufacturer') return cleanModel;
        const mfgFirstWord = cleanMfg.split(/[\s/]+/)[0].toLowerCase();
        if (cleanModel.toLowerCase().includes(cleanMfg.toLowerCase()) ||
            (mfgFirstWord.length >= 3 && cleanModel.toLowerCase().startsWith(mfgFirstWord))) {
            return cleanModel;
        }
        return `${cleanMfg} ${cleanModel}`;
    }

    function deterministicUnitRand(seedStr) {
        let hash = 2166136261;
        for (let i = 0; i < seedStr.length; i++) {
            hash ^= seedStr.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return ((hash >>> 0) % 10000) / 10000;
    }
    
    function checkForUpdates() {
        if (document.hidden) return;
        fetch('index.html?t=' + Date.now())
            .then(response => {
                if (!response.ok) return '';
                return response.text();
            })
            .then(html => {
                if (!html) return;
                const match = html.match(/src="app\.js\?v=([0-9.]+)"/);
                if (match && match[1] && compareVersions(match[1], APP_VERSION) > 0) {
                    console.log(`New version detected: ${match[1]}. Reloading...`);
                    const toast = document.createElement('div');
                    toast.style.position = 'fixed';
                    toast.style.bottom = '24px';
                    toast.style.left = '50%';
                    toast.style.transform = 'translateX(-50%)';
                    toast.style.background = 'linear-gradient(135deg, #0891b2, #7c3aed)';
                    toast.style.color = '#ffffff';
                    toast.style.padding = '12px 24px';
                    toast.style.borderRadius = '30px';
                    toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.5)';
                    toast.style.zIndex = '9999';
                    toast.style.fontFamily = 'system-ui, -apple-system, sans-serif';
                    toast.style.fontWeight = '600';
                    toast.style.display = 'flex';
                    toast.style.alignItems = 'center';
                    toast.style.gap = '10px';
                    toast.style.fontSize = '0.9rem';
                    toast.innerHTML = '<span style="display:inline-block; width:8px; height:8px; background:#10b981; border-radius:50%; box-shadow:0 0 8px #10b981;"></span><span>Updating Flight Tracker...</span>';
                    document.body.appendChild(toast);
                    
                    setTimeout(() => {
                        window.location.replace(window.location.pathname + '?u=' + Date.now());
                    }, 1500);
                }
            })
            .catch(err => console.warn('Update check failed:', err));
    }
    
    setTimeout(checkForUpdates, 2000);
    setInterval(checkForUpdates, 30000);

    // Client-side enriched aircraft details cache (prevents UI swapping/flicker across radar ticks)
    const clientAircraftCache = new Map();
    const pendingEnrichmentRequests = new Set();

    // Safe Storage helper to avoid security exceptions (e.g. Incognito/corporate policy)
    const safeStorage = {
        getItem(key, fallback = null) {
            try {
                return localStorage.getItem(key) || fallback;
            } catch (e) {
                return fallback;
            }
        },
        setItem(key, value) {
            try {
                localStorage.setItem(key, value);
            } catch (e) {
                // ignore
            }
        }
    };

    // Client-side fetch timeout helper (using AbortController)
    function fetchWithTimeout(url, options = {}, timeout = 5000) {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeout);
        return fetch(url, { ...options, signal: controller.signal })
            .then(res => {
                clearTimeout(id);
                return res;
            })
            .catch(err => {
                clearTimeout(id);
                throw err;
            });
    }

    // 1. Theme Configuration
    const savedTheme = safeStorage.getItem('theme', 'dark');
    const isLightInitial = savedTheme === 'light';
    function syncThemeColorMeta(isLight) {
        const color = isLight ? '#f1f5f9' : '#030508';
        document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
            meta.setAttribute('content', color);
        });
    }
    if (isLightInitial) {
        document.body.classList.add('light-mode');
        const themeBtn = document.getElementById('btn-theme-toggle');
        if (themeBtn) themeBtn.textContent = '☀️';
        syncThemeColorMeta(true);
    }

    // 2. Map Initialization
    const map = L.map('map', {
        center: [-27.0, 133.0],
        zoom: 4,
        zoomControl: false,
        attributionControl: false
    });

    let resizeRafId = null;
    function scheduleMapResize() {
        if (resizeRafId !== null) return;
        resizeRafId = requestAnimationFrame(() => {
            resizeRafId = null;
            map.invalidateSize();
        });
    }

    // Setup a ResizeObserver on the map element to dynamically adapt Leaflet canvas on layout shifts
    const mapElement = document.getElementById('map');
    if (mapElement && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(scheduleMapResize);
        observer.observe(mapElement);
    }

    // Force Leaflet to adapt to mobile system bar transitions at startup
    setTimeout(() => map.invalidateSize(), 150);
    setTimeout(() => map.invalidateSize(), 500);
    setTimeout(() => map.invalidateSize(), 1500);

    // Top right zoom controls
    L.control.zoom({ position: 'topright' }).addTo(map);

    // Bottom right scale indicator
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(map);

    const roadmapTile = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=en', {
        maxZoom: 20,
        minZoom: 3,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        className: 'roadmap-tile-layer',
        attribution: '&copy; Google Maps'
    });

    const darkTile = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 20,
        minZoom: 3,
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
    });

    const satelliteTile = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        minZoom: 3,
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
    });

    const basemaps = {
        roadmap: roadmapTile,
        dark: darkTile,
        satellite: satelliteTile
    };

    let activeMapTheme = safeStorage.getItem('pref_mapTheme', 'roadmap');
    if (!basemaps[activeMapTheme]) {
        activeMapTheme = 'roadmap';
    }

    let activeTileLayer = basemaps[activeMapTheme];
    activeTileLayer.addTo(map);

    function changeMapTheme(theme) {
        if (theme === activeMapTheme) return;
        
        map.removeLayer(activeTileLayer);
        activeTileLayer = basemaps[theme];
        activeTileLayer.addTo(map);
        
        activeMapTheme = theme;
        safeStorage.setItem('pref_mapTheme', theme);
        
        // Sync active class on buttons
        const btnRoad = document.getElementById('btn-theme-roadmap');
        const btnDark = document.getElementById('btn-theme-dark');
        const btnSat = document.getElementById('btn-theme-satellite');
        
        if (btnRoad && btnDark && btnSat) {
            btnRoad.classList.remove('active');
            btnDark.classList.remove('active');
            btnSat.classList.remove('active');
            
            if (theme === 'roadmap') btnRoad.classList.add('active');
            else if (theme === 'dark') btnDark.classList.add('active');
            else if (theme === 'satellite') btnSat.classList.add('active');
        }
    }

    // 2. Global State Variables
    let selectedFlightId = null;
    let selectedAirportCode = null;
    let prevSelectedAirportCode = null;
    let selectedAirportFidsTab = 'departures';

    // Load persisted preferences safely
    let searchFilter = safeStorage.getItem('pref_searchFilter', '');
    let airlineFilter = safeStorage.getItem('pref_airlineFilter', 'all');
    let statusFilter = safeStorage.getItem('pref_statusFilter', 'all');
    let stateFilter = safeStorage.getItem('pref_stateFilter', 'all');
    let typeFilter = safeStorage.getItem('pref_typeFilter', 'all');
    let hideInternational = safeStorage.getItem('pref_hideInternational', 'false') === 'true';
    let mobileOptimized = safeStorage.getItem('pref_mobileOptimized', 'false') === 'true';
    let weatherRadarActive = safeStorage.getItem('pref_weatherRadarActive', 'false') === 'true';
    let altitudeColorMode = safeStorage.getItem('pref_altitudeColorMode', 'false') === 'true';
    let useNauticalUnits = safeStorage.getItem('pref_useNauticalUnits', 'false') === 'true';
    let watchlistOnly = safeStorage.getItem('pref_watchlistOnly', 'false') === 'true';
    let alertsEnabled = safeStorage.getItem('pref_alertsEnabled', 'false') === 'true';
    let specialtyFilter = safeStorage.getItem('pref_specialtyFilter', 'all');
    let sortMode = safeStorage.getItem('pref_sortMode', 'status');
    if (!['status', 'distance', 'altitude', 'speed', 'eta'].includes(sortMode) || sortMode === 'distance') {
        sortMode = 'status'; // Reset distance sort until live GPS location is acquired
    }
    const savedRadius = parseInt(safeStorage.getItem('pref_nearMeRadiusKm', '150'), 10);
    let nearMeRadiusKm = [0, 50, 150, 300].includes(savedRadius) ? savedRadius : 150;
    let nearMeActive = false;
    let isLocatingUser = false;
    let userLocation = null; // { lat, lon }
    let userLocationMarker = null;
    let userRangeCircle = null;
    let isFollowingAircraft = false;
    let weatherRadarLayer = null;
    let weatherRadarRequestId = 0;
    let fetchFailCount = 0;

    // Overhead / Near Me GPS Spotter & Compass Helpers (v8.6)
    const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    function getCompassDirection(bearing) {
        if (!Number.isFinite(bearing)) return '';
        const idx = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
        return COMPASS_8[idx];
    }

    function getUserDistanceInfo(flight) {
        if (!userLocation || !flight || !Number.isFinite(flight.currentLat) || !Number.isFinite(flight.currentLon)) {
            return null;
        }
        const distKm = simulator.getGreatCircleDistance(userLocation.lat, userLocation.lon, flight.currentLat, flight.currentLon);
        const bearing = simulator.getBearing(userLocation.lat, userLocation.lon, flight.currentLat, flight.currentLon);
        const dir = getCompassDirection(bearing);
        const displayVal = useNauticalUnits
            ? `${Math.round(distKm * 0.539957)} NM`
            : `${Math.round(distKm)} km`;
        return {
            distKm: distKm,
            dir: dir,
            label: `${displayVal} ${dir}`
        };
    }

    function renderUserLocationOverlay(fitView = false) {
        if (userLocationMarker) {
            map.removeLayer(userLocationMarker);
            userLocationMarker = null;
        }
        if (userRangeCircle) {
            map.removeLayer(userRangeCircle);
            userRangeCircle = null;
        }

        if (!nearMeActive || !userLocation) return;

        const beaconIcon = L.divIcon({
            className: 'user-location-marker',
            html: `
                <div class="user-gps-beacon">
                    <div class="user-gps-pulse"></div>
                    <div class="user-gps-core"></div>
                </div>
            `,
            iconSize: [18, 18],
            iconAnchor: [9, 9]
        });

        userLocationMarker = L.marker([userLocation.lat, userLocation.lon], {
            icon: beaconIcon,
            zIndexOffset: 1900
        }).addTo(map);
        userLocationMarker.bindTooltip('Your Location', {
            direction: 'top',
            offset: [0, -10],
            className: 'plane-tooltip'
        });

        if (nearMeRadiusKm > 0) {
            userRangeCircle = L.circle([userLocation.lat, userLocation.lon], {
                radius: nearMeRadiusKm * 1000,
                color: '#06b6d4',
                weight: 1.5,
                dashArray: '6, 6',
                fillColor: '#06b6d4',
                fillOpacity: 0.06,
                interactive: false
            }).addTo(map);
        }

        if (fitView) {
            if (userRangeCircle) {
                map.fitBounds(userRangeCircle.getBounds(), { padding: [36, 36], maxZoom: 11 });
            } else {
                map.setView([userLocation.lat, userLocation.lon], 8, { animate: true });
            }
        }
    }

    function updateNearMeUI(visibleCount = null) {
        const btnNearMe = document.getElementById('btn-near-me');
        if (btnNearMe) {
            btnNearMe.classList.toggle('active', nearMeActive);
            btnNearMe.textContent = isLocatingUser ? '📍 Locating...' : '📍 Near Me';
        }

        const bar = document.getElementById('near-me-bar');
        const summaryEl = document.getElementById('near-me-summary');
        const pillsWrap = document.getElementById('near-me-radius-pills');

        if (bar) {
            bar.style.display = (nearMeActive && userLocation) ? 'flex' : 'none';
        }
        if (summaryEl && nearMeActive && userLocation) {
            const countPrefix = visibleCount !== null ? `${visibleCount} aircraft ` : '';
            if (nearMeRadiusKm > 0) {
                const radLabel = useNauticalUnits ? `${Math.round(nearMeRadiusKm * 0.539957)} NM` : `${nearMeRadiusKm} km`;
                summaryEl.textContent = `${countPrefix}within ${radLabel}`;
            } else {
                summaryEl.textContent = `${countPrefix}sorted by distance`;
            }
        }
        if (pillsWrap) {
            pillsWrap.querySelectorAll('.radius-pill').forEach(btn => {
                const val = parseInt(btn.dataset.radius, 10);
                btn.classList.toggle('active', val === nearMeRadiusKm);
                if (val > 0) {
                    btn.textContent = useNauticalUnits ? `${Math.round(val * 0.539957)} NM` : `${val} km`;
                } else {
                    btn.textContent = 'All';
                }
            });
        }

        const sortSelect = document.getElementById('select-sort');
        if (sortSelect && sortSelect.value !== sortMode) {
            sortSelect.value = sortMode;
        }
    }

    function clearNearMeMode() {
        nearMeActive = false;
        isLocatingUser = false;
        userLocation = null;
        if (sortMode === 'distance') {
            sortMode = 'status';
        }
        renderUserLocationOverlay(false);
        savePreferences();
        updateNearMeUI();
        updateDashboard(getActiveRouteList());
    }

    function activateNearMeMode(switchSortToDistance = true) {
        if (isLocatingUser) return;
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
            showWatchlistToast('📍 Location Unavailable', 'Your browser does not support GPS geolocation.', 'rose');
            return;
        }

        isLocatingUser = true;
        updateNearMeUI();

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                isLocatingUser = false;
                userLocation = {
                    lat: pos.coords.latitude,
                    lon: pos.coords.longitude
                };
                nearMeActive = true;
                if (switchSortToDistance) {
                    sortMode = 'distance';
                }
                sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
                renderUserLocationOverlay(true);
                savePreferences();
                updateDashboard(getActiveRouteList());

                const radText = nearMeRadiusKm > 0
                    ? (useNauticalUnits ? `${Math.round(nearMeRadiusKm * 0.539957)} NM` : `${nearMeRadiusKm} km`)
                    : 'all ranges';
                showWatchlistToast('📍 Overhead Spotter Active', `Tracking aircraft within ${radText} of your location.`, 'cyan');
            },
            (err) => {
                isLocatingUser = false;
                if (sortMode === 'distance' && !userLocation) {
                    sortMode = 'status';
                }
                updateNearMeUI();
                let reason = 'Unable to determine your location.';
                if (err && err.code === 1) reason = 'Location permission was denied. Allow location access in browser settings to use Near Me.';
                else if (err && err.code === 3) reason = 'Location request timed out. Please try again.';
                showWatchlistToast('📍 Location Error', reason, 'rose');
            },
            {
                enableHighAccuracy: false,
                timeout: 10000,
                maximumAge: 60000
            }
        );
    }

    // Live Squawk Emergency Detection & Specialty Aircraft Classification (v8.4)
    const EMERGENCY_SQUAWKS = {
        '7700': 'General Emergency',
        '7600': 'Radio Failure',
        '7500': 'Unlawful Interference'
    };

    const HEAVY_TYPE_CODES = new Set([
        'A388', 'A380', 'B744', 'B748', 'B742', 'B743', 'B788', 'B789', 'B78X',
        'A359', 'A35K', 'A350', 'B77W', 'B772', 'B77L', 'B773', 'B77F',
        'A332', 'A333', 'A339', 'A33F', 'A343', 'A346', 'B763', 'B764', 'B762',
        'MD11', 'A124', 'C17', 'IL76', 'K35R', 'A330'
    ]);

    const FIFO_REGIONAL_AIRLINES = new Set([
        'UTY', 'QLK', 'NWK', 'RXA', 'FJS', 'LNK', 'SKP', 'SHQ', 'PEL', 'VBH', 'NJS', 'JTE', 'ANO', 'QJE', 'EFA'
    ]);

    const FIFO_REGIONAL_TYPES = new Set([
        'F100', 'F70', 'DH8D', 'DH8C', 'DH8A', 'DH8B', 'SF34', 'E190', 'E195', 'E170', 'E75L',
        'AT76', 'AT72', 'AT45', 'AT43', 'B190', 'SW4', 'JS32', 'E120', 'BCS3', 'A220'
    ]);

    const notifiedEmergencies = new Set();
    let activeEmergencyFlightId = null;

    function getEmergencyInfo(flight) {
        if (!flight || !flight.squawk) return null;
        const sqk = String(flight.squawk).trim();
        if (EMERGENCY_SQUAWKS[sqk]) {
            return { code: sqk, label: EMERGENCY_SQUAWKS[sqk] };
        }
        return null;
    }

    function isRFDSFlight(flight) {
        if (!flight) return false;
        const fn = (flight.flightNo || '').toUpperCase();
        const cs = (flight.callsign || '').toUpperCase();
        const reg = (flight.registration || '').toUpperCase();
        const airline = (flight.airline || '').toUpperCase();
        const type = (flight.aircraftType || '').toUpperCase();

        if (cs.startsWith('FD') || cs.startsWith('RFD') || cs.startsWith('FLYDOC') ||
            cs.startsWith('AM') || cs.startsWith('MED') || cs.startsWith('NSM') || cs.startsWith('QGA') ||
            fn.startsWith('FD') || fn.startsWith('RFD') || fn.startsWith('FLYDOC')) {
            return true;
        }
        if (airline.includes('FLYING DOCTOR') || airline.includes('RFDS') || airline.includes('AEROMEDICAL') || airline.includes('RESCUE')) {
            return true;
        }
        if (/^VH-FD[A-Z]$/.test(reg) || reg === 'VH-VFD' || reg === 'VH-VFN' || /^VH-MW[A-Z]$/.test(reg)) {
            return true;
        }
        if ((type === 'PC12' || type === 'PC24' || type === 'BE20' || type === 'B350') &&
            (cs.includes('DOC') || cs.includes('MED') || cs.includes('RESC'))) {
            return true;
        }
        return false;
    }

    function isHeavyFlight(flight) {
        if (!flight) return false;
        const type = (flight.aircraftType || '').toUpperCase().trim();
        if (HEAVY_TYPE_CODES.has(type)) return true;
        return /(A380|A350|A330|A340|787|777|747|767)/.test(type);
    }

    function isFifoRegionalFlight(flight) {
        if (!flight) return false;
        const ac = (flight.airlineCode || '').toUpperCase();
        if (FIFO_REGIONAL_AIRLINES.has(ac)) return true;
        const type = (flight.aircraftType || '').toUpperCase().trim();
        if (FIFO_REGIONAL_TYPES.has(type)) return true;
        const fn = (flight.flightNo || '').toUpperCase();
        if (/^(QQ|ZL|FC|HK|QN|SH|FP)\d/.test(fn)) return true;
        return false;
    }

    function matchesSpecialtyFilter(flight, filter) {
        if (!filter || filter === 'all') return true;
        if (filter === 'rfds') return isRFDSFlight(flight);
        if (filter === 'heavy') return isHeavyFlight(flight);
        if (filter === 'fifo') return isFifoRegionalFlight(flight);
        if (filter === 'emergency') return Boolean(getEmergencyInfo(flight));
        return true;
    }

    function updateSpecialtyChipsUI(flights) {
        const container = document.getElementById('specialty-chips-row');
        if (!container) return;

        let emergencyCount = 0;
        if (flights && flights.length > 0) {
            for (let i = 0; i < flights.length; i++) {
                if (getEmergencyInfo(flights[i])) emergencyCount++;
            }
        }

        container.querySelectorAll('.specialty-chip').forEach(btn => {
            const key = btn.dataset.specialty;
            btn.classList.toggle('active', specialtyFilter === key);
        });

        const emergChip = document.getElementById('chip-emergency');
        if (emergChip) {
            emergChip.classList.toggle('has-emergency', emergencyCount > 0);
            emergChip.textContent = emergencyCount > 0 ? `🚨 Emerg (${emergencyCount})` : '🚨 Emerg';
        }
    }

    function updateEmergencyBanner(flights) {
        const banner = document.getElementById('emergency-squawk-banner');
        const titleEl = document.getElementById('emergency-banner-title');
        const descEl = document.getElementById('emergency-banner-desc');
        if (!banner) return;

        const activeEmergencies = [];
        for (let i = 0; i < flights.length; i++) {
            const info = getEmergencyInfo(flights[i]);
            if (info) {
                activeEmergencies.push({ flight: flights[i], info });
            }
        }

        if (activeEmergencies.length === 0) {
            activeEmergencyFlightId = null;
            banner.style.display = 'none';
            return;
        }

        const primary = activeEmergencies[0];
        activeEmergencyFlightId = primary.flight.id;

        const orig = (primary.flight.origin && primary.flight.origin.code) ? primary.flight.origin.code : 'UNK';
        const dest = (primary.flight.dest && primary.flight.dest.code) ? primary.flight.dest.code : 'UNK';
        const extra = activeEmergencies.length > 1 ? ` (+${activeEmergencies.length - 1} more)` : '';

        if (titleEl) {
            titleEl.textContent = `SQUAWK ${primary.info.code} — ${primary.info.label.toUpperCase()}${extra}`;
        }
        if (descEl) {
            descEl.textContent = `${primary.flight.flightNo} (${orig} ➔ ${dest}) • ${primary.flight.airline}`;
        }
        banner.style.display = 'flex';

        // Fire one-time toast / browser alert for newly detected emergency squawks
        activeEmergencies.forEach(({ flight, info }) => {
            const alertKey = `${flight.id}_${info.code}`;
            if (!notifiedEmergencies.has(alertKey)) {
                notifiedEmergencies.add(alertKey);
                if (notifiedEmergencies.size > 100) {
                    const oldest = notifiedEmergencies.values().next().value;
                    notifiedEmergencies.delete(oldest);
                }
                const oCode = (flight.origin && flight.origin.code) ? flight.origin.code : 'UNK';
                const dCode = (flight.dest && flight.dest.code) ? flight.dest.code : 'UNK';
                const toastTitle = `🚨 SQUAWK ${info.code} • ${flight.flightNo}`;
                const toastMsg = `${info.label} (${oCode} ➔ ${dCode}). Click to locate.`;
                showWatchlistToast(toastTitle, toastMsg, 'rose', flight.id);
                sendBrowserNotification(toastTitle, toastMsg);
            }
        });
    }

    // My Flights Watchlist (persisted by uppercase flight number)
    const pinnedFlights = new Set();
    try {
        const rawPinned = safeStorage.getItem('pref_pinnedFlights', '[]');
        const parsedPinned = JSON.parse(rawPinned);
        if (Array.isArray(parsedPinned)) {
            parsedPinned.slice(0, 50).forEach(code => {
                if (typeof code === 'string' && code.trim()) {
                    pinnedFlights.add(code.trim().toUpperCase());
                }
            });
        }
    } catch (e) {
        // ignore corrupted storage
    }
    const pinnedFlightStates = new Map();

    function normalizeFlightKey(flightNo) {
        return (flightNo || '').trim().toUpperCase();
    }

    function isFlightPinned(flight) {
        if (!flight || pinnedFlights.size === 0) return false;
        return pinnedFlights.has(normalizeFlightKey(flight.flightNo));
    }

    function savePinnedFlights() {
        safeStorage.setItem('pref_pinnedFlights', JSON.stringify(Array.from(pinnedFlights)));
    }

    function showWatchlistToast(title, message, tone = 'amber', flightId = null) {
        const container = document.getElementById('watchlist-toast-container');
        if (!container) return;

        // Keep stack compact (max 3 toasts)
        while (container.children.length >= 3) {
            container.removeChild(container.firstChild);
        }

        const toast = document.createElement('div');
        toast.className = `watchlist-toast toast-${tone}`;
        toast.innerHTML = `
            <div class="watchlist-toast-body">
                <span class="watchlist-toast-title">${escapeHtml(title)}</span>
                <span class="watchlist-toast-msg">${escapeHtml(message)}</span>
            </div>
            <button type="button" class="watchlist-toast-close" title="Dismiss">&times;</button>
        `;

        const dismiss = () => {
            if (!toast.parentNode) return;
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-8px)';
            setTimeout(() => {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
            }, 220);
        };

        const closeBtn = toast.querySelector('.watchlist-toast-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                dismiss();
            });
        }

        if (flightId) {
            toast.addEventListener('click', () => {
                selectFlight(flightId);
                dismiss();
            });
        }

        container.appendChild(toast);
        setTimeout(dismiss, 7000);
    }

    function sendBrowserNotification(title, body) {
        if (!alertsEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        try {
            new Notification(title, {
                body: body,
                icon: 'icon-192.png'
            });
        } catch (e) {
            // ignore notification errors in restricted contexts
        }
    }

    function updateWatchlistUI() {
        const count = pinnedFlights.size;
        const toggleBtn = document.getElementById('btn-toggle-watchlist');
        if (toggleBtn) {
            toggleBtn.classList.toggle('active', watchlistOnly);
            toggleBtn.innerHTML = count > 0
                ? `<span>⭐ My Flights (${count})</span>`
                : `<span>⭐ My Flights</span>`;
        }

        const bar = document.getElementById('watchlist-bar');
        const barCount = document.getElementById('watchlist-bar-count');
        if (bar && barCount) {
            if (count > 0) {
                bar.style.display = 'flex';
                barCount.textContent = `Watching ${count} flight${count === 1 ? '' : 's'}`;
            } else {
                bar.style.display = 'none';
            }
        }

        const alertBtn = document.getElementById('btn-toggle-alerts');
        if (alertBtn) {
            const pushActive = alertsEnabled && (typeof Notification === 'undefined' || Notification.permission === 'granted');
            alertBtn.classList.toggle('active', pushActive);
            alertBtn.textContent = pushActive ? '🔔 Push On' : '🔔 Push Off';
        }
    }

    function togglePinFlight(flightNo, flightObj = null) {
        const key = normalizeFlightKey(flightNo);
        if (!key) return;

        if (pinnedFlights.has(key)) {
            pinnedFlights.delete(key);
            pinnedFlightStates.delete(key);
            if (pinnedFlights.size === 0 && watchlistOnly) {
                watchlistOnly = false;
            }
            showWatchlistToast(`☆ Unpinned ${key}`, 'Removed from My Flights watchlist.', 'amber');
        } else {
            if (pinnedFlights.size >= 50) {
                const oldest = pinnedFlights.values().next().value;
                pinnedFlights.delete(oldest);
                pinnedFlightStates.delete(oldest);
            }
            pinnedFlights.add(key);
            if (flightObj) {
                pinnedFlightStates.set(key, {
                    status: flightObj.status,
                    delayMinutes: flightObj.delayMinutes || 0
                });
            }
            showWatchlistToast(`★ Pinned ${key}`, 'Added to My Flights — milestone alerts active.', 'amber', flightObj ? flightObj.id : null);
        }

        savePinnedFlights();
        savePreferences();
        updateWatchlistUI();
        updateDashboard(getActiveRouteList());
    }

    function evaluateWatchlistAlerts(flights) {
        if (pinnedFlights.size === 0 || !flights || flights.length === 0) return;

        for (let i = 0; i < flights.length; i++) {
            const f = flights[i];
            const key = normalizeFlightKey(f.flightNo);
            if (!pinnedFlights.has(key)) continue;

            const curStatus = f.status;
            const curDelay = f.delayMinutes || 0;
            const prev = pinnedFlightStates.get(key);

            if (!prev) {
                // Establish baseline without firing false alerts on first load
                pinnedFlightStates.set(key, { status: curStatus, delayMinutes: curDelay });
                continue;
            }

            const origCode = (f.origin && f.origin.code) ? f.origin.code : 'UNK';
            const destCode = (f.dest && f.dest.code) ? f.dest.code : 'UNK';

            // Detect meaningful flight milestone transitions
            if (prev.status !== curStatus) {
                const wasGround = prev.status === 'Scheduled' || prev.status === 'Boarding' || prev.status === 'Delayed';
                const nowAirborne = curStatus === 'Climbing' || curStatus === 'En Route';

                if (wasGround && nowAirborne) {
                    const title = `🛫 ${f.flightNo} Airborne`;
                    const msg = `Departed ${origCode} bound for ${destCode}.`;
                    showWatchlistToast(title, msg, 'cyan', f.id);
                    sendBrowserNotification(title, msg);
                } else if (curStatus === 'Boarding' && prev.status === 'Scheduled') {
                    const title = `🚪 ${f.flightNo} Boarding`;
                    const msg = `Now boarding at ${origCode} for ${destCode}.`;
                    showWatchlistToast(title, msg, 'amber', f.id);
                    sendBrowserNotification(title, msg);
                } else if (curStatus === 'Descending' && prev.status !== 'Landed') {
                    const title = `🛬 ${f.flightNo} Descending`;
                    const msg = `On approach into ${destCode}.`;
                    showWatchlistToast(title, msg, 'cyan', f.id);
                    sendBrowserNotification(title, msg);
                } else if (curStatus === 'Landed') {
                    const title = `🏁 ${f.flightNo} Landed`;
                    const msg = `Arrived safely at ${destCode}.`;
                    showWatchlistToast(title, msg, 'emerald', f.id);
                    sendBrowserNotification(title, msg);
                } else if (curStatus === 'Delayed' && curDelay > 0) {
                    const title = `⏱ ${f.flightNo} Delayed`;
                    const msg = `Delay reported (+${curDelay}m) on ${origCode} ➔ ${destCode}.`;
                    showWatchlistToast(title, msg, 'rose', f.id);
                    sendBrowserNotification(title, msg);
                }
            } else if (curDelay >= prev.delayMinutes + 5) {
                const title = `⏱ ${f.flightNo} Delay Updated`;
                const msg = `Delay increased to +${curDelay}m (${origCode} ➔ ${destCode}).`;
                showWatchlistToast(title, msg, 'rose', f.id);
                sendBrowserNotification(title, msg);
            }

            pinnedFlightStates.set(key, { status: curStatus, delayMinutes: curDelay });
        }
    }

    const SIDEBAR_PAGE_SIZE = 80;
    let sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;

    let liveFlights = [];
    let userFlights = [];
    let isFetchingLive = false;
    let lastLiveFetch = 0;

    const planeMarkers = {};
    const airportMarkers = {};
    let routeSolidLine = null;
    let routeDashedLine = null;
    let routeOriginMarker = null;
    let routeDestMarker = null;
    let routeRenderedFlightId = null;
    let routeRenderedTrailColor = null;
    let routeRenderedDashedColor = null;
    let airportConnectionLines = [];

    // Precompute O(1) IATA -> ICAO airline lookup map
    const IATA_TO_AIRLINE_KEY = new Map();
    if (window.AIRLINES) {
        Object.keys(window.AIRLINES).forEach(icao => {
            const code = window.AIRLINES[icao] && window.AIRLINES[icao].code;
            if (code && !IATA_TO_AIRLINE_KEY.has(code)) {
                IATA_TO_AIRLINE_KEY.set(code, icao);
            }
        });
    }

    // Initialize Flight Simulator Math Utility (skip unused random flight allocation)
    const simulator = new window.FlightSimulator({ autoInit: false });

    // 3. Populate Filter Dropdowns Dynamically
    const selectAirline = document.getElementById('select-airline');

    const sortedAirlines = Object.entries(window.AIRLINES)
        .map(([key, value]) => ({ key, ...value }))
        .sort((a, b) => a.name.localeCompare(b.name));

    let selectAirlineHtml = '<option value="all">All Airlines</option>';
    sortedAirlines.forEach(al => {
        selectAirlineHtml += `<option value="${al.key}">${al.name}</option>`;
    });
    selectAirline.innerHTML = selectAirlineHtml;

    // 4. Major Airports Classification and Rendering
    const MAJOR_AU_AIRPORTS = new Set([
        'SYD', 'MEL', 'BNE', 'PER', 'ADL', 'CBR', 'DRW', 'HBA' // Capital Cities
    ]);

    const MEDIUM_REGIONAL_AIRPORTS = new Set([
        'OOL', 'CNS', 'TSV', 'MKY', 'ROK', 'NTL', 'LST', 'ASP', 'BME', 'PHE', 'KTA', 'AVV', 'MCY',
        'HBA', 'CBR', 'DRW', 'ADL', 'PER', 'BNE', 'MEL', 'SYD'
    ]);

    function isMajorAirport(code, airport) {
        if (!airport) return false;
        return MAJOR_AU_AIRPORTS.has(code);
    }

    function updateAirportMarkersVisibility() {
        const zoom = map.getZoom();
        const isMobile = window.innerWidth <= 900;
        const mediumThreshold = isMobile ? 6 : 5;
        const smallThreshold = isMobile ? 9 : 8;

        Object.keys(airportMarkers).forEach(code => {
            const marker = airportMarkers[code];
            const airport = window.AIRPORTS[code];
            const isMajor = isMajorAirport(code, airport);
            const isMedium = MEDIUM_REGIONAL_AIRPORTS.has(code) || (airport && airport.state === 'INTL');

            let shouldBeVisible = false;
            if (code === selectedAirportCode) {
                shouldBeVisible = true;
            } else if (mobileOptimized) {
                shouldBeVisible = false; // Mobile saver hides unselected airport markers
            } else if (isMajor) {
                shouldBeVisible = true; // Always show capitals
            } else if (isMedium) {
                shouldBeVisible = (zoom >= mediumThreshold); // Show medium/international hubs at zoom 5+ (6+ on mobile)
            } else {
                shouldBeVisible = (zoom >= smallThreshold); // Show small regional strips only at zoom 8+ (9+ on mobile)
            }
            
            const isCurrentlyOnMap = map.hasLayer(marker);
            
            if (shouldBeVisible && !isCurrentlyOnMap) {
                marker.addTo(map);
            } else if (!shouldBeVisible && isCurrentlyOnMap) {
                map.removeLayer(marker);
            }
        });
    }

    // Update visibility on map zoom
    map.on('zoomend', updateAirportMarkersVisibility);

    function getAirportTimezone(airport) {
        if (airport && airport.timezone) {
            return airport.timezone;
        }
        const state = (airport && airport.state) || '';
        if (state === 'Western Australia' || state === 'WA') return 'Australia/Perth';
        if (state === 'South Australia' || state === 'SA') return 'Australia/Adelaide';
        if (state === 'Northern-Territory' || state === 'NT') return 'Australia/Darwin';
        if (state === 'Queensland' || state === 'QLD') return 'Australia/Brisbane';
        if (state === 'Tasmania' || state === 'TAS') return 'Australia/Hobart';
        if (state === 'Victoria' || state === 'VIC') return 'Australia/Melbourne';
        return 'Australia/Sydney';
    }

    function buildAirportPopupContent(airport) {
        const list = getActiveRouteList();
        let deps = 0;
        let arrs = 0;
        for (let i = 0; i < list.length; i++) {
            const f = list[i];
            if (f.status === 'Landed') continue;
            if (f.origin && f.origin.code === airport.code) deps++;
            if (f.dest && f.dest.code === airport.code) arrs++;
        }
        
        const tz = getAirportTimezone(airport);
        let timeStr = '--:--';
        try {
            timeStr = new Date().toLocaleTimeString('en-AU', {
                timeZone: tz,
                hour: '2-digit',
                minute: '2-digit',
                timeZoneName: 'short'
            });
        } catch(e) {
            timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }

        const safeCode = escapeHtml(airport.code);
        const safeName = escapeHtml(airport.name);
        const safeCity = escapeHtml(airport.city);
        const safeState = escapeHtml(airport.state);

        return `
            <div class="airport-hub-popup">
                <div class="hub-header">
                    <div class="hub-title">
                        <span>${safeName}</span>
                        <span class="hub-code-badge">${safeCode}</span>
                    </div>
                    <div class="hub-city">${safeCity}, ${safeState}</div>
                </div>
                <div class="hub-stats-row">
                    <div class="hub-stat-item">
                        <span class="hub-stat-val">${deps}</span>
                        <span class="hub-stat-label">Departures</span>
                    </div>
                    <div class="hub-stat-item">
                        <span class="hub-stat-val">${arrs}</span>
                        <span class="hub-stat-label">Arrivals</span>
                    </div>
                    <div class="hub-stat-item">
                        <span class="hub-stat-val">${deps + arrs}</span>
                        <span class="hub-stat-label">Active</span>
                    </div>
                </div>
                <div class="hub-time-row">
                    <span>Local Hub Time:</span>
                    <strong class="hub-time-val">${escapeHtml(timeStr)}</strong>
                </div>
                <button class="hub-filter-btn" onclick="window.selectAirportFromPopup('${safeCode}')">
                    ✈ View Hub Flights (${deps + arrs})
                </button>
            </div>
        `;
    }

    window.selectAirportFromPopup = function(code) {
        map.closePopup();
        selectAirport(code);
    };

    Object.values(window.AIRPORTS).forEach(airport => {
        const customIcon = L.divIcon({
            className: `airport-marker`,
            html: `
                <div class="airport-marker-dot"></div>
                <div class="airport-label">${airport.code}</div>
            `,
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        });

        const marker = L.marker([airport.lat, airport.lon], { icon: customIcon });

        marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            marker.bindPopup(buildAirportPopupContent(airport), {
                maxWidth: 280,
                autoPan: true
            }).openPopup();
        });

        airportMarkers[airport.code] = marker;
    });

    // Run initial zoom visibility filter
    updateAirportMarkersVisibility();

    // 5. Plane Marker Color and Icon Factory
    function getFlightMarkerColor(flight) {
        if (altitudeColorMode) {
            if (flight.currentAlt >= 30000) return '#8b5cf6'; // High Altitude Cruise (Purple)
            if (flight.currentAlt >= 15000) return '#06b6d4'; // Mid Altitude (Electric Cyan)
            if (flight.currentAlt >= 2000) return '#10b981';  // Low Climb / Approach (Emerald)
            return '#f59e0b'; // Ground / Taxi (Amber)
        }
        return flight.airlineColor || '#06b6d4';
    }

    function createPlaneIcon(heading, color, isSelected, isScheduled, status, isPinned = false, emergencySquawk = '') {
        const isEmergency = Boolean(emergencySquawk);
        const size = isEmergency ? 32 : (isSelected ? 32 : (isPinned ? 26 : 22));
        const iconColor = isEmergency ? '#f43f5e' : color;
        const glowSize = (isSelected || isEmergency) ? '12px' : (isPinned ? '8px' : '4px');
        const pulseClass = isSelected ? 'plane-pulse' : '';
        const opacity = (isScheduled && !isEmergency) ? 0.65 : 1.0;
        
        let trendBadge = '';
        if (status === 'Climbing') {
            trendBadge = `<div class="plane-trend climb" title="Climbing">▲</div>`;
        } else if (status === 'Descending') {
            trendBadge = `<div class="plane-trend descend" title="Descending">▼</div>`;
        }

        const emergencyMarkup = isEmergency
            ? `<div class="plane-emergency-ring"></div><div class="plane-emergency-badge">${escapeHtml(emergencySquawk)}</div>`
            : '';

        const pinnedMarkup = (isPinned && !isEmergency)
            ? `<div class="plane-pinned-ring"></div><div class="plane-pinned-star">★</div>`
            : '';

        return L.divIcon({
            className: `plane-icon-div ${pulseClass}`,
            html: `
                <div style="position: relative; width: ${size}px; height: ${size}px; opacity: ${opacity};">
                    ${emergencyMarkup}
                    ${pinnedMarkup}
                    <div style="width: 100%; height: 100%; transform: rotate(${heading}deg); transition: transform 0.25s linear;">
                        <svg viewBox="0 0 24 24" width="100%" height="100%" fill="${iconColor}" style="filter: drop-shadow(0 0 ${glowSize} ${iconColor}); display: block;">
                            <path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
                        </svg>
                    </div>
                    ${trendBadge}
                </div>
            `,
            iconSize: [size, size],
            iconAnchor: [size/2, size/2]
        });
    }

    function getFlightType(f) {
        if (f.flightType) return f.flightType; // Pre-classified by simulator
        
        const airline = window.AIRLINES[f.airlineCode];
        if (airline) {
            return airline.type || 'passenger';
        }
        
        const flightNo = (f.flightNo || '').toUpperCase();
        if (flightNo.startsWith('VH-') || !f.airlineCode || f.airlineCode === 'all' || f.airlineCode === 'GA') {
            return 'private';
        }
        
        return 'passenger';
    }

    // 6. Map Renderer Loop & Filter Helper
    function getFilteredFlights(flights) {
        // Precompute normalized search query once outside the loop
        const hasSearch = Boolean(searchFilter && searchFilter.trim());
        const query = hasSearch ? searchFilter.toLowerCase().trim() : '';
        let cleanQuery = hasSearch ? query.replace(/\s+/g, '') : '';

        if (hasSearch && window.AIRLINES) {
            const icaoMatch = cleanQuery.match(/^([a-z]{3})(\d{1,4}[a-z]?)$/i);
            if (icaoMatch) {
                const icaoPrefix = icaoMatch[1].toUpperCase();
                if (window.AIRLINES[icaoPrefix]) {
                    cleanQuery = (window.AIRLINES[icaoPrefix].code + icaoMatch[2]).toLowerCase();
                }
            }
        }

        const directFlightSearchEnabled = hasSearch && cleanQuery.length >= 3;

        return flights.filter(f => {
            // If there is an active search filter matching flight identifier, registration, or 4-digit squawk, bypass other filters
            if (directFlightSearchEnabled) {
                const flightNo = (f.flightNo || '').toLowerCase().replace(/\s+/g, '');
                const callsign = (f.callsign || '').toLowerCase().replace(/\s+/g, '');
                const reg = (f.registration || '').toLowerCase();
                const sqk = (f.squawk || '').toLowerCase();
                if (flightNo.includes(cleanQuery) || callsign.includes(cleanQuery) || reg.includes(cleanQuery) || (sqk && sqk === cleanQuery)) {
                    return true;
                }
            }

            if (watchlistOnly && !isFlightPinned(f)) return false;

            if (specialtyFilter !== 'all' && !matchesSpecialtyFilter(f, specialtyFilter)) return false;

            if (nearMeActive && userLocation && nearMeRadiusKm > 0) {
                if (!Number.isFinite(f.currentLat) || !Number.isFinite(f.currentLon)) return false;
                const distFromUser = simulator.getGreatCircleDistance(userLocation.lat, userLocation.lon, f.currentLat, f.currentLon);
                if (distFromUser > nearMeRadiusKm) return false;
            }

            if (hideInternational && ((f.origin && f.origin.state === 'INTL') || (f.dest && f.dest.state === 'INTL'))) return false;

            if (typeFilter !== 'all') {
                if (getFlightType(f) !== typeFilter) return false;
            }

            if (airlineFilter !== 'all' && f.airlineCode !== airlineFilter) return false;

            if (statusFilter !== 'all') {
                if (statusFilter === 'delayed' && f.status !== 'Delayed') return false;
                if (statusFilter === 'landed' && f.status !== 'Landed') return false;
                if (statusFilter === 'airborne' && f.status !== 'En Route' && f.status !== 'Climbing' && f.status !== 'Descending') return false;
                if (statusFilter === 'scheduled' && f.status !== 'Scheduled' && f.status !== 'Boarding') return false;
                if (statusFilter === 'booked' && f.status !== 'Scheduled' && f.status !== 'Boarding' && f.status !== 'Delayed') return false;
            }

            if (stateFilter !== 'all') {
                const originState = f.origin ? f.origin.state : null;
                const destState = f.dest ? f.dest.state : null;
                if (originState !== stateFilter && destState !== stateFilter) return false;
            }

            if (selectedAirportCode) {
                if (selectedAirportFidsTab === 'departures' && (!f.origin || f.origin.code !== selectedAirportCode)) return false;
                if (selectedAirportFidsTab === 'arrivals' && (!f.dest || f.dest.code !== selectedAirportCode)) return false;
            }

            if (hasSearch) {
                const flightNo = (f.flightNo || '').toLowerCase().replace(/\s+/g, '');
                const callsign = (f.callsign || '').toLowerCase().replace(/\s+/g, '');
                const airline = (f.airline || '').toLowerCase();
                const airlineCode = (f.airlineCode || '').toLowerCase();
                const registration = (f.registration || '').toLowerCase();
                const aircraftType = (f.aircraftType || '').toLowerCase();

                if (flightNo.includes(cleanQuery) || callsign.includes(cleanQuery) || registration.includes(cleanQuery) ||
                    flightNo.includes(query) || callsign.includes(query) || registration.includes(query)) return true;
                if (airline.includes(query) || airlineCode.includes(query)) return true;
                if (aircraftType.includes(query)) return true;

                if (f.origin) {
                    if ((f.origin.code || '').toLowerCase().includes(query) ||
                        (f.origin.city || '').toLowerCase().includes(query) ||
                        (f.origin.name || '').toLowerCase().includes(query)) return true;
                }
                if (f.dest) {
                    if ((f.dest.code || '').toLowerCase().includes(query) ||
                        (f.dest.city || '').toLowerCase().includes(query) ||
                        (f.dest.name || '').toLowerCase().includes(query)) return true;
                }
                return false;
            }

            return true;
        });
    }

    function panMapToFlight(f, animate = true) {
        if (!f || !Number.isFinite(f.currentLat) || !Number.isFinite(f.currentLon)) return;
        const isMobile = window.innerWidth <= 600;
        if (isMobile) {
            const currentZoom = map.getZoom();
            // Calculate pixel offset so plane is in upper visible area above bottom sheet
            const targetPoint = map.project([f.currentLat, f.currentLon], currentZoom);
            const offsetPoint = L.point(targetPoint.x, targetPoint.y + (window.innerHeight * 0.18));
            const offsetLatLng = map.unproject(offsetPoint, currentZoom);
            map.panTo(offsetLatLng, { animate: animate, duration: 0.6 });
        } else {
            map.panTo([f.currentLat, f.currentLon], { animate: animate, duration: 0.6 });
        }
    }

    // Render map plane markers
    function updateMapLayers(flights, prefiltered = null) {
        const filtered = prefiltered || getFilteredFlights(flights);
        const visibleIds = new Set();

        // Clear selected flight if it gets filtered out
        if (selectedFlightId && !filtered.some(f => f.id === selectedFlightId)) {
            selectedFlightId = null;
            isFollowingAircraft = false;
        }

        filtered.forEach(flight => {
            if (!Number.isFinite(flight.currentLat) || !Number.isFinite(flight.currentLon)) return;
            visibleIds.add(flight.id);
            const isSelected = flight.id === selectedFlightId;
            const isPinned = isFlightPinned(flight);
            const emergencyInfo = getEmergencyInfo(flight);
            const emergencySquawk = emergencyInfo ? emergencyInfo.code : '';
            const latlng = [flight.currentLat, flight.currentLon];
            const isScheduled = flight.status === 'Scheduled' || flight.status === 'Boarding' || flight.status === 'Delayed';
            const markerColor = getFlightMarkerColor(flight);
            const targetZIndex = emergencySquawk ? 2500 : (isSelected ? 2000 : (isPinned ? 1500 : 500));

            if (!planeMarkers[flight.id]) {
                const marker = L.marker(latlng, {
                    icon: createPlaneIcon(flight.currentHeading, markerColor, isSelected, isScheduled, flight.status, isPinned, emergencySquawk),
                    zIndexOffset: targetZIndex
                }).addTo(map);

                marker.bindTooltip(escapeHtml(flight.flightNo), {
                    direction: 'top',
                    offset: [0, -10],
                    className: 'plane-tooltip'
                });

                marker.on('click', () => selectFlight(flight.id));
                
                // Cache state values on marker to prevent unnecessary redraws
                marker._lastHeading = flight.currentHeading;
                marker._lastColor = markerColor;
                marker._lastSelected = isSelected;
                marker._lastPinned = isPinned;
                marker._lastEmergency = emergencySquawk;
                marker._lastScheduled = isScheduled;
                marker._lastStatus = flight.status;

                planeMarkers[flight.id] = marker;
            } else {
                const marker = planeMarkers[flight.id];
                const currentLatLng = marker.getLatLng();
                if (currentLatLng.lat !== latlng[0] || currentLatLng.lng !== latlng[1]) {
                    marker.setLatLng(latlng);
                }
                
                const priorityChanged = marker._lastSelected !== isSelected || marker._lastPinned !== isPinned || marker._lastEmergency !== emergencySquawk;
                // Only call setIcon if the icon properties changed (highly optimized)
                if (marker._lastHeading !== flight.currentHeading || 
                    marker._lastColor !== markerColor || 
                    priorityChanged ||
                    marker._lastScheduled !== isScheduled ||
                    marker._lastStatus !== flight.status) {
                    
                    marker.setIcon(createPlaneIcon(flight.currentHeading, markerColor, isSelected, isScheduled, flight.status, isPinned, emergencySquawk));
                    marker._lastHeading = flight.currentHeading;
                    marker._lastColor = markerColor;
                    marker._lastSelected = isSelected;
                    marker._lastPinned = isPinned;
                    marker._lastEmergency = emergencySquawk;
                    marker._lastScheduled = isScheduled;
                    marker._lastStatus = flight.status;
                }
                if (priorityChanged) {
                    marker.setZIndexOffset(targetZIndex);
                }
            }
        });

        // Prune old plane markers
        Object.keys(planeMarkers).forEach(id => {
            if (!visibleIds.has(id)) {
                map.removeLayer(planeMarkers[id]);
                delete planeMarkers[id];
            }
        });

        // Follow selected aircraft if mode is active
        if (isFollowingAircraft && selectedFlightId) {
            const trackedFlight = flights.find(item => item.id === selectedFlightId);
            if (trackedFlight && trackedFlight.status !== 'Landed' && Number.isFinite(trackedFlight.currentLat) && Number.isFinite(trackedFlight.currentLon)) {
                panMapToFlight(trackedFlight, true);
            }
        }

        // Redraw or smoothly update route lines
        renderFlightPathRoute(flights);
    }

    // Unwrap a longitude relative to a reference longitude so trans-Pacific routes cross 180° seamlessly
    function unwrapLonNear(lon, refLon) {
        let adjusted = lon;
        while (adjusted - refLon > 180) adjusted -= 360;
        while (adjusted - refLon < -180) adjusted += 360;
        return adjusted;
    }

    // Generate a smooth curved Great-Circle geodesic arc between two coordinates (antimeridian-safe)
    function buildGreatCircleArc(lat1, lon1, lat2, lon2, segments = null, anchorRefLon = null) {
        const distKm = simulator.getGreatCircleDistance(lat1, lon1, lat2, lon2);
        const steps = segments || (distKm >= 5000 ? 64 : (distKm >= 1000 ? 40 : 24));
        const pts = [];
        let prevLon = anchorRefLon !== null ? unwrapLonNear(lon1, anchorRefLon) : lon1;
        pts.push([lat1, prevLon]);

        for (let i = 1; i <= steps; i++) {
            const frac = i / steps;
            const p = simulator.interpolatePosition(lat1, lon1, lat2, lon2, frac);
            const unwrappedLon = unwrapLonNear(p.lon, prevLon);
            pts.push([p.lat, unwrappedLon]);
            prevLon = unwrappedLon;
        }
        return pts;
    }

    function createRouteEndpointMarker(lat, lon, role, airport) {
        const isDep = role === 'dep';
        const tag = isDep ? 'DEP' : 'ARR';
        const code = escapeHtml(airport.code || (isDep ? 'ORG' : 'DST'));
        const icon = L.divIcon({
            className: 'route-endpoint-marker',
            html: `
                <div class="route-endpoint-pin ${isDep ? 'dep' : 'arr'}">
                    <div class="route-endpoint-pill">
                        <span class="route-endpoint-tag">${tag}</span>
                        <span>${code}</span>
                    </div>
                    <div class="route-endpoint-stem"></div>
                    <div class="route-endpoint-dot"></div>
                </div>
            `,
            iconSize: [0, 0],
            iconAnchor: [0, 0]
        });

        const marker = L.marker([lat, lon], {
            icon: icon,
            zIndexOffset: 1800
        }).addTo(map);

        const cityText = airport.city && airport.city !== airport.code ? ` — ${airport.city}` : '';
        marker.bindTooltip(`${tag}: ${escapeHtml(airport.name || airport.code)}${escapeHtml(cityText)}`, {
            direction: 'top',
            offset: [0, -34],
            className: 'plane-tooltip'
        });

        if (airport.code && window.AIRPORTS && window.AIRPORTS[airport.code]) {
            marker.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                selectAirport(airport.code);
            });
        }
        return marker;
    }

    function clearFlightPathRoute() {
        if (routeSolidLine) {
            map.removeLayer(routeSolidLine);
            routeSolidLine = null;
        }
        if (routeDashedLine) {
            map.removeLayer(routeDashedLine);
            routeDashedLine = null;
        }
        if (routeOriginMarker) {
            map.removeLayer(routeOriginMarker);
            routeOriginMarker = null;
        }
        if (routeDestMarker) {
            map.removeLayer(routeDestMarker);
            routeDestMarker = null;
        }
        routeRenderedFlightId = null;
        routeRenderedTrailColor = null;
        routeRenderedDashedColor = null;
    }

    // Render curved Great-Circle route arcs + DEP/ARR endpoint pins (updating in place when same flight)
    function renderFlightPathRoute(flights) {
        if (!selectedFlightId) {
            clearFlightPathRoute();
            return;
        }

        const flight = flights.find(f => f.id === selectedFlightId);
        if (!flight || flight.status === 'Landed' || !Number.isFinite(flight.currentLat) || !Number.isFinite(flight.currentLon)) {
            clearFlightPathRoute();
            return;
        }

        const isSameFlight = routeRenderedFlightId === flight.id;
        const currentLoc = [flight.currentLat, flight.currentLon];
        const hasOrigin = flight.origin && Number.isFinite(flight.origin.lat) && Number.isFinite(flight.origin.lon);
        const hasDest = flight.dest && Number.isFinite(flight.dest.lat) && Number.isFinite(flight.dest.lon);

        // Compute curved Great-Circle arc ahead of the aircraft (or full origin->dest if not yet departed)
        let originPinLatLng = hasOrigin ? [flight.origin.lat, unwrapLonNear(flight.origin.lon, flight.currentLon)] : null;
        let destPinLatLng = hasDest ? [flight.dest.lat, unwrapLonNear(flight.dest.lon, flight.currentLon)] : null;

        if ((hasOrigin || hasDest) && !mobileOptimized) {
            let dashedArcPts = [];
            const isPreDeparture = flight.status === 'Scheduled' || flight.status === 'Boarding' || (flight.status === 'Delayed' && flight.currentAlt < 200);

            if (isPreDeparture && hasOrigin && hasDest) {
                dashedArcPts = buildGreatCircleArc(flight.origin.lat, flight.origin.lon, flight.dest.lat, flight.dest.lon, null, flight.currentLon);
                originPinLatLng = dashedArcPts[0];
                destPinLatLng = dashedArcPts[dashedArcPts.length - 1];
            } else if (hasDest) {
                dashedArcPts = buildGreatCircleArc(flight.currentLat, flight.currentLon, flight.dest.lat, flight.dest.lon, null, flight.currentLon);
                destPinLatLng = dashedArcPts[dashedArcPts.length - 1];
            } else if (hasOrigin) {
                dashedArcPts = buildGreatCircleArc(flight.origin.lat, flight.origin.lon, flight.currentLat, flight.currentLon, null, flight.currentLon);
                originPinLatLng = dashedArcPts[0];
            }

            const dashedColor = flight.airlineColor || '#06b6d4';

            if (dashedArcPts.length >= 2) {
                if (isSameFlight && routeDashedLine && routeRenderedDashedColor === dashedColor) {
                    routeDashedLine.setLatLngs(dashedArcPts);
                } else {
                    if (routeDashedLine) map.removeLayer(routeDashedLine);
                    routeDashedLine = L.polyline(dashedArcPts, {
                        color: dashedColor,
                        weight: 2,
                        className: 'flowing-route-line',
                        opacity: 0.55
                    }).addTo(map);
                    routeRenderedDashedColor = dashedColor;
                }
            }
        } else if (routeDashedLine) {
            map.removeLayer(routeDashedLine);
            routeDashedLine = null;
            routeRenderedDashedColor = null;
        }

        // Build solid altitude-colored flown trail (curved Great-Circle from origin -> first breadcrumb -> history -> currentLoc)
        let trackPoints = [];
        const hasHistory = flight.history && flight.history.length > 0;
        if (hasOrigin) {
            const firstHistPt = hasHistory ? flight.history[0] : currentLoc;
            const originArc = buildGreatCircleArc(flight.origin.lat, flight.origin.lon, firstHistPt[0], firstHistPt[1], null, flight.currentLon);
            originPinLatLng = originArc[0];
            trackPoints = originArc;
            if (hasHistory) {
                let prevLon = trackPoints[trackPoints.length - 1][1];
                for (let i = 1; i < flight.history.length; i++) {
                    const hp = flight.history[i];
                    const uLon = unwrapLonNear(hp[1], prevLon);
                    trackPoints.push([hp[0], uLon]);
                    prevLon = uLon;
                }
                const currULon = unwrapLonNear(flight.currentLon, prevLon);
                trackPoints.push([flight.currentLat, currULon]);
            }
        } else if (hasHistory) {
            let prevLon = unwrapLonNear(flight.history[0][1], flight.currentLon);
            trackPoints.push([flight.history[0][0], prevLon]);
            for (let i = 1; i < flight.history.length; i++) {
                const hp = flight.history[i];
                const uLon = unwrapLonNear(hp[1], prevLon);
                trackPoints.push([hp[0], uLon]);
                prevLon = uLon;
            }
            const currULon = unwrapLonNear(flight.currentLon, prevLon);
            trackPoints.push([flight.currentLat, currULon]);
        } else {
            trackPoints.push(currentLoc);
        }

        // Project short history vector backwards along heading when only current position is available
        if (trackPoints.length < 2 || (trackPoints.length === 2 && trackPoints[0][0] === trackPoints[1][0] && trackPoints[0][1] === trackPoints[1][1])) {
            if (flight.currentSpeed > 20 && flight.currentHeading !== undefined) {
                const speedKmh = flight.currentSpeed * 1.852;
                const distanceProj = Math.min(speedKmh * 0.15, 50); // Project 9 mins flight path, max 50 km
                const headingRad = (flight.currentHeading - 180) * Math.PI / 180;
                const earthRadius = 6371;
                const lat1 = flight.currentLat * Math.PI / 180;
                const lon1 = flight.currentLon * Math.PI / 180;
                const dR = distanceProj / earthRadius;

                const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(headingRad));
                const lon2 = lon1 + Math.atan2(Math.sin(headingRad) * Math.sin(dR) * Math.cos(lat1), Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2));

                const projLon = unwrapLonNear((lon2 * 180 / Math.PI + 540) % 360 - 180, flight.currentLon);
                const projLoc = [lat2 * 180 / Math.PI, projLon];
                trackPoints = [projLoc, currentLoc];
            }
        }

        if (trackPoints.length >= 2) {
            let trailColor = flight.airlineColor || '#06b6d4';
            if (flight.currentAlt >= 30000) {
                trailColor = '#8b5cf6'; // High-altitude cruise (Violet/Purple)
            } else if (flight.currentAlt >= 12000) {
                trailColor = '#06b6d4'; // Mid-level sector (Electric Cyan)
            } else if (flight.currentAlt > 0) {
                trailColor = '#10b981'; // Low-level approach / climb (Emerald)
            }

            if (isSameFlight && routeSolidLine && routeRenderedTrailColor === trailColor) {
                routeSolidLine.setLatLngs(trackPoints);
            } else {
                if (routeSolidLine) map.removeLayer(routeSolidLine);
                routeSolidLine = L.polyline(trackPoints, {
                    color: trailColor,
                    weight: 3.5,
                    opacity: 0.9
                }).addTo(map);
                routeRenderedTrailColor = trailColor;
            }
        } else if (routeSolidLine) {
            map.removeLayer(routeSolidLine);
            routeSolidLine = null;
            routeRenderedTrailColor = null;
        }

        // Render distinct DEP / ARR endpoint pin badges (recreate only when selected flight changes)
        if (!isSameFlight) {
            if (routeOriginMarker) {
                map.removeLayer(routeOriginMarker);
                routeOriginMarker = null;
            }
            if (routeDestMarker) {
                map.removeLayer(routeDestMarker);
                routeDestMarker = null;
            }
            if (originPinLatLng && flight.origin) {
                routeOriginMarker = createRouteEndpointMarker(originPinLatLng[0], originPinLatLng[1], 'dep', flight.origin);
            }
            if (destPinLatLng && flight.dest) {
                routeDestMarker = createRouteEndpointMarker(destPinLatLng[0], destPinLatLng[1], 'arr', flight.dest);
            }
        }

        routeRenderedFlightId = flight.id;
    }

    function getDelayDetails(delayMinutes) {
        if (!delayMinutes || delayMinutes <= 0) {
            return {
                text: 'On Time',
                className: 'text-emerald',
                tier: 'ontime',
                reason: null
            };
        }
        if (delayMinutes <= 20) {
            return {
                text: `Minor Delay (+${delayMinutes}m)`,
                className: 'text-amber',
                tier: 'minor',
                reason: 'Air Traffic Flow Control / Gate Hold'
            };
        }
        if (delayMinutes <= 60) {
            return {
                text: `Moderate Delay (+${delayMinutes}m)`,
                className: 'text-orange',
                tier: 'moderate',
                reason: 'Sector Congestion / Turnaround Delay'
            };
        }
        return {
            text: `Severe Delay (+${delayMinutes}m)`,
            className: 'text-rose',
            tier: 'severe',
            reason: 'Adverse Weather / Runway Reduction'
        };
    }

    function formatCountdown(ms) {
        if (ms <= 0) return 'Arrived';
        const totalSec = Math.floor(ms / 1000);
        const hours = Math.floor(totalSec / 3600);
        const minutes = Math.floor((totalSec % 3600) / 60);
        const seconds = totalSec % 60;
        
        if (hours > 0) {
            return `${hours}h ${minutes}m ${seconds}s`;
        }
        if (minutes > 0) {
            return `${minutes}m ${seconds}s`;
        }
        return `${seconds}s`;
    }

    const STATUS_SORT_ORDER = { 'Climbing': 1, 'Descending': 1, 'En Route': 1, 'Delayed': 2, 'Boarding': 3, 'Scheduled': 4, 'Landed': 5 };
    const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const KNOWN_CARRIER_BADGES = new Set(['QF', 'VA', 'JQ', 'ZL']);

    // Cache for verified real route lookups when a searched flight is not currently live
    const offlineRouteCache = new Map();
    const pendingRouteLookups = new Set();

    function normalizeSearchedFlightNumber(rawInput) {
        if (!rawInput) return null;
        let query = rawInput.replace(/\s+/g, '').toUpperCase();
        const icaoMatch = query.match(/^([A-Z]{3})(\d{1,4}[A-Z]?)$/);
        if (icaoMatch && window.AIRLINES && window.AIRLINES[icaoMatch[1]]) {
            query = window.AIRLINES[icaoMatch[1]].code + icaoMatch[2];
        }
        return /^[A-Z]{2,3}\d{1,4}[A-Z]?$/.test(query) ? query : null;
    }

    function fetchOfflineFlightRoute(flightCode) {
        if (!flightCode || offlineRouteCache.has(flightCode) || pendingRouteLookups.has(flightCode)) return;
        pendingRouteLookups.add(flightCode);
        fetchWithTimeout(`/api/flight-route?flight=${encodeURIComponent(flightCode)}`, {}, 6000)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(data => {
                pendingRouteLookups.delete(flightCode);
                offlineRouteCache.set(flightCode, (data && data.route) ? data.route : null);
                if (offlineRouteCache.size > 200) {
                    const oldest = offlineRouteCache.keys().next().value;
                    offlineRouteCache.delete(oldest);
                }
                if (normalizeSearchedFlightNumber(searchFilter) === flightCode) {
                    updateSidebar(getActiveRouteList());
                }
            })
            .catch(() => {
                pendingRouteLookups.delete(flightCode);
                offlineRouteCache.set(flightCode, null);
            });
    }

    // 7. Sidebar dashboard updates
    function updateSidebar(flights, prefiltered = null) {
        const board = document.getElementById('flights-board');

        // Sync active highlighting
        updateCounterFilterBadgeHighlight();

        const banner = document.getElementById('airport-filter-header');
        if (selectedAirportCode) {
            const ap = window.AIRPORTS[selectedAirportCode];
            document.getElementById('lbl-airport-code').textContent = selectedAirportCode;
            document.getElementById('lbl-airport-name').textContent = ap ? ap.name : 'Selected Airport';
            banner.style.display = 'flex';
        } else {
            banner.style.display = 'none';
        }

        const filtered = (prefiltered ? prefiltered.slice() : getFilteredFlights(flights));

        // Precompute user distances once per render for O(N) sorting and card readouts
        const userDistMap = new Map();
        if (userLocation) {
            for (let i = 0; i < filtered.length; i++) {
                const fl = filtered[i];
                const dInfo = getUserDistanceInfo(fl);
                if (dInfo) userDistMap.set(fl.id, dInfo);
            }
        }

        const nowForSort = Date.now();
        filtered.sort((a, b) => {
            const aEmerg = getEmergencyInfo(a) ? 0 : 1;
            const bEmerg = getEmergencyInfo(b) ? 0 : 1;
            if (aEmerg !== bEmerg) return aEmerg - bEmerg;
            const aPinned = isFlightPinned(a) ? 0 : 1;
            const bPinned = isFlightPinned(b) ? 0 : 1;
            if (aPinned !== bPinned) return aPinned - bPinned;

            if (sortMode === 'distance' && userLocation) {
                const da = userDistMap.has(a.id) ? userDistMap.get(a.id).distKm : Infinity;
                const db = userDistMap.has(b.id) ? userDistMap.get(b.id).distKm : Infinity;
                if (da !== db) return da - db;
            } else if (sortMode === 'altitude') {
                const diffAlt = (b.currentAlt || 0) - (a.currentAlt || 0);
                if (diffAlt !== 0) return diffAlt;
            } else if (sortMode === 'speed') {
                const diffSpd = (b.currentSpeed || 0) - (a.currentSpeed || 0);
                if (diffSpd !== 0) return diffSpd;
            } else if (sortMode === 'eta') {
                const getEtaMs = (fl) => {
                    if (fl.status === 'Landed') return Infinity;
                    const t = new Date(fl.arrivalTime).getTime() + ((fl.delayMinutes || 0) * 60 * 1000);
                    return Number.isNaN(t) ? Infinity : Math.max(0, t - nowForSort);
                };
                const ea = getEtaMs(a);
                const eb = getEtaMs(b);
                if (ea !== eb) return ea - eb;
            }

            return (STATUS_SORT_ORDER[a.status] || 9) - (STATUS_SORT_ORDER[b.status] || 9);
        });

        updateNearMeUI(filtered.length);

        let cardsHtml = '';
        if (filtered.length === 0) {
            const searchedFlightNo = normalizeSearchedFlightNumber(searchFilter);
            if (watchlistOnly && pinnedFlights.size === 0) {
                cardsHtml = `<div style="text-align: center; color: var(--text-muted); padding: 40px 16px; font-size: 0.85rem;">No pinned flights yet.<br><span style="font-size: 0.76rem; opacity: 0.85;">Tap ☆ on any flight card or in the Telemetry Drawer to add it to My Flights.</span></div>`;
            } else if (watchlistOnly && pinnedFlights.size > 0) {
                const waitingList = Array.from(pinnedFlights).map(escapeHtml).join(', ');
                cardsHtml = `<div style="text-align: center; color: var(--text-muted); padding: 36px 16px; font-size: 0.84rem;">None of your pinned flights are currently active in Australian airspace.<div class="watchlist-waiting-note" style="margin-top: 12px;">Watching: ${waitingList}</div></div>`;
            } else if (searchedFlightNo) {
                fetchOfflineFlightRoute(searchedFlightNo);
                const knownRoute = offlineRouteCache.get(searchedFlightNo);
                const isPinned = pinnedFlights.has(searchedFlightNo);
                const safeCode = escapeHtml(searchedFlightNo);
                let routeHtml = '';
                if (knownRoute && knownRoute.origin && knownRoute.dest) {
                    routeHtml = `
                        <div class="offline-flight-route">
                            <span>Verified Route:</span>
                            <strong>${escapeHtml(knownRoute.origin.code)} (${escapeHtml(knownRoute.origin.city)}) ➔ ${escapeHtml(knownRoute.dest.code)} (${escapeHtml(knownRoute.dest.city)})</strong>
                        </div>
                    `;
                }
                cardsHtml = `
                    <div class="offline-flight-card">
                        <div class="offline-flight-header">
                            <span class="offline-flight-code">✈ ${safeCode}</span>
                            <span class="status-tag scheduled">Not Live</span>
                        </div>
                        <p class="offline-flight-desc">
                            <strong>${safeCode}</strong> is not currently airborne or broadcasting ADS-B on live Australian radar.
                        </p>
                        ${routeHtml}
                        <button type="button" class="offline-pin-btn ${isPinned ? 'pinned' : ''}" data-pin-flight="${safeCode}">
                            ${isPinned ? `★ Pinned ${safeCode} to My Flights` : `☆ Pin ${safeCode} to My Flights (Alert when airborne)`}
                        </button>
                    </div>
                `;
            } else {
                cardsHtml = `<div style="text-align: center; color: var(--text-muted); padding: 40px 10px; font-size: 0.85rem;">No live flights match the current query.</div>`;
            }
        } else {
            const nowMs = Date.now();
            const today = new Date(nowMs);
            const todayDate = today.getDate();
            const todayMonth = today.getMonth();
            const todayYear = today.getFullYear();

            // Paginate visible cards to keep DOM lightweight and scrolling silky smooth
            let renderList = filtered.slice(0, sidebarDisplayLimit);
            if (selectedFlightId && filtered.length > sidebarDisplayLimit && !renderList.some(f => f.id === selectedFlightId)) {
                const selectedFlight = filtered.find(f => f.id === selectedFlightId);
                if (selectedFlight) renderList.unshift(selectedFlight);
            }

            const chunks = [];
            for (let i = 0; i < renderList.length; i++) {
                const f = renderList[i];
                const isSelected = f.id === selectedFlightId;
                const badgeClass = (f.status || 'scheduled').toLowerCase().replace(/\s+/g, '-');
                const depDate = new Date(f.departureTime);
                const arrDate = new Date(f.arrivalTime);
                
                const isDepToday = depDate.getDate() === todayDate && depDate.getMonth() === todayMonth && depDate.getFullYear() === todayYear;
                const isArrToday = arrDate.getDate() === todayDate && arrDate.getMonth() === todayMonth && arrDate.getFullYear() === todayYear;
                
                const depPrefix = isDepToday ? '' : `${DAY_NAMES[depDate.getDay()]} `;
                const arrPrefix = isArrToday ? '' : `${DAY_NAMES[arrDate.getDay()]} `;
                
                const depTime = Number.isNaN(depDate.getTime()) ? '--:--' : depPrefix + depDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const arrTime = Number.isNaN(arrDate.getTime()) ? '--:--' : arrPrefix + arrDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                
                const delayMins = f.delayMinutes || 0;
                let delayText = '';
                const delayInfo = getDelayDetails(delayMins);
                if (delayMins > 0) {
                    delayText = `<span class="${delayInfo.className}" style="font-weight: 700; margin-left: 4px;">(+${delayMins}m)</span>`;
                }

                const isInFlightOrDelayed = f.status === 'En Route' || f.status === 'Climbing' || f.status === 'Descending' || f.status === 'Delayed';

                let etaPill = '';
                if (isInFlightOrDelayed && !Number.isNaN(arrDate.getTime())) {
                    const adjustedArrTime = arrDate.getTime() + (delayMins * 60 * 1000);
                    const remainingMs = Math.max(0, adjustedArrTime - nowMs);
                    const remainingMins = Math.round(remainingMs / 60000);
                    if (remainingMins > 0) {
                        etaPill = `<span class="eta-pill">⏳ ${remainingMins}m left</span>`;
                    }
                }

                const carrierCode = (f.flightNo || '??').substring(0, 2).toUpperCase();
                const badgeStyleClass = KNOWN_CARRIER_BADGES.has(carrierCode) ? carrierCode.toLowerCase() : 'other';

                const userDistInfo = userDistMap.get(f.id) || null;
                const userDistPillHtml = userDistInfo ? `<span class="user-dist-pill">📍 ${escapeHtml(userDistInfo.label)}</span>` : '';

                let telemetryLine = '';
                if (isInFlightOrDelayed && f.currentAlt > 0) {
                    const altStr = f.currentAlt.toLocaleString();
                    const speedKmh = Math.round(f.currentSpeed * 1.852);
                    const speedDisplay = useNauticalUnits ? `${f.currentSpeed} kts` : `${f.currentSpeed} kts (${speedKmh} km/h)`;
                    let vsiIndicator = '';
                    if (f.verticalRate > 150) {
                        vsiIndicator = ' <span style="color: var(--cyan); font-size: 0.75rem; font-weight: 700;">▲</span>';
                    } else if (f.verticalRate < -150) {
                        vsiIndicator = ' <span style="color: var(--amber); font-size: 0.75rem; font-weight: 700;">▼</span>';
                    }
                    telemetryLine = `
                        <div class="card-telemetry-row">
                            <span>✈ Alt: <strong>${altStr} ft${vsiIndicator}</strong></span>
                            <span>Speed: <strong>${speedDisplay}</strong></span>
                            ${userDistPillHtml}
                        </div>
                    `;
                } else if (userDistPillHtml) {
                    telemetryLine = `
                        <div class="card-telemetry-row">
                            <span>Distance from you</span>
                            ${userDistPillHtml}
                        </div>
                    `;
                }

                const safeId = escapeHtml(f.id);
                const safeFlightNo = escapeHtml(f.flightNo);
                const safeAirline = escapeHtml(f.airline);
                const safeOriginCode = escapeHtml(f.origin ? f.origin.code : 'UNK');
                const safeOriginCity = escapeHtml(f.origin ? f.origin.city : 'Unknown');
                const safeDestCode = escapeHtml(f.dest ? f.dest.code : 'UNK');
                const safeDestCity = escapeHtml(f.dest ? f.dest.city : 'Unknown');
                const safeStatus = escapeHtml(f.status);
                const safeColor = escapeHtml(f.airlineColor || '#6b7280');
                const isPinned = isFlightPinned(f);
                const emergInfo = getEmergencyInfo(f);
                const emergBadgeHtml = emergInfo ? `<span class="card-squawk-emergency">🚨 ${escapeHtml(emergInfo.code)}</span>` : '';

                chunks.push(`
                    <div class="flight-card ${isSelected ? 'selected' : ''} ${isPinned ? 'pinned-card' : ''} ${emergInfo ? 'emergency-card' : ''}" style="--airline-color: ${safeColor}" data-id="${safeId}">
                        <div class="card-top">
                            <span class="airline-logo-badge ${badgeStyleClass}">${escapeHtml(carrierCode)}</span>
                            <span class="flight-no">${safeFlightNo}${emergBadgeHtml}</span>
                            <div class="card-top-right">
                                <span class="airline-name">${safeAirline}</span>
                                <button type="button" class="card-pin-btn ${isPinned ? 'pinned' : ''}" data-pin-flight="${safeFlightNo}" title="${isPinned ? 'Unpin from My Flights' : 'Pin to My Flights'}">${isPinned ? '★' : '☆'}</button>
                            </div>
                        </div>
                        <div class="card-middle">
                            <div class="node">
                                <span class="card-code">${safeOriginCode}</span>
                                <span class="card-city">${safeOriginCity}</span>
                            </div>
                            <div class="vector-line"></div>
                            <div class="node align-right">
                                <span class="card-code">${safeDestCode}</span>
                                <span class="card-city">${safeDestCity}</span>
                            </div>
                        </div>
                        <div class="card-bottom">
                            <span class="card-schedule">${depTime} ➔ ${arrTime}${delayText}${etaPill}</span>
                            <span class="status-tag ${badgeClass}">${safeStatus}</span>
                        </div>
                        ${telemetryLine}
                        ${isInFlightOrDelayed ? `
                            <div class="progress-mini" style="width: ${Math.min(100, Math.max(0, Math.round((f.progress || 0) * 100)))}%"></div>
                        ` : ''}
                    </div>
                `);
            }

            if (watchlistOnly && pinnedFlights.size > 0) {
                const activePinnedKeys = new Set(filtered.map(f => normalizeFlightKey(f.flightNo)));
                const waiting = Array.from(pinnedFlights).filter(k => !activePinnedKeys.has(k));
                if (waiting.length > 0) {
                    chunks.push(`<div class="watchlist-waiting-note">Waiting on radar: ${waiting.map(escapeHtml).join(', ')}</div>`);
                }
            }

            const remaining = filtered.length - renderList.length;
            if (remaining > 0) {
                chunks.push(`
                    <button type="button" class="load-more-flights-btn" data-action="load-more">
                        Show More Flights (${remaining} remaining)
                    </button>
                `);
            }
            cardsHtml = chunks.join('');
        }

        if (board) {
            if (board._lastRenderedHtml !== cardsHtml) {
                const scrollPos = board.scrollTop;
                board.innerHTML = cardsHtml;
                board.scrollTop = scrollPos;
                board._lastRenderedHtml = cardsHtml;
            }
            
            if (!board._hasDelegatedListener) {
                board._hasDelegatedListener = true;
                board.addEventListener('click', (e) => {
                    const pinBtn = e.target.closest('.card-pin-btn, .offline-pin-btn');
                    if (pinBtn && pinBtn.dataset.pinFlight) {
                        e.stopPropagation();
                        const card = pinBtn.closest('.flight-card');
                        const list = getActiveRouteList();
                        const flightObj = card && card.dataset.id ? list.find(fl => fl.id === card.dataset.id) : null;
                        togglePinFlight(pinBtn.dataset.pinFlight, flightObj);
                        return;
                    }
                    const loadMoreBtn = e.target.closest('.load-more-flights-btn');
                    if (loadMoreBtn) {
                        sidebarDisplayLimit += SIDEBAR_PAGE_SIZE;
                        updateSidebar(getActiveRouteList());
                        return;
                    }
                    const card = e.target.closest('.flight-card');
                    if (card && card.dataset.id) {
                        selectFlight(card.dataset.id);
                    }
                });
            }
        }
    }

    // 8. General Stat Counters (single O(N) pass, aligned with filter definitions)
    function updateSidebarCounters(flights) {
        let airborne = 0;
        let delayed = 0;
        let landed = 0;
        let booked = 0;

        for (let i = 0; i < flights.length; i++) {
            const st = flights[i].status;
            if (st === 'En Route' || st === 'Climbing' || st === 'Descending') {
                airborne++;
            } else if (st === 'Delayed') {
                delayed++;
                booked++;
            } else if (st === 'Landed') {
                landed++;
            } else if (st === 'Scheduled' || st === 'Boarding') {
                booked++;
            }
        }

        document.getElementById('count-active').textContent = airborne;
        document.getElementById('count-delayed').textContent = delayed;
        document.getElementById('count-landed').textContent = landed;
        
        const bookedEl = document.getElementById('count-booked');
        if (bookedEl) bookedEl.textContent = booked;
        
        document.getElementById('overlay-airborne-count').textContent = airborne;
        document.getElementById('overlay-ground-count').textContent = landed + booked;
    }

    // 9. Telemetry sliding drawer detail
    function updateTelemetryDrawer(flights) {
        const drawer = document.getElementById('telemetry-drawer');
        if (!selectedFlightId) {
            drawer.classList.remove('active');
            document.body.classList.remove('drawer-active');
            return;
        }

        const flight = flights.find(f => f.id === selectedFlightId);
        if (!flight) {
            selectedFlightId = null;
            drawer.classList.remove('active');
            document.body.classList.remove('drawer-active');
            return;
        }

        drawer.classList.add('active');
        document.body.classList.add('drawer-active');

        const pinBtn = document.getElementById('btn-pin-flight');
        if (pinBtn) {
            const pinned = isFlightPinned(flight);
            pinBtn.classList.toggle('pinned', pinned);
            pinBtn.textContent = pinned ? '★ Pinned' : '☆ Pin';
        }

        const followBtn = document.getElementById('btn-follow-flight');
        if (followBtn) {
            if (isFollowingAircraft) {
                followBtn.classList.add('following');
                followBtn.innerHTML = '🎯 Following';
            } else {
                followBtn.classList.remove('following');
                followBtn.innerHTML = '🎯 Follow';
            }
        }

        const carrierLogo = document.getElementById('telemetry-carrier-logo');
        carrierLogo.style.backgroundColor = flight.airlineColor;
        carrierLogo.textContent = flight.airlineCode || flight.flightNo.slice(0, 2);

        document.getElementById('telemetry-flight-no').textContent = flight.flightNo;
        document.getElementById('telemetry-origin-code').textContent = flight.origin.code;
        document.getElementById('telemetry-origin-name').textContent = flight.origin.city;
        document.getElementById('telemetry-dest-code').textContent = flight.dest.code;
        document.getElementById('telemetry-dest-name').textContent = flight.dest.city;

        const today = new Date();
        const depDate = new Date(flight.departureTime);
        const arrDate = new Date(flight.arrivalTime);
        
        const isDepToday = depDate.getDate() === today.getDate() && depDate.getMonth() === today.getMonth() && depDate.getFullYear() === today.getFullYear();
        const isArrToday = arrDate.getDate() === today.getDate() && arrDate.getMonth() === today.getMonth() && arrDate.getFullYear() === today.getFullYear();
        
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const depPrefix = isDepToday ? '' : `${days[depDate.getDay()]} `;
        const arrPrefix = isArrToday ? '' : `${days[arrDate.getDay()]} `;
        
        const depTime = depPrefix + depDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const arrTime = arrPrefix + arrDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        document.getElementById('telemetry-dep-time').textContent = depTime;
        document.getElementById('telemetry-arr-time').textContent = arrTime;

        const percent = Math.round(flight.progress * 100);
        document.getElementById('telemetry-percent').textContent = `${percent}%`;
        document.getElementById('telemetry-progress-fill').style.width = `${percent}%`;

        // Live ETA Countdown & Total Distance calculation
        const etaCountdownEl = document.getElementById('telemetry-eta-countdown');
        const userDistEl = document.getElementById('telemetry-user-dist');
        const totalDistEl = document.getElementById('telemetry-total-dist');

        if (userDistEl) {
            const uDist = getUserDistanceInfo(flight);
            if (uDist) {
                userDistEl.textContent = `📍 ${uDist.label}`;
                userDistEl.style.display = 'inline-block';
            } else {
                userDistEl.style.display = 'none';
            }
        }
        
        let totalDistKm = 0;
        if (flight.origin && flight.origin.lat !== null && flight.dest && flight.dest.lat !== null) {
            totalDistKm = Math.round(simulator.getGreatCircleDistance(
                flight.origin.lat, flight.origin.lon,
                flight.dest.lat, flight.dest.lon
            ));
        }

        let distLeftKm = 0;
        if (flight.status === 'Landed') {
            distLeftKm = 0;
            if (etaCountdownEl) {
                etaCountdownEl.textContent = '🏁 Arrived';
                etaCountdownEl.className = 'eta-countdown-badge text-emerald';
            }
        } else {
            if (flight.dest && flight.dest.lat !== null && flight.dest.lon !== null) {
                distLeftKm = Math.round(simulator.getGreatCircleDistance(
                    flight.currentLat, flight.currentLon,
                    flight.dest.lat, flight.dest.lon
                ));
            }
            if (etaCountdownEl) {
                const adjustedArrTime = new Date(flight.arrivalTime).getTime() + ((flight.delayMinutes || 0) * 60 * 1000);
                const remainingMs = adjustedArrTime - Date.now();
                if (Number.isNaN(remainingMs)) {
                    etaCountdownEl.textContent = '⏳ ETA: --';
                    etaCountdownEl.className = 'eta-countdown-badge';
                } else if (remainingMs <= 0) {
                    etaCountdownEl.textContent = '⏳ Approaching Runway';
                    etaCountdownEl.className = 'eta-countdown-badge text-cyan';
                } else {
                    etaCountdownEl.textContent = `⏳ ETA: ${formatCountdown(remainingMs)}`;
                    etaCountdownEl.className = 'eta-countdown-badge';
                }
            }
        }

        document.getElementById('telemetry-altitude').textContent = flight.status === 'Landed' ? '0 ft' : `${flight.currentAlt.toLocaleString()} ft`;
        
        // Speed with Unit Toggle
        const speedKmh = Math.round(flight.currentSpeed * 1.852);
        const speedDisplay = flight.status === 'Landed' ? (useNauticalUnits ? '0 kts' : '0 km/h') : (useNauticalUnits ? `${flight.currentSpeed} kts` : `${speedKmh} km/h`);
        document.getElementById('telemetry-speed').textContent = speedDisplay;
        
        document.getElementById('telemetry-heading').textContent = `${Math.round(flight.currentHeading)}°`;
        
        // Vertical Speed Indicator (VSI)
        const vsiEl = document.getElementById('telemetry-vsi');
        if (vsiEl) {
            const vRate = flight.verticalRate || 0;
            if (flight.status === 'Landed') {
                vsiEl.textContent = '― 0 fpm';
                vsiEl.className = 'card-val text-muted';
            } else if (vRate > 150) {
                vsiEl.textContent = `▲ +${Math.round(vRate)} fpm`;
                vsiEl.className = 'card-val text-cyan';
            } else if (vRate < -150) {
                vsiEl.textContent = `▼ ${Math.round(vRate)} fpm`;
                vsiEl.className = 'card-val text-amber';
            } else {
                vsiEl.textContent = '― Level';
                vsiEl.className = 'card-val text-muted';
            }
        }

        // Distance with Unit Toggle
        if (useNauticalUnits) {
            const distLeftNM = Math.round(distLeftKm * 0.539957);
            const totalNM = Math.round(totalDistKm * 0.539957);
            document.getElementById('telemetry-distance').textContent = flight.status === 'Landed' ? '0 NM' : `${distLeftNM.toLocaleString()} NM`;
            if (totalDistEl) totalDistEl.textContent = totalNM > 0 ? `Total: ${totalNM.toLocaleString()} NM` : '';
        } else {
            document.getElementById('telemetry-distance').textContent = flight.status === 'Landed' ? '0 km' : `${distLeftKm.toLocaleString()} km`;
            if (totalDistEl) totalDistEl.textContent = totalDistKm > 0 ? `Total: ${totalDistKm.toLocaleString()} km` : '';
        }

        const statusEl = document.getElementById('telemetry-status-text');
        statusEl.textContent = flight.status;
        statusEl.className = "status-val";
        if (flight.status === 'Landed') statusEl.classList.add('text-emerald');
        else if (flight.status === 'Delayed') statusEl.classList.add('text-amber');
        else statusEl.classList.add('text-cyan');

        // Multi-tier Delay formatting & Reason display
        const delayInfo = getDelayDetails(flight.delayMinutes);
        const delayEl = document.getElementById('telemetry-delay-text');
        const delayReasonEl = document.getElementById('telemetry-delay-reason');
        
        if (flight.status === 'Landed') {
            delayEl.textContent = 'Arrived';
            delayEl.className = "status-val text-emerald";
            if (delayReasonEl) delayReasonEl.style.display = 'none';
        } else {
            delayEl.textContent = delayInfo.text;
            delayEl.className = `status-val ${delayInfo.className}`;
            if (delayReasonEl) {
                if (delayInfo.reason) {
                    delayReasonEl.textContent = `Est. Cause: ${delayInfo.reason}`;
                    delayReasonEl.style.display = 'block';
                } else {
                    delayReasonEl.style.display = 'none';
                }
            }
        }

        // Live Transponder Squawk Badge & Emergency Callout
        const squawkEl = document.getElementById('telemetry-squawk-badge');
        const emergencyCallout = document.getElementById('telemetry-emergency-callout');
        const emergencyText = document.getElementById('telemetry-emergency-text');
        const emergencyInfo = getEmergencyInfo(flight);

        if (squawkEl) {
            const sqkCode = flight.squawk ? String(flight.squawk).trim() : '';
            squawkEl.textContent = sqkCode ? `SQK: ${sqkCode}` : 'SQK: --';
            squawkEl.classList.toggle('squawk-emergency', Boolean(emergencyInfo));
        }
        if (emergencyCallout && emergencyText) {
            if (emergencyInfo) {
                emergencyText.textContent = `SQUAWK ${emergencyInfo.code} — ${emergencyInfo.label.toUpperCase()}`;
                emergencyCallout.style.display = 'flex';
            } else {
                emergencyCallout.style.display = 'none';
            }
        }

        // Photo elements
        const photoContainer = document.getElementById('telemetry-photo-container');
        const photoImg = document.getElementById('telemetry-photo-img');
        const photoTitle = document.getElementById('telemetry-photo-title');

        const setPhotoView = (url, title) => {
            if (url && photoContainer && photoImg) {
                photoImg.onerror = () => {
                    photoContainer.style.display = 'none';
                };
                if (photoImg.src !== url) {
                    photoImg.src = url;
                }
                if (photoTitle) photoTitle.textContent = title || 'Live Airframe';
                photoContainer.style.display = 'block';
            } else if (photoContainer) {
                photoContainer.style.display = 'none';
            }
        };

        // Populate Aircraft Specs & Registry Card using client cache to prevent tick swapping
        const cacheKey = `${flight.hex || ''}_${flight.callsign || flight.flightNo}_${flight.aircraftType}_${flight.registration || ''}`;
        const cachedEnriched = clientAircraftCache.get(cacheKey);

        const modelEl = document.getElementById('telemetry-aircraft-model');
        const regEl = document.getElementById('telemetry-reg');
        const hexEl = document.getElementById('telemetry-hex-badge');
        const ownerEl = document.getElementById('telemetry-owner');
        const classEl = document.getElementById('telemetry-spec-class');
        const capEl = document.getElementById('telemetry-spec-capacity');
        const engEl = document.getElementById('telemetry-spec-engines');
        const speedEl = document.getElementById('telemetry-spec-speed');
        const rangeEl = document.getElementById('telemetry-spec-range');
        const ceilingEl = document.getElementById('telemetry-spec-ceiling');

        if (cachedEnriched) {
            // Apply cached full details immediately without flickering
            setPhotoView(cachedEnriched.photo, cachedEnriched.photoTitle);

            if (regEl) regEl.textContent = (cachedEnriched.registration && cachedEnriched.registration !== 'N/A') ? cachedEnriched.registration : (flight.registration || 'N/A');
            if (modelEl) modelEl.textContent = formatAircraftModelName(cachedEnriched.manufacturer, cachedEnriched.modelName || flight.aircraftType);
            if (hexEl) hexEl.textContent = cachedEnriched.hex ? `HEX: ${cachedEnriched.hex}` : (flight.hex ? `HEX: ${flight.hex}` : 'HEX: --');
            if (ownerEl) ownerEl.textContent = cachedEnriched.registeredOwners || flight.airline || 'Commercial Air Transport';

            if (cachedEnriched.specs) {
                if (classEl) classEl.textContent = cachedEnriched.specs.category || 'Commercial Aircraft';
                if (capEl) capEl.textContent = cachedEnriched.specs.capacity || 'Variable';
                if (engEl) engEl.textContent = cachedEnriched.specs.engines || 'Turbofan / Turboprop';
                if (speedEl) speedEl.textContent = cachedEnriched.specs.cruiseSpeed || 'Standard Cruise';
                if (rangeEl) rangeEl.textContent = cachedEnriched.specs.maxRange || 'Standard Range';
                if (ceilingEl) ceilingEl.textContent = cachedEnriched.specs.serviceCeiling || '41,000 ft';
            }
        } else {
            // Hide photo until retrieved
            setPhotoView(null);

            // Display initial specs from client database if available while fetching
            const instantSpecs = (typeof window.getAircraftSpecs === 'function') ? window.getAircraftSpecs(flight.aircraftType, '') : null;

            if (regEl) regEl.textContent = flight.registration || 'N/A';
            if (modelEl) modelEl.textContent = instantSpecs ? formatAircraftModelName(instantSpecs.manufacturer, instantSpecs.name) : flight.aircraftType;
            if (hexEl) hexEl.textContent = flight.hex ? `HEX: ${flight.hex}` : 'HEX: --';
            if (ownerEl) ownerEl.textContent = flight.airline || 'Commercial Air Transport';

            if (instantSpecs) {
                if (classEl) classEl.textContent = instantSpecs.category || 'Commercial Aircraft';
                if (capEl) capEl.textContent = instantSpecs.capacity || 'Variable';
                if (engEl) engEl.textContent = instantSpecs.engines || 'Turbofan / Turboprop';
                if (speedEl) speedEl.textContent = instantSpecs.cruiseSpeed || 'Standard Cruise';
                if (rangeEl) rangeEl.textContent = instantSpecs.maxRange || 'Standard Range';
                if (ceilingEl) ceilingEl.textContent = instantSpecs.serviceCeiling || '41,000 ft';
            }

            // Query server aircraft details endpoint once
            if (!pendingEnrichmentRequests.has(cacheKey)) {
                pendingEnrichmentRequests.add(cacheKey);

                const flightHex = flight.hex || '';
                const flightCallsign = flight.callsign || flight.flightNo || '';
                const flightType = flight.aircraftType || '';
                const flightReg = flight.registration || '';

                fetchWithTimeout(`/api/aircraft-details?hex=${encodeURIComponent(flightHex)}&callsign=${encodeURIComponent(flightCallsign)}&type=${encodeURIComponent(flightType)}&reg=${encodeURIComponent(flightReg)}`, {}, 8000)
                    .then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    })
                    .then(resData => {
                        pendingEnrichmentRequests.delete(cacheKey);
                        if (resData && resData.success && resData.data) {
                            clientAircraftCache.set(cacheKey, resData.data);
                            // Cap cache to prevent memory buildup
                            if (clientAircraftCache.size > 300) {
                                const oldest = clientAircraftCache.keys().next().value;
                                clientAircraftCache.delete(oldest);
                            }

                            // If user is currently viewing this flight, update the DOM smoothly
                            if (selectedFlightId === flight.id) {
                                const d = resData.data;
                                setPhotoView(d.photo, d.photoTitle);

                                if (d.hex && hexEl) hexEl.textContent = `HEX: ${d.hex}`;
                                if (d.registration && d.registration !== 'N/A' && regEl) regEl.textContent = d.registration;
                                if (d.modelName && modelEl) modelEl.textContent = formatAircraftModelName(d.manufacturer, d.modelName);
                                if (d.registeredOwners && ownerEl) ownerEl.textContent = d.registeredOwners;

                                if (d.specs) {
                                    if (classEl) classEl.textContent = d.specs.category || 'Commercial Aircraft';
                                    if (capEl) capEl.textContent = d.specs.capacity || 'Variable';
                                    if (engEl) engEl.textContent = d.specs.engines || 'Turbofan / Turboprop';
                                    if (speedEl) speedEl.textContent = d.specs.cruiseSpeed || 'Standard Cruise';
                                    if (rangeEl) rangeEl.textContent = d.specs.maxRange || 'Standard Range';
                                    if (ceilingEl) ceilingEl.textContent = d.specs.serviceCeiling || '41,000 ft';
                                }
                            }
                        }
                    })
                    .catch(err => {
                        pendingEnrichmentRequests.delete(cacheKey);
                        console.warn('Aircraft details query error:', err);
                    });
            }
        }
    }

    function getActiveRouteList() {
        return userFlights.length > 0 ? [...userFlights, ...liveFlights] : liveFlights;
    }

    // 10. Selection Orchestrator
    function setAirportMarkerSelected(code, isSel) {
        if (!code || !airportMarkers[code] || !window.AIRPORTS[code]) return;
        const m = airportMarkers[code];
        const ap = window.AIRPORTS[code];
        m.setIcon(L.divIcon({
            className: `airport-marker ${isSel ? 'selected' : ''}`,
            html: `
                <div class="airport-marker-dot"></div>
                <div class="airport-label">${escapeHtml(ap.code)}</div>
            `,
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        }));
    }

    function selectFlight(id) {
        const list = getActiveRouteList();
        if (selectedFlightId === id) {
            selectedFlightId = null;
            isFollowingAircraft = false;
        } else {
            if (selectedFlightId !== id) {
                isFollowingAircraft = false;
            }
            selectedFlightId = id;
            const f = list.find(flight => flight.id === id);
            if (f) {
                const points = [[f.currentLat, f.currentLon]];
                if (f.origin && Number.isFinite(f.origin.lat) && Number.isFinite(f.origin.lon)) {
                    points.push([f.origin.lat, unwrapLonNear(f.origin.lon, f.currentLon)]);
                }
                if (f.dest && Number.isFinite(f.dest.lat) && Number.isFinite(f.dest.lon)) {
                    points.push([f.dest.lat, unwrapLonNear(f.dest.lon, f.currentLon)]);
                }
                
                const isMobile = window.innerWidth <= 600;
                const bottomPadding = isMobile ? Math.round(window.innerHeight * 0.44) : 40;
                
                if (points.length > 1) {
                    const bounds = L.latLngBounds(points);
                    map.fitBounds(bounds, {
                        paddingTopLeft: [40, 20],
                        paddingBottomRight: [20, bottomPadding],
                        maxZoom: 7
                    });
                } else {
                    panMapToFlight(f, true);
                }
            }
        }
        document.body.classList.toggle('drawer-active', !!selectedFlightId);
        updateDashboard(list);

        if (window.innerWidth <= 900 && selectedFlightId) {
            const sidebar = document.querySelector('.dashboard-sidebar');
            const toggleBtn = document.getElementById('btn-sidebar-toggle');
            if (sidebar && toggleBtn) {
                sidebar.classList.remove('sidebar-open');
                toggleBtn.classList.remove('sidebar-open');
                toggleBtn.innerHTML = '📋';
            }
        }
    }

    function selectAirport(code) {
        const oldCode = prevSelectedAirportCode;
        if (selectedAirportCode === code) {
            selectedAirportCode = null;
        } else {
            selectedAirportCode = code;
            selectedFlightId = null;
            isFollowingAircraft = false;
            const ap = window.AIRPORTS[code];
            if (ap) {
                map.panTo([ap.lat, ap.lon]);
            }
        }
        sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;

        if (!selectedAirportCode) {
            selectedAirportFidsTab = 'departures';
            const btnFidsDeps = document.getElementById('btn-fids-departures');
            const btnFidsArrs = document.getElementById('btn-fids-arrivals');
            if (btnFidsDeps && btnFidsArrs) {
                btnFidsDeps.classList.add('active');
                btnFidsArrs.classList.remove('active');
            }
        }

        // Only update the 1-2 affected airport markers instead of rebuilding all 600+ icons
        if (oldCode && oldCode !== selectedAirportCode) {
            setAirportMarkerSelected(oldCode, false);
        }
        if (selectedAirportCode && selectedAirportCode !== oldCode) {
            setAirportMarkerSelected(selectedAirportCode, true);
        }
        prevSelectedAirportCode = selectedAirportCode;

        const list = getActiveRouteList();
        updateAirportMarkersVisibility();
        updateDashboard(list);
        drawAirportDestinationConnections();

        if (window.innerWidth <= 900 && selectedAirportCode) {
            const sidebar = document.querySelector('.dashboard-sidebar');
            const toggleBtn = document.getElementById('btn-sidebar-toggle');
            if (sidebar && toggleBtn) {
                sidebar.classList.add('sidebar-open');
                toggleBtn.classList.add('sidebar-open');
                toggleBtn.innerHTML = '✕';
            }
        }
    }

    function drawAirportDestinationConnections() {
        airportConnectionLines.forEach(line => map.removeLayer(line));
        airportConnectionLines = [];

        if (!selectedAirportCode || mobileOptimized) return;

        const ap = window.AIRPORTS[selectedAirportCode];
        if (!ap) return;

        const list = getActiveRouteList();
        const destinations = new Set();

        list.forEach(f => {
            if (f.status === 'Landed') return;
            if (selectedAirportFidsTab === 'departures' && f.origin.code === selectedAirportCode) {
                destinations.add(f.dest.code);
            } else if (selectedAirportFidsTab === 'arrivals' && f.dest.code === selectedAirportCode) {
                destinations.add(f.origin.code);
            }
        });

        destinations.forEach(code => {
            const other = window.AIRPORTS[code];
            if (other && Number.isFinite(other.lat) && Number.isFinite(other.lon)) {
                const arcPts = buildGreatCircleArc(ap.lat, ap.lon, other.lat, other.lon, 24, ap.lon);
                const line = L.polyline(arcPts, {
                    color: '#06b6d4',
                    weight: 1.5,
                    dashArray: '3, 5',
                    opacity: 0.5
                }).addTo(map);
                airportConnectionLines.push(line);
            }
        });
    }

    // 11. Unified UI Binder (computes filtered flight list once per cycle)
    function updateDashboard(flights) {
        updateEmergencyBanner(flights);
        updateSpecialtyChipsUI(flights);
        const filtered = getFilteredFlights(flights);
        updateMapLayers(flights, filtered);
        updateSidebar(flights, filtered);
        updateSidebarCounters(flights);
        updateTelemetryDrawer(flights);
    }

    // 12. Input Event Handlers & Autocomplete Suggestions
    const searchInput = document.getElementById('search-input');
    const suggestionsDiv = document.getElementById('search-suggestions');
    const btnClearSearch = document.getElementById('btn-clear-search');
    // selectAirline is already defined at the top
    const selectType = document.getElementById('select-type');
    const selectState = document.getElementById('select-state');
    const selectStatus = document.getElementById('select-status');

    function toggleClearSearchButton() {
        if (!btnClearSearch || !searchInput) return;
        btnClearSearch.style.display = searchInput.value ? 'block' : 'none';
    }

    if (btnClearSearch) {
        btnClearSearch.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                searchFilter = '';
                sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
                
                selectedFlightId = null;
                isFollowingAircraft = false;
                watchlistOnly = false;
                specialtyFilter = 'all';
                sortMode = 'status';
                if (nearMeActive) {
                    nearMeActive = false;
                    userLocation = null;
                    renderUserLocationOverlay(false);
                }
                if (prevSelectedAirportCode) {
                    setAirportMarkerSelected(prevSelectedAirportCode, false);
                    prevSelectedAirportCode = null;
                }
                selectedAirportCode = null;
                
                if (selectAirline) {
                    selectAirline.value = 'all';
                    airlineFilter = 'all';
                }
                if (selectType) {
                    selectType.value = 'all';
                    typeFilter = 'all';
                }
                if (selectState) {
                    selectState.value = 'all';
                    stateFilter = 'all';
                }
                if (selectStatus) {
                    selectStatus.value = 'all';
                    statusFilter = 'all';
                }
                
                savePreferences();
                updateWatchlistUI();
                updateAirportMarkersVisibility();
                drawAirportDestinationConnections();
                updateDashboard(getActiveRouteList());
                renderSearchSuggestions();
                toggleClearSearchButton();
                searchInput.focus();
            }
        });
    }

    let searchDebounceTimer = null;
    searchInput.addEventListener('input', (e) => {
        searchFilter = e.target.value;
        sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
        toggleClearSearchButton();
        if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
            savePreferences();
            updateDashboard(getActiveRouteList());
            renderSearchSuggestions();
        }, 120);
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-box')) {
            suggestionsDiv.style.display = 'none';
        }
    });

    // Single delegated click handler for search suggestions
    suggestionsDiv.addEventListener('click', (e) => {
        const item = e.target.closest('.suggestion-item');
        if (!item) return;

        const type = item.dataset.type;
        const id = item.dataset.id;
        const flights = getActiveRouteList();
        
        if (type === 'flight') {
            const f = flights.find(fl => fl.id === id);
            if (f) {
                searchInput.value = f.flightNo;
                searchFilter = f.flightNo;
            }
            selectFlight(id);
        } else if (type === 'airport') {
            searchInput.value = '';
            searchFilter = '';
            selectAirport(id);
        } else if (type === 'airline') {
            selectAirline.value = id;
            airlineFilter = id;
            searchInput.value = '';
            searchFilter = '';
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            updateDashboard(getActiveRouteList());
        }

        savePreferences();
        suggestionsDiv.style.display = 'none';
        suggestionsDiv.innerHTML = '';
        toggleClearSearchButton();
    });

    function renderSearchSuggestions() {
        const query = searchFilter.toLowerCase().trim();
        if (!query) {
            suggestionsDiv.style.display = 'none';
            suggestionsDiv.innerHTML = '';
            return;
        }

        const flights = getActiveRouteList();
        const suggestions = [];

        // 1. Matches Flight Numbers
        const matchFlights = flights.filter(f => {
            const flightNo = (f.flightNo || '').toLowerCase();
            const callsign = (f.callsign || '').toLowerCase();
            const registration = (f.registration || '').toLowerCase();
            const aircraftType = (f.aircraftType || '').toLowerCase();
            return flightNo.includes(query) || callsign.includes(query) || registration.includes(query) || aircraftType.includes(query);
        }).slice(0, 4);

        matchFlights.forEach(f => {
            suggestions.push({
                type: 'flight',
                id: f.id,
                label: `${f.flightNo} (${f.origin.code} ➔ ${f.dest.code})`,
                sub: `${f.airline} | ${f.aircraftType}`
            });
        });

        // 2. Matches Airports
        const matchAirports = Object.values(window.AIRPORTS).filter(ap => {
            const code = (ap.code || '').toLowerCase();
            const city = (ap.city || '').toLowerCase();
            const name = (ap.name || '').toLowerCase();
            return code.includes(query) || city.includes(query) || name.includes(query);
        }).slice(0, 3);

        matchAirports.forEach(ap => {
            suggestions.push({
                type: 'airport',
                id: ap.code,
                label: `${ap.city} Airport (${ap.code})`,
                sub: ap.name
            });
        });

        // 3. Matches Airlines
        const matchAirlines = Object.entries(window.AIRLINES).filter(([key, al]) => {
            const name = (al.name || '').toLowerCase();
            const code = (al.code || '').toLowerCase();
            const callsign = (al.callsign || '').toLowerCase();
            return name.includes(query) || code.includes(query) || callsign.includes(query);
        }).slice(0, 2);

        matchAirlines.forEach(([key, al]) => {
            suggestions.push({
                type: 'airline',
                id: key,
                label: al.name,
                sub: `${al.callsign} Flights`
            });
        });

        if (suggestions.length === 0) {
            suggestionsDiv.style.display = 'none';
            suggestionsDiv.innerHTML = '';
            return;
        }

        suggestionsDiv.style.display = 'flex';
        suggestionsDiv.innerHTML = suggestions.map(s => `
            <div class="suggestion-item" data-type="${escapeHtml(s.type)}" data-id="${escapeHtml(s.id)}" data-label="${escapeHtml(s.label)}">
                <div style="display: flex; flex-direction: column;">
                    <span style="font-weight: 600;">${escapeHtml(s.label)}</span>
                    <span style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(s.sub)}</span>
                </div>
                <span class="type-badge ${escapeHtml(s.type)}">${escapeHtml(s.type)}</span>
            </div>
        `).join('');
    }

    selectAirline.addEventListener('change', (e) => {
         airlineFilter = e.target.value;
         sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
         savePreferences();
         updateDashboard(getActiveRouteList());
     });
 
     selectType.addEventListener('change', (e) => {
         typeFilter = e.target.value;
         sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
         savePreferences();
         updateDashboard(getActiveRouteList());
     });
 
     selectState.addEventListener('change', (e) => {
         stateFilter = e.target.value;
         sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
         savePreferences();
         updateDashboard(getActiveRouteList());
     });

    selectStatus.addEventListener('change', (e) => {
        statusFilter = e.target.value;
        sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
        savePreferences();
        updateDashboard(getActiveRouteList());
    });

    // Counter Badge Clicks
    function updateCounterFilterBadgeHighlight() {
        const activeCard = document.getElementById('filter-active-card');
        const delayedCard = document.getElementById('filter-delayed-card');
        const landedCard = document.getElementById('filter-landed-card');
        const bookedCard = document.getElementById('filter-booked-card');

        if (activeCard) activeCard.classList.remove('active-filter');
        if (delayedCard) delayedCard.classList.remove('active-filter');
        if (landedCard) landedCard.classList.remove('active-filter');
        if (bookedCard) bookedCard.classList.remove('active-filter');

        if (statusFilter === 'airborne' && activeCard) activeCard.classList.add('active-filter');
        else if (statusFilter === 'delayed' && delayedCard) delayedCard.classList.add('active-filter');
        else if (statusFilter === 'landed' && landedCard) landedCard.classList.add('active-filter');
        else if (statusFilter === 'booked' && bookedCard) bookedCard.classList.add('active-filter');
    }

    function savePreferences() {
        safeStorage.setItem('pref_searchFilter', searchFilter);
        safeStorage.setItem('pref_airlineFilter', airlineFilter);
        safeStorage.setItem('pref_statusFilter', statusFilter);
        safeStorage.setItem('pref_stateFilter', stateFilter);
        safeStorage.setItem('pref_typeFilter', typeFilter);
        safeStorage.setItem('pref_hideInternational', String(hideInternational));
        safeStorage.setItem('pref_mobileOptimized', String(mobileOptimized));
        safeStorage.setItem('pref_weatherRadarActive', String(weatherRadarActive));
        safeStorage.setItem('pref_altitudeColorMode', String(altitudeColorMode));
        safeStorage.setItem('pref_useNauticalUnits', String(useNauticalUnits));
        safeStorage.setItem('pref_watchlistOnly', String(watchlistOnly));
        safeStorage.setItem('pref_alertsEnabled', String(alertsEnabled));
        safeStorage.setItem('pref_specialtyFilter', specialtyFilter);
        safeStorage.setItem('pref_sortMode', sortMode);
        safeStorage.setItem('pref_nearMeRadiusKm', String(nearMeRadiusKm));
    }

    function setWeatherRadarState(active) {
        const toggleBtn = document.getElementById('btn-toggle-weather');
        if (!toggleBtn) return;

        weatherRadarActive = Boolean(active);
        const reqId = ++weatherRadarRequestId;
        
        if (!weatherRadarActive) {
            if (weatherRadarLayer) {
                map.removeLayer(weatherRadarLayer);
                weatherRadarLayer = null;
            }
            toggleBtn.classList.remove('active');
            savePreferences();
        } else {
            toggleBtn.classList.add('active');
            savePreferences();
            fetchWithTimeout('https://api.rainviewer.com/public/weather-maps.json', {}, 8000)
                .then(res => {
                    if (!res.ok) throw new Error('RainViewer API error');
                    return res.json();
                })
                .then(data => {
                    if (reqId !== weatherRadarRequestId || !weatherRadarActive) {
                        // User disabled or re-toggled while fetching
                        return;
                    }
                    let latestFrame = null;
                    if (data.radar && data.radar.nowcast && data.radar.nowcast.length > 0) {
                        latestFrame = data.radar.nowcast[0].path;
                    } else if (data.radar && data.radar.past && data.radar.past.length > 0) {
                        latestFrame = data.radar.past[data.radar.past.length - 1].path;
                    }
                    
                    if (!latestFrame) {
                        console.error('No radar frame path found in RainViewer API response');
                        weatherRadarActive = false;
                        toggleBtn.classList.remove('active');
                        savePreferences();
                        return;
                    }

                    const tileUrl = `https://tilecache.rainviewer.com${latestFrame}/256/{z}/{x}/{y}/2/1_1.png`;
                    
                    if (weatherRadarLayer) {
                        map.removeLayer(weatherRadarLayer);
                    }
                    
                    weatherRadarLayer = L.tileLayer(tileUrl, {
                        attribution: 'Radar data &copy; <a href="https://www.rainviewer.com/">RainViewer</a>',
                        opacity: 0.55,
                        zIndex: 100,
                        maxNativeZoom: 7
                    }).addTo(map);
                })
                .catch(err => {
                    if (reqId !== weatherRadarRequestId) return;
                    console.error('Failed to load weather radar:', err);
                    weatherRadarActive = false;
                    toggleBtn.classList.remove('active');
                    savePreferences();
                    
                    // Show warning banner
                    const warningBanner = document.getElementById('warning-banner');
                    if (warningBanner) {
                        document.getElementById('warn-title').textContent = "Weather Feed Error";
                        document.getElementById('warn-desc').textContent = "Unable to fetch live weather radar data. Please retry.";
                        warningBanner.style.display = 'flex';
                    }
                });
        }
    }

    function toggleBadgeFilter(target) {
        statusFilter = statusFilter === target ? 'all' : target;
        sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
        selectStatus.value = statusFilter;
        savePreferences();
        updateDashboard(getActiveRouteList());
    }

    document.getElementById('filter-active-card').addEventListener('click', () => toggleBadgeFilter('airborne'));
    document.getElementById('filter-delayed-card').addEventListener('click', () => toggleBadgeFilter('delayed'));
    document.getElementById('filter-landed-card').addEventListener('click', () => toggleBadgeFilter('landed'));
    
    const bookedBtn = document.getElementById('filter-booked-card');
    if (bookedBtn) {
        bookedBtn.addEventListener('click', () => toggleBadgeFilter('booked'));
    }

    const btnShareTelemetry = document.getElementById('btn-share-telemetry');
    let shareResetTimer = null;
    if (btnShareTelemetry) {
        const SHARE_DEFAULT_HTML = '📋 Share';
        btnShareTelemetry.addEventListener('click', () => {
            if (!selectedFlightId) return;
            const flights = getActiveRouteList();
            const flight = flights.find(f => f.id === selectedFlightId);
            if (!flight) return;
            
            const speedKmh = Math.round(flight.currentSpeed * 1.852);
            let altSection = '';
            let speedSection = '';
            
            if (flight.currentAlt > 0) {
                altSection = `\nAltitude: ${flight.currentAlt.toLocaleString()} ft`;
            }
            if (flight.currentSpeed > 0) {
                speedSection = ` | Speed: ${flight.currentSpeed} kts (${speedKmh} km/h)`;
            }
            
            const text = `✈️ ${flight.flightNo} (${flight.origin.code} ➔ ${flight.dest.code}) | ${flight.airline}\nStatus: ${flight.status}${altSection}${speedSection}\nTracked live on AeroTrack Pro.`;

            const showCopiedFeedback = () => {
                if (shareResetTimer) clearTimeout(shareResetTimer);
                btnShareTelemetry.innerHTML = '✔ Copied!';
                btnShareTelemetry.style.color = 'var(--emerald)';
                btnShareTelemetry.style.borderColor = 'rgba(16, 185, 129, 0.4)';
                btnShareTelemetry.style.background = 'rgba(16, 185, 129, 0.1)';
                
                shareResetTimer = setTimeout(() => {
                    btnShareTelemetry.innerHTML = SHARE_DEFAULT_HTML;
                    btnShareTelemetry.style.color = '';
                    btnShareTelemetry.style.borderColor = '';
                    btnShareTelemetry.style.background = '';
                    shareResetTimer = null;
                }, 2000);
            };

            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(text).then(showCopiedFeedback).catch(err => {
                    console.error('Failed to copy text: ', err);
                });
            } else {
                try {
                    const ta = document.createElement('textarea');
                    ta.value = text;
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                    showCopiedFeedback();
                } catch (err) {
                    console.error('Fallback copy failed: ', err);
                }
            }
        });
    }

    document.getElementById('btn-close-drawer').addEventListener('click', () => {
        selectedFlightId = null;
        isFollowingAircraft = false;
        const btnFollow = document.getElementById('btn-follow-flight');
        if (btnFollow) {
            btnFollow.classList.remove('following');
            btnFollow.innerHTML = '🎯 Follow';
        }
        updateDashboard(getActiveRouteList());
    });

    const btnPinFlight = document.getElementById('btn-pin-flight');
    if (btnPinFlight) {
        btnPinFlight.addEventListener('click', () => {
            if (!selectedFlightId) return;
            const f = getActiveRouteList().find(item => item.id === selectedFlightId);
            if (!f) return;
            togglePinFlight(f.flightNo, f);
        });
    }

    const btnFollow = document.getElementById('btn-follow-flight');
    if (btnFollow) {
        btnFollow.addEventListener('click', () => {
            if (!selectedFlightId) return;
            isFollowingAircraft = !isFollowingAircraft;
            if (isFollowingAircraft) {
                btnFollow.classList.add('following');
                btnFollow.innerHTML = '🎯 Following';
                const f = getActiveRouteList().find(item => item.id === selectedFlightId);
                if (f && f.currentLat && f.currentLon) {
                    panMapToFlight(f, true);
                }
            } else {
                btnFollow.classList.remove('following');
                btnFollow.innerHTML = '🎯 Follow';
            }
        });
    }

    map.on('dragstart', () => {
        if (isFollowingAircraft) {
            isFollowingAircraft = false;
            const btnFollow = document.getElementById('btn-follow-flight');
            if (btnFollow) {
                btnFollow.classList.remove('following');
                btnFollow.innerHTML = '🎯 Follow';
            }
        }
    });

    // Lightbox modal event handlers for aircraft photos
    const photoContainer = document.getElementById('telemetry-photo-container');
    const photoLightbox = document.getElementById('photo-lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const btnCloseLightbox = document.getElementById('btn-close-lightbox');

    if (photoContainer && photoLightbox) {
        photoContainer.addEventListener('click', () => {
            const photoImg = document.getElementById('telemetry-photo-img');
            const photoTitle = document.getElementById('telemetry-photo-title');
            if (photoImg && photoImg.src && photoImg.src.startsWith('http')) {
                lightboxImg.src = photoImg.src;
                lightboxCaption.textContent = photoTitle ? photoTitle.textContent : 'Aircraft Photo';
                photoLightbox.style.display = 'flex';
            }
        });
    }

    if (photoLightbox) {
        const closeLightbox = () => { photoLightbox.style.display = 'none'; };
        if (btnCloseLightbox) btnCloseLightbox.addEventListener('click', closeLightbox);
        photoLightbox.addEventListener('click', (e) => {
            if (e.target === photoLightbox || (e.target && e.target.classList.contains('lightbox-backdrop'))) {
                closeLightbox();
            }
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && photoLightbox.style.display === 'flex') {
                closeLightbox();
            }
        });
    }

    // Interactive Metric Card Unit Toggles (Speed & Distance)
    const metricSpeedCard = document.getElementById('metric-speed-card');
    const metricDistCard = document.getElementById('metric-dist-card');

    const toggleMetricUnits = () => {
        useNauticalUnits = !useNauticalUnits;
        savePreferences();
        updateNearMeUI();
        updateTelemetryDrawer(getActiveRouteList());
        updateSidebar(getActiveRouteList());
    };

    if (metricSpeedCard) metricSpeedCard.addEventListener('click', toggleMetricUnits);
    if (metricDistCard) metricDistCard.addEventListener('click', toggleMetricUnits);

    // Live 1-second interval ticker for ETA countdown clock
    setInterval(() => {
        if (document.hidden || !selectedFlightId) return;
        const etaCountdownEl = document.getElementById('telemetry-eta-countdown');
        if (!etaCountdownEl) return;
        const flight = liveFlights.find(f => f.id === selectedFlightId) || userFlights.find(f => f.id === selectedFlightId) || getActiveRouteList().find(f => f.id === selectedFlightId);
        if (!flight) return;

        if (flight.status === 'Landed') {
            etaCountdownEl.textContent = '🏁 Arrived';
            etaCountdownEl.className = 'eta-countdown-badge text-emerald';
            return;
        }

        const adjustedArrTime = new Date(flight.arrivalTime).getTime() + ((flight.delayMinutes || 0) * 60 * 1000);
        const remainingMs = adjustedArrTime - Date.now();
        if (Number.isNaN(remainingMs)) {
            etaCountdownEl.textContent = '⏳ ETA: --';
            etaCountdownEl.className = 'eta-countdown-badge';
        } else if (remainingMs <= 0) {
            etaCountdownEl.textContent = '⏳ Approaching Runway';
            etaCountdownEl.className = 'eta-countdown-badge text-cyan';
        } else {
            etaCountdownEl.textContent = `⏳ ETA: ${formatCountdown(remainingMs)}`;
            etaCountdownEl.className = 'eta-countdown-badge';
        }
    }, 1000);

    document.getElementById('btn-clear-airport-filter').addEventListener('click', () => {
        selectAirport(selectedAirportCode);
    });

    const btnFidsDeps = document.getElementById('btn-fids-departures');
    const btnFidsArrs = document.getElementById('btn-fids-arrivals');

    if (btnFidsDeps && btnFidsArrs) {
        btnFidsDeps.addEventListener('click', () => {
            if (selectedAirportFidsTab === 'departures') return;
            selectedAirportFidsTab = 'departures';
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            btnFidsDeps.classList.add('active');
            btnFidsArrs.classList.remove('active');
            updateDashboard(getActiveRouteList());
            drawAirportDestinationConnections();
        });

        btnFidsArrs.addEventListener('click', () => {
            if (selectedAirportFidsTab === 'arrivals') return;
            selectedAirportFidsTab = 'arrivals';
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            btnFidsArrs.classList.add('active');
            btnFidsDeps.classList.remove('active');
            updateDashboard(getActiveRouteList());
            drawAirportDestinationConnections();
        });
    }

    document.getElementById('btn-toggle-intl').addEventListener('click', () => {
        hideInternational = !hideInternational;
        sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
        savePreferences();
        const toggleBtn = document.getElementById('btn-toggle-intl');
        if (hideInternational) {
            toggleBtn.classList.add('active');
            toggleBtn.innerHTML = '<span>🌏 Show Intl</span>';
        } else {
            toggleBtn.classList.remove('active');
            toggleBtn.innerHTML = '<span>🌏 Hide Intl</span>';
        }
        updateDashboard(getActiveRouteList());
    });

    document.getElementById('btn-toggle-optimize').addEventListener('click', () => {
        mobileOptimized = !mobileOptimized;
        savePreferences();
        const toggleBtn = document.getElementById('btn-toggle-optimize');
        if (mobileOptimized) {
            toggleBtn.classList.add('active');
            document.body.classList.add('mobile-optimized');
        } else {
            toggleBtn.classList.remove('active');
            document.body.classList.remove('mobile-optimized');
        }
        updateAirportMarkersVisibility();
        updateDashboard(getActiveRouteList());
        drawAirportDestinationConnections();
    });

    const btnToggleWatchlist = document.getElementById('btn-toggle-watchlist');
    if (btnToggleWatchlist) {
        btnToggleWatchlist.addEventListener('click', () => {
            watchlistOnly = !watchlistOnly;
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            savePreferences();
            updateWatchlistUI();
            updateDashboard(getActiveRouteList());
        });
    }

    const btnToggleAlerts = document.getElementById('btn-toggle-alerts');
    if (btnToggleAlerts) {
        btnToggleAlerts.addEventListener('click', () => {
            if (!alertsEnabled) {
                if (typeof Notification === 'undefined') {
                    showWatchlistToast('🔔 In-App Alerts Active', 'Browser push notifications are not supported on this device, but in-app milestone banners remain active.', 'cyan');
                    return;
                }
                if (Notification.permission === 'granted') {
                    alertsEnabled = true;
                    savePreferences();
                    updateWatchlistUI();
                    showWatchlistToast('🔔 Push Alerts Enabled', 'You will receive browser alerts when pinned flights take off, descend, delay, or land.', 'emerald');
                } else if (Notification.permission === 'denied') {
                    showWatchlistToast('🔕 Notifications Blocked', 'Please allow notifications in browser site settings to receive background push alerts.', 'rose');
                } else {
                    Notification.requestPermission().then(perm => {
                        if (perm === 'granted') {
                            alertsEnabled = true;
                            savePreferences();
                            updateWatchlistUI();
                            showWatchlistToast('🔔 Push Alerts Enabled', 'Browser notifications active for pinned flights.', 'emerald');
                        } else {
                            alertsEnabled = false;
                            savePreferences();
                            updateWatchlistUI();
                        }
                    });
                }
            } else {
                alertsEnabled = false;
                savePreferences();
                updateWatchlistUI();
                showWatchlistToast('🔕 Push Alerts Paused', 'In-app milestone toasts will still appear while AeroTrack Pro is open.', 'amber');
            }
        });
    }

    const btnClearWatchlist = document.getElementById('btn-clear-watchlist');
    if (btnClearWatchlist) {
        btnClearWatchlist.addEventListener('click', () => {
            pinnedFlights.clear();
            pinnedFlightStates.clear();
            watchlistOnly = false;
            savePinnedFlights();
            savePreferences();
            updateWatchlistUI();
            updateDashboard(getActiveRouteList());
            showWatchlistToast('☆ Watchlist Cleared', 'All pinned flights have been removed.', 'amber');
        });
    }

    const specialtyChipsRow = document.getElementById('specialty-chips-row');
    if (specialtyChipsRow) {
        specialtyChipsRow.addEventListener('click', (e) => {
            const chip = e.target.closest('.specialty-chip');
            if (!chip || !chip.dataset.specialty) return;
            const target = chip.dataset.specialty;
            specialtyFilter = (specialtyFilter === target) ? 'all' : target;
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            savePreferences();
            updateDashboard(getActiveRouteList());
        });
    }

    const btnLocateEmergency = document.getElementById('btn-locate-emergency');
    if (btnLocateEmergency) {
        btnLocateEmergency.addEventListener('click', () => {
            if (!activeEmergencyFlightId) return;
            // Ensure active filters don't hide the emergency aircraft
            watchlistOnly = false;
            specialtyFilter = 'all';
            nearMeActive = false;
            renderUserLocationOverlay(false);
            searchFilter = '';
            airlineFilter = 'all';
            typeFilter = 'all';
            stateFilter = 'all';
            statusFilter = 'all';
            if (searchInput) searchInput.value = '';
            if (selectAirline) selectAirline.value = 'all';
            if (selectType) selectType.value = 'all';
            if (selectState) selectState.value = 'all';
            if (selectStatus) selectStatus.value = 'all';
            toggleClearSearchButton();
            updateWatchlistUI();
            updateNearMeUI();
            savePreferences();
            selectFlight(activeEmergencyFlightId);
        });
    }

    // Overhead / Near Me Spotter & Sidebar Sort Event Listeners (v8.6)
    const btnNearMe = document.getElementById('btn-near-me');
    if (btnNearMe) {
        btnNearMe.addEventListener('click', () => {
            if (nearMeActive) {
                clearNearMeMode();
            } else {
                activateNearMeMode(true);
            }
        });
    }

    const btnCloseNearMe = document.getElementById('btn-close-near-me');
    if (btnCloseNearMe) {
        btnCloseNearMe.addEventListener('click', clearNearMeMode);
    }

    const nearMeRadiusPills = document.getElementById('near-me-radius-pills');
    if (nearMeRadiusPills) {
        nearMeRadiusPills.addEventListener('click', (e) => {
            const pill = e.target.closest('.radius-pill');
            if (!pill || pill.dataset.radius === undefined) return;
            const newRad = parseInt(pill.dataset.radius, 10);
            if (Number.isNaN(newRad) || newRad === nearMeRadiusKm) return;
            nearMeRadiusKm = newRad;
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            renderUserLocationOverlay(true);
            savePreferences();
            updateDashboard(getActiveRouteList());
        });
    }

    const selectSort = document.getElementById('select-sort');
    if (selectSort) {
        selectSort.value = sortMode;
        selectSort.addEventListener('change', (e) => {
            const chosen = e.target.value;
            if (chosen === 'distance' && !userLocation) {
                activateNearMeMode(true);
                return;
            }
            sortMode = chosen;
            sidebarDisplayLimit = SIDEBAR_PAGE_SIZE;
            savePreferences();
            updateDashboard(getActiveRouteList());
        });
    }

    document.getElementById('btn-toggle-weather').addEventListener('click', () => {
        setWeatherRadarState(!weatherRadarActive);
    });

    // 13. System Warnings & Theme Toggles
    const warningBanner = document.getElementById('warning-banner');
    document.getElementById('btn-close-warning').addEventListener('click', () => {
        warningBanner.style.display = 'none';
    });

    // Theme Toggle Handler
    const themeBtn = document.getElementById('btn-theme-toggle');
    themeBtn.addEventListener('click', () => {
        const isLight = document.body.classList.toggle('light-mode');
        themeBtn.textContent = isLight ? '☀️' : '🌙';
        safeStorage.setItem('theme', isLight ? 'light' : 'dark');
        syncThemeColorMeta(isLight);
    });

    // 14. Live Radar Network requests
    function tickUserFlights() {
        const now = Date.now();
        userFlights.forEach(f => {
            const adjustedDepTime = f.departureTime.getTime() + ((f.delayMinutes || 0) * 60 * 1000);
            const adjustedArrTime = f.arrivalTime.getTime() + ((f.delayMinutes || 0) * 60 * 1000);
            const totalDuration = adjustedArrTime - adjustedDepTime;

            let flightTimeElapsed = now - adjustedDepTime;

            if (now >= adjustedDepTime && now < adjustedArrTime && totalDuration > 0) {
                f.progress = flightTimeElapsed / totalDuration;
                f.status = "En Route";

                const pos = simulator.interpolatePosition(
                    f.origin.lat, f.origin.lon,
                    f.dest.lat, f.dest.lon,
                    f.progress
                );

                if (pos.lat !== f.currentLat || pos.lon !== f.currentLon) {
                    f.currentHeading = simulator.getBearing(f.currentLat, f.currentLon, pos.lat, pos.lon);
                }

                f.currentLat = pos.lat;
                f.currentLon = pos.lon;
                simulator.simulatePhysics(f);

                if (f.history.length === 0 ||
                    simulator.getGreatCircleDistance(f.currentLat, f.currentLon, f.history[f.history.length - 1][0], f.history[f.history.length - 1][1]) > 30) {
                    f.history.push([f.currentLat, f.currentLon]);
                    if (f.history.length > 50) f.history.shift();
                }
            } else if (now >= adjustedArrTime) {
                f.progress = 1;
                f.currentLat = f.dest.lat;
                f.currentLon = f.dest.lon;
                f.currentAlt = 0;
                f.currentSpeed = 0;
                f.verticalRate = 0;
                f.status = "Landed";
            }
        });
    }

    function parseFR24RawFeed(raw) {
        if (!raw) return [];
        const flights = [];
        const now = Date.now();

        Object.keys(raw).forEach(key => {
            if (key === 'full_count' || key === 'version' || key === 'stats') return;
            const fArr = raw[key];
            if (!Array.isArray(fArr) || fArr.length < 17) return;

            try {
                const safeStr = (v) => (v === null || v === undefined ? '' : String(v)).trim();
                const callsign = safeStr(fArr[16]);
                let flightNo = safeStr(fArr[13]) || callsign;
                if (!flightNo) return;

                // Convert to IATA format if it is ICAO
                if (window.AIRLINES) {
                    const match = flightNo.match(/^([A-Z]{3})(\d{1,4}[A-Z]?)$/i);
                    if (match) {
                        const icaoPrefix = match[1].toUpperCase();
                        const numPart = match[2];
                        if (window.AIRLINES[icaoPrefix]) {
                            flightNo = window.AIRLINES[icaoPrefix].code + numPart;
                        }
                    }
                }

                if (fArr[1] === null || fArr[1] === undefined || fArr[2] === null || fArr[2] === undefined) return;
                const lat = Number(fArr[1]);
                const lon = Number(fArr[2]);
                if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

                const rawAirlineCode = safeStr(fArr[18]).toUpperCase();
                let airlineName = "Charter / Cargo / General Aviation";
                let airlineColor = "#6b7280";
                let isLight = true;

                let matchedKey = null;
                if (rawAirlineCode && window.AIRLINES[rawAirlineCode]) {
                    matchedKey = rawAirlineCode;
                } else {
                    const callsignPrefix = callsign.slice(0, 3).toUpperCase();
                    if (window.AIRLINES[callsignPrefix]) {
                        matchedKey = callsignPrefix;
                    } else {
                        const iataPrefix = flightNo.slice(0, 2).toUpperCase();
                        if (IATA_TO_AIRLINE_KEY.has(iataPrefix)) {
                            matchedKey = IATA_TO_AIRLINE_KEY.get(iataPrefix);
                        }
                    }
                }
                if (matchedKey && window.AIRLINES[matchedKey]) {
                    const al = window.AIRLINES[matchedKey];
                    airlineName = al.name;
                    airlineColor = al.color;
                    isLight = al.textLight;
                }
                const airlineCode = matchedKey || rawAirlineCode;

                const originCode = safeStr(fArr[11]);
                const destCode = safeStr(fArr[12]);

                let origin = window.AIRPORTS[originCode] ? window.AIRPORTS[originCode] : {
                    code: originCode || 'UNK',
                    name: originCode ? `${originCode} Airport` : 'Unknown Origin',
                    city: originCode || 'Unknown',
                    state: 'INTL',
                    lat: null,
                    lon: null
                };

                let dest = window.AIRPORTS[destCode] ? window.AIRPORTS[destCode] : {
                    code: destCode || 'UNK',
                    name: destCode ? `${destCode} Airport` : 'Unknown Destination',
                    city: destCode || 'Unknown',
                    state: 'INTL',
                    lat: null,
                    lon: null
                };

                let distanceKm = 0;
                let progress = 0.5;
                let departureTime = new Date(now - 30 * 60 * 1000);
                let arrivalTime = new Date(now + 30 * 60 * 1000);
                let delayMinutes = 0;

                if (origin.lat !== null && dest.lat !== null) {
                    distanceKm = simulator.getGreatCircleDistance(origin.lat, origin.lon, dest.lat, dest.lon);
                    const distFromOrigin = simulator.getGreatCircleDistance(origin.lat, origin.lon, lat, lon);
                    progress = distanceKm > 0 ? distFromOrigin / distanceKm : 0.5;
                    progress = Math.min(0.99, Math.max(0.01, progress));

                    const speedKmh = (Number(fArr[5]) || 400) * 1.852;
                    const remainingDist = simulator.getGreatCircleDistance(lat, lon, dest.lat, dest.lon);
                    const remainingMs = speedKmh > 50 ? (remainingDist / speedKmh) * 3600 * 1000 : 30 * 60 * 1000;
                    const elapsedMs = remainingMs * (progress / (1 - progress));
                    departureTime = new Date(now - elapsedMs);
                    arrivalTime = new Date(now + remainingMs);
                }

                const altFt = Number(fArr[4]) || 0;
                const onGround = !!fArr[14] || altFt < 200;
                const vrate = Number(fArr[15]) || 0;

                let status = "En Route";
                if (onGround) {
                    let isAtOrigin = false;
                    if (origin.lat !== null && origin.lon !== null) {
                        const distFromOrigin = simulator.getGreatCircleDistance(origin.lat, origin.lon, lat, lon);
                        if (distFromOrigin < 4) {
                            isAtOrigin = true;
                        }
                    }
                    
                    if (isAtOrigin) {
                        progress = 0;
                        const hourEpoch = Math.floor(now / (60 * 60 * 1000));
                        const uRand = deterministicUnitRand(`${flightNo}-${key}-${hourEpoch}`);
                        if (uRand < 0.15) {
                            status = "Delayed";
                            delayMinutes = Math.floor((uRand / 0.15) * 40) + 10;
                        } else if (uRand < 0.40) {
                            status = "Boarding";
                        } else {
                            status = "Scheduled";
                        }
                        
                        departureTime = new Date(now + 10 * 60 * 1000);
                        arrivalTime = new Date(departureTime.getTime() + (distanceKm > 0 ? (distanceKm / 750) * 3600 * 1000 : 60 * 60 * 1000));
                    } else {
                        status = "Landed";
                        progress = 1;
                    }
                } else if (vrate < -600 && progress > 0.88) {
                    status = "Descending";
                } else if (vrate > 600 && progress < 0.15) {
                    status = "Climbing";
                }

                const hex = safeStr(fArr[0]).toUpperCase();
                const rawSquawk = safeStr(fArr[6]);
                const squawk = (rawSquawk && rawSquawk !== '0000') ? rawSquawk : '';
                const durationMs = Math.max(0, Math.round(arrivalTime.getTime() - departureTime.getTime()));

                flights.push({
                    id: `LIVE-${flightNo}-${key}`,
                    flightNo: flightNo,
                    callsign: callsign,
                    hex: hex,
                    airline: airlineName,
                    airlineCode: airlineCode,
                    airlineColor: airlineColor,
                    airlineTextLight: isLight,
                    aircraftType: safeStr(fArr[8]) || 'Unknown',
                    registration: safeStr(fArr[9]),
                    maxAltitude: 41000,
                    maxSpeed: 520,
                    origin: origin,
                    dest: dest,
                    distanceKm: Math.round(distanceKm),
                    durationMs: durationMs,
                    departureTime: departureTime,
                    arrivalTime: arrivalTime,
                    status: status,
                    delayMinutes: delayMinutes,
                    progress: progress,
                    currentLat: lat,
                    currentLon: lon,
                    currentAlt: altFt,
                    currentSpeed: Number(fArr[5]) || 0,
                    currentHeading: Number(fArr[3]) || 0,
                    verticalRate: vrate,
                    squawk: squawk,
                    history: [],
                    isLive: true
                });
            } catch (flightErr) {
                // Skip any malformed FR24 record without breaking the entire feed
            }
        });
        
        return flights;
    }

    function updateLiveIndicator(text, type) {
        const indicator = document.getElementById('live-indicator');
        if (!indicator) return;
        
        let dotColor = 'var(--cyan)';
        let badgeBorder = 'rgba(6, 182, 212, 0.3)';
        let badgeBg = 'rgba(6, 182, 212, 0.05)';
        let textColor = 'var(--cyan)';
        let isFetchingClass = '';
        
        if (type === 'error') {
            dotColor = 'var(--rose)';
            badgeBorder = 'rgba(244, 63, 94, 0.3)';
            badgeBg = 'rgba(244, 63, 94, 0.1)';
            textColor = 'var(--rose)';
        } else if (type === 'offline') {
            dotColor = 'var(--text-muted)';
            badgeBorder = 'rgba(148, 163, 184, 0.2)';
            badgeBg = 'rgba(148, 163, 184, 0.05)';
            textColor = 'var(--text-muted)';
        } else if (type === 'connecting') {
            dotColor = 'var(--amber)';
            badgeBorder = 'rgba(245, 158, 11, 0.3)';
            badgeBg = 'rgba(245, 158, 11, 0.1)';
            textColor = 'var(--amber)';
            isFetchingClass = 'fetching';
        }
        
        indicator.innerHTML = `
            <span class="live-dot ${isFetchingClass}" style="background: ${dotColor}"></span>
            <span style="color: ${textColor}; font-weight: 700;">${escapeHtml(text)}</span>
        `;
        indicator.style.borderColor = badgeBorder;
        indicator.style.background = badgeBg;
    }

    function activateSimulationFallback(errMessage) {
        console.warn(`Connection to live feed server lost. Reason: ${errMessage}`);
        fetchFailCount++;
        
        if (lastLiveFetch === 0) {
            updateLiveIndicator("Connecting...", "connecting");
        } else {
            updateLiveIndicator("Offline / Retrying", "error");
        }

        const warningBanner = document.getElementById('warning-banner');
        if (warningBanner) {
            if (lastLiveFetch > 0) {
                document.getElementById('warn-title').textContent = "Network Interruption";
                document.getElementById('warn-desc').textContent = "Live flight data feed offline. Retrying connections...";
                warningBanner.style.display = 'flex';
            } else if (fetchFailCount >= 3) {
                document.getElementById('warn-title').textContent = "Server Cold Start";
                document.getElementById('warn-desc').textContent = "Waking up server backend (takes up to 50 seconds on cold start). Retrying...";
                warningBanner.style.display = 'flex';
            }
        }
    }

    function fetchLiveFlights() {
        if (isFetchingLive) return;
        isFetchingLive = true;

        const bounds = '-10,-45,110,155';
        const fr24Url = `https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=${bounds}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=1&air=1&vehicles=1&estimated=1&maxage=14400&gliders=1&stats=1`;

        if (lastLiveFetch === 0) {
            updateLiveIndicator(fetchFailCount > 0 ? "Waking up..." : "Connecting...", "connecting");
        }

        fetchWithTimeout('/api/live-flights', {}, 20000)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (data.success && !data.fallback) {
                    processFetchedData(data.flights);
                } else {
                    throw new Error("Local fallback trigger");
                }
            })
            .catch(() => {
                fetchWithTimeout(`https://corsproxy.io/?url=${encodeURIComponent(fr24Url)}`, {}, 8000)
                    .then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    })
                    .then(data => {
                        const parsed = parseFR24RawFeed(data);
                        processFetchedData(parsed);
                    })
                    .catch(() => {
                        fetchWithTimeout(`https://api.allorigins.win/raw?url=${encodeURIComponent(fr24Url)}`, {}, 8000)
                            .then(res => {
                                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                                return res.json();
                            })
                            .then(data => {
                                const parsed = parseFR24RawFeed(data);
                                processFetchedData(parsed);
                            })
                            .catch(err => {
                                isFetchingLive = false;
                                activateSimulationFallback(err.message);
                            });
                    });
            });
    }

    function processFetchedData(flights) {
        isFetchingLive = false;
        
        if (!flights || flights.length === 0) {
            console.warn("Received empty flight list. Retaining existing flight markers.");
            activateSimulationFallback("Empty flight list received from proxy.");
            return;
        }

        fetchFailCount = 0;
        const warningBanner = document.getElementById('warning-banner');
        if (warningBanner) {
            warningBanner.style.display = 'none';
        }

        lastLiveFetch = Date.now();

        updateLiveIndicator("Live Radar", "success");

        // Accumulate history for live flights from the previous liveFlights array
        const prevLiveMap = {};
        liveFlights.forEach(f => {
            prevLiveMap[f.id] = f;
        });

        flights.forEach(f => {
            const prev = prevLiveMap[f.id];
            if (prev) {
                f.history = prev.history || [];
                const lastPos = f.history[f.history.length - 1];
                if (!lastPos || simulator.getGreatCircleDistance(f.currentLat, f.currentLon, lastPos[0], lastPos[1]) > 5) {
                    f.history.push([f.currentLat, f.currentLon]);
                    if (f.history.length > 80) f.history.shift();
                }
            } else {
                f.history = [[f.currentLat, f.currentLon]];
            }
        });

        const activeLiveIds = new Set(flights.map(f => f.flightNo));
        userFlights = userFlights.filter(uf => !activeLiveIds.has(uf.flightNo));

        liveFlights = flights;

        try {
            evaluateWatchlistAlerts(flights);
        } catch (e) {
            console.warn('Watchlist alert check error:', e);
        }
        tickUserFlights();
        updateDashboard(getActiveRouteList());
    }

    // 15. Setup Event Intervals (pause polling while tab is hidden, avoid needless 1s full DOM rebuilds)
    setInterval(() => {
        if (document.hidden) return;
        const now = Date.now();
        if (now - lastLiveFetch >= 10000) {
            fetchLiveFlights();
        } else if (userFlights.length > 0) {
            tickUserFlights();
            updateDashboard(getActiveRouteList());
        }
    }, 1000);

    // Immediately sync radar when user returns to a backgrounded tab
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && Date.now() - lastLiveFetch >= 10000) {
            fetchLiveFlights();
        }
    });

    // 16. Mobile Sidebar Toggle listeners
    const sidebar = document.querySelector('.dashboard-sidebar');
    const sidebarToggleBtn = document.getElementById('btn-sidebar-toggle');

    if (sidebarToggleBtn && sidebar) {
        sidebarToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = sidebar.classList.toggle('sidebar-open');
            sidebarToggleBtn.classList.toggle('sidebar-open');
            sidebarToggleBtn.innerHTML = isOpen ? '✕' : '📋';
            setTimeout(() => map.invalidateSize(), 350);
        });

        // Close sidebar when clicking outside on mobile
        document.addEventListener('click', (e) => {
            if (window.innerWidth <= 900 && sidebar.classList.contains('sidebar-open')) {
                if (!e.target.closest('.dashboard-sidebar') && !e.target.closest('#btn-sidebar-toggle')) {
                    sidebar.classList.remove('sidebar-open');
                    sidebarToggleBtn.classList.remove('sidebar-open');
                    sidebarToggleBtn.innerHTML = '📋';
                    setTimeout(() => map.invalidateSize(), 350);
                }
            }
        });
    }

    // Window resize observer to prevent map layout gaps (debounced via rAF)
    window.addEventListener('resize', scheduleMapResize);

    // 17. Load and Apply Persisted Preferences
    if (searchInput) {
        searchInput.value = searchFilter;
        toggleClearSearchButton();
    }
    if (selectAirline) selectAirline.value = airlineFilter;
    if (selectType) selectType.value = typeFilter;
    if (selectState) selectState.value = stateFilter;
    if (selectStatus) selectStatus.value = statusFilter;

    if (hideInternational) {
        const toggleBtn = document.getElementById('btn-toggle-intl');
        if (toggleBtn) {
            toggleBtn.classList.add('active');
            toggleBtn.innerHTML = '<span>🌏 Show Intl</span>';
        }
    }
    if (mobileOptimized) {
        const toggleBtn = document.getElementById('btn-toggle-optimize');
        if (toggleBtn) {
            toggleBtn.classList.add('active');
            document.body.classList.add('mobile-optimized');
        }
    }
    // Set active map theme button
    const btnRoad = document.getElementById('btn-theme-roadmap');
    const btnDark = document.getElementById('btn-theme-dark');
    const btnSat = document.getElementById('btn-theme-satellite');
    
    if (btnRoad && btnDark && btnSat) {
        btnRoad.classList.remove('active');
        btnDark.classList.remove('active');
        btnSat.classList.remove('active');
        
        if (activeMapTheme === 'roadmap') btnRoad.classList.add('active');
        else if (activeMapTheme === 'dark') btnDark.classList.add('active');
        else if (activeMapTheme === 'satellite') btnSat.classList.add('active');

        btnRoad.addEventListener('click', () => changeMapTheme('roadmap'));
        btnDark.addEventListener('click', () => changeMapTheme('dark'));
        btnSat.addEventListener('click', () => changeMapTheme('satellite'));
    }

    // Set altitude color mode button
    const btnAltMode = document.getElementById('btn-altitude-color-mode');
    if (btnAltMode) {
        if (altitudeColorMode) btnAltMode.classList.add('active');
        btnAltMode.addEventListener('click', () => {
            altitudeColorMode = !altitudeColorMode;
            savePreferences();
            btnAltMode.classList.toggle('active', altitudeColorMode);
            // Invalidate plane marker color cache to force re-coloring
            Object.values(planeMarkers).forEach(m => { m._lastColor = null; });
            updateMapLayers(getActiveRouteList());
        });
    }

    if (weatherRadarActive) {
        setWeatherRadarState(true);
    }

    updateWatchlistUI();
    updateSpecialtyChipsUI([]);
    updateNearMeUI();
    fetchLiveFlights();
});
