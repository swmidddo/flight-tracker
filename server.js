const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const PORT = process.env.PORT || 8080;

// Load static databases (supported via module.exports in these files)
let AIRPORTS = null;
let AIRLINES = null;
let getAircraftSpecs = null;
const IATA_TO_AIRLINE_KEY = new Map();
let AIRLINE_KEYS = [];

try {
    AIRPORTS = require('./airports.js');
    AIRLINES = require('./airlines.js');
    const specsModule = require('./aircraft_specs.js');
    getAircraftSpecs = specsModule.getAircraftSpecs;

    if (AIRLINES) {
        AIRLINE_KEYS = Object.keys(AIRLINES);
        AIRLINE_KEYS.forEach(icao => {
            const code = AIRLINES[icao] && AIRLINES[icao].code;
            if (code && !IATA_TO_AIRLINE_KEY.has(code)) {
                IATA_TO_AIRLINE_KEY.set(code, icao);
            }
        });
    }
} catch (e) {
    console.log("Error loading static databases in server.js:", e.message);
}

// Cache flight radar requests to avoid rate limits
let fr24Cache = {
    data: null,
    timestamp: 0
};
let inFlightFr24Promise = null;
const CACHE_TTL_MS = 5000; // 5 seconds cache

// In-memory cache for on-demand aircraft & route enrichment (24 hours TTL)
const aircraftDetailsCache = new Map();
const inFlightDetailsPromises = new Map();
const AIRCRAFT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.json', '.svg']);

function sendJsonResponse(req, res, payload, statusCode = 200) {
    const jsonStr = JSON.stringify(payload);
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache'
    };

    if (jsonStr.length > 1024 && acceptEncoding.includes('gzip')) {
        zlib.gzip(Buffer.from(jsonStr, 'utf8'), (err, compressed) => {
            if (res.writableEnded || res.finished) return;
            if (err) {
                res.writeHead(statusCode, headers);
                res.end(jsonStr);
                return;
            }
            headers['Content-Encoding'] = 'gzip';
            headers['Vary'] = 'Accept-Encoding';
            res.writeHead(statusCode, headers);
            res.end(compressed);
        });
    } else {
        res.writeHead(statusCode, headers);
        res.end(jsonStr);
    }
}

// Deterministic pseudo-random helper [0, 1) from a string seed
function deterministicUnitRand(seedStr) {
    let hash = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
        hash ^= seedStr.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) % 10000) / 10000;
}

// Math utility to calculate Great-Circle distance
function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

// Math utility to calculate bearing
function getBearing(lat1, lon1, lat2, lon2) {
    const rLat1 = lat1 * Math.PI / 180;
    const rLat2 = lat2 * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const y = Math.sin(dLon) * Math.cos(rLat2);
    const x = Math.cos(rLat1) * Math.sin(rLat2) -
              Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// Fetch states from FlightRadar24
function fetchFlightRadar24Data() {
    return new Promise((resolve, reject) => {
        let settled = false;
        const doneResolve = (val) => { if (!settled) { settled = true; resolve(val); } };
        const doneReject = (err) => { if (!settled) { settled = true; reject(err); } };

        // Australian boundary: lamin=-45, lamax=-10, lomin=110, lomax=155
        const bounds = '-10,-45,110,155';
        const url = `https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=${bounds}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=1&air=1&vehicles=1&estimated=1&maxage=14400&gliders=1&stats=1`;
        
        const options = {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/javascript, */*; q=0.01',
                'Origin': 'https://www.flightradar24.com',
                'Referer': 'https://www.flightradar24.com/'
            },
            timeout: 5000
        };

        https.get(url, options, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                doneReject(new Error(`FlightRadar24 API returned status code ${res.statusCode}`));
                return;
            }
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    doneResolve(JSON.parse(data));
                } catch (e) {
                    doneReject(new Error("Failed to parse FlightRadar24 JSON"));
                }
            });
            res.on('error', (err) => doneReject(err));
        }).on('error', (err) => {
            doneReject(err);
        }).on('timeout', function() {
            this.destroy();
            doneReject(new Error("FlightRadar24 request timed out"));
        });
    });
}

// Fetch aircraft information from HexDB.io (Free open-access API)
function fetchHexDBAircraft(hex) {
    if (!hex) return Promise.resolve(null);
    return new Promise((resolve) => {
        let settled = false;
        const done = (val) => { if (!settled) { settled = true; resolve(val); } };
        const cleanHex = encodeURIComponent(hex.trim().toUpperCase());
        const url = `https://hexdb.io/api/v1/aircraft/${cleanHex}`;
        const options = {
            headers: {
                'User-Agent': 'AeroTrackPro/2.0 (Australian Flight Tracker)',
                'Accept': 'application/json'
            },
            timeout: 3500
        };

        https.get(url, options, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                done(null);
                return;
            }
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    done(JSON.parse(data));
                } catch (e) {
                    done(null);
                }
            });
            res.on('error', () => done(null));
        }).on('error', () => {
            done(null);
        }).on('timeout', function() {
            this.destroy();
            done(null);
        });
    });
}

// Fetch route information from HexDB.io (Free open-access API)
function fetchHexDBRoute(callsign) {
    if (!callsign) return Promise.resolve(null);
    return new Promise((resolve) => {
        let settled = false;
        const done = (val) => { if (!settled) { settled = true; resolve(val); } };
        const cleanCallsign = encodeURIComponent(callsign.trim().toUpperCase());
        const url = `https://hexdb.io/api/v1/route/icao/${cleanCallsign}`;
        const options = {
            headers: {
                'User-Agent': 'AeroTrackPro/2.0 (Australian Flight Tracker)',
                'Accept': 'application/json'
            },
            timeout: 3000
        };

        https.get(url, options, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                done(null);
                return;
            }
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    done(JSON.parse(data));
                } catch (e) {
                    done(null);
                }
            });
            res.on('error', () => done(null));
        }).on('error', () => {
            done(null);
        }).on('timeout', function() {
            this.destroy();
            done(null);
        });
    });
}

// Fetch high-resolution real airframe photo from Wikimedia Commons
function fetchAircraftPhoto(registration, airline = '', model = '') {
    const queries = [];
    if (registration && registration !== 'N/A' && !registration.startsWith('VH-VH')) {
        queries.push(registration.trim());
    }
    if (airline && model) {
        queries.push(`${airline} ${model}`);
    } else if (model) {
        queries.push(model);
    }

    if (queries.length === 0) {
        return Promise.resolve(null);
    }

    const tryNextQuery = (index) => {
        if (index >= queries.length) return Promise.resolve(null);
        const q = queries[index];
        const encoded = encodeURIComponent(q);
        const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encoded}&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json`;
        const options = {
            headers: {
                'User-Agent': 'AeroTrackPro/2.0 (Australian Flight Tracker)',
                'Accept': 'application/json'
            },
            timeout: 3500
        };

        return new Promise((resolve) => {
            let settled = false;
            const done = (val) => { if (!settled) { settled = true; resolve(val); } };
            https.get(url, options, (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    done(null);
                    return;
                }
                let data = '';
                res.on('data', chunk => { data += chunk; });
                res.on('end', () => {
                    try {
                        const parsed = JSON.parse(data);
                        if (parsed.query && parsed.query.pages) {
                            const pages = Object.values(parsed.query.pages);
                            if (pages.length > 0 && pages[0].imageinfo && pages[0].imageinfo.length > 0) {
                                const info = pages[0].imageinfo[0];
                                return done({
                                    url: info.thumburl || info.url,
                                    title: (pages[0].title || '').replace(/^File:/, '')
                                });
                            }
                        }
                    } catch (e) {}
                    done(null);
                });
                res.on('error', () => done(null));
            }).on('error', () => done(null))
              .on('timeout', function() { this.destroy(); done(null); });
        }).then(result => {
            if (result) return result;
            return tryNextQuery(index + 1);
        });
    };

    return tryNextQuery(0);
}

const BOOKED_TEMPLATES = [
    { flightNo: 'QF401', airlineCode: 'QFA', origin: 'SYD', dest: 'MEL' },
    { flightNo: 'QF415', airlineCode: 'QFA', origin: 'BNE', dest: 'SYD' },
    { flightNo: 'VA820', airlineCode: 'VOZ', origin: 'MEL', dest: 'SYD' },
    { flightNo: 'VA854', airlineCode: 'VOZ', origin: 'SYD', dest: 'BNE' },
    { flightNo: 'JQ502', airlineCode: 'JST', origin: 'MEL', dest: 'OOM' },
    { flightNo: 'JQ610', airlineCode: 'JST', origin: 'SYD', dest: 'OOL' },
    { flightNo: 'ZL210', airlineCode: 'RXA', origin: 'SYD', dest: 'WGA' },
    { flightNo: 'ZL342', airlineCode: 'RXA', origin: 'MEL', dest: 'ABX' },
    { flightNo: 'QF510', airlineCode: 'QFA', origin: 'SYD', dest: 'BNE' },
    { flightNo: 'QF612', airlineCode: 'QFA', origin: 'MEL', dest: 'BNE' },
    { flightNo: 'VA912', airlineCode: 'VOZ', origin: 'BNE', dest: 'MEL' },
    { flightNo: 'VA1420', airlineCode: 'VOZ', origin: 'ADL', dest: 'MEL' },
    { flightNo: 'JQ720', airlineCode: 'JST', origin: 'MEL', dest: 'HBA' },
    { flightNo: 'JQ812', airlineCode: 'JST', origin: 'SYD', dest: 'CNS' },
    { flightNo: 'QF742', airlineCode: 'QFA', origin: 'ADL', dest: 'SYD' },
    { flightNo: 'QF802', airlineCode: 'QFA', origin: 'CBR', dest: 'MEL' },
    { flightNo: 'VA212', airlineCode: 'VOZ', origin: 'SYD', dest: 'ADL' },
    { flightNo: 'VA315', airlineCode: 'VOZ', origin: 'MEL', dest: 'ADL' },
    { flightNo: 'ZL510', airlineCode: 'RXA', origin: 'ADL', dest: 'WGA' },
    { flightNo: 'JQ902', airlineCode: 'JST', origin: 'OOL', dest: 'SYD' },
    { flightNo: 'VA946', airlineCode: 'VOZ', origin: 'BNE', dest: 'SYD' }
];

function generateBookedScheduledFlights(now) {
    const flights = [];
    BOOKED_TEMPLATES.forEach((t, i) => {
        const hourEpoch = Math.floor(now / (60 * 60 * 1000));
        const seed = hourEpoch + i;
        const rand = Math.sin(seed) * 10000;
        const uRand = Math.abs(rand - Math.floor(rand));

        const departureTime = new Date(now + (i * 12 * 60 * 1000));
        
        let delayMinutes = 0;
        let status = "Scheduled";

        const timeToDepMins = i * 12;
        if (timeToDepMins < 30) {
            if (uRand < 0.20) {
                status = "Delayed";
                delayMinutes = Math.floor(uRand * 40) + 15;
            } else if (uRand < 0.50) {
                status = "Boarding";
            } else {
                status = "Scheduled";
            }
        } else {
            if (uRand < 0.15) {
                status = "Delayed";
                delayMinutes = Math.floor(uRand * 30) + 10;
            } else {
                status = "Scheduled";
            }
        }

        const originObj = AIRPORTS && AIRPORTS[t.origin] ? AIRPORTS[t.origin] : { code: t.origin, lat: -33.946, lon: 151.177, name: `${t.origin} Airport`, city: t.origin, state: 'New South Wales' };
        const destObj = AIRPORTS && AIRPORTS[t.dest] ? AIRPORTS[t.dest] : { code: t.dest, lat: -37.673, lon: 144.843, name: `${t.dest} Airport`, city: t.dest, state: 'Victoria' };

        const lat = originObj.lat;
        const lon = originObj.lon;

        const distanceKm = getDistance(originObj.lat, originObj.lon, destObj.lat, destObj.lon);
        const durationMs = (distanceKm / 750) * 3600 * 1000;
        const arrivalTime = new Date(departureTime.getTime() + durationMs);

        let airlineName = "Charter / Cargo / General Aviation";
        let airlineColor = "#6b7280";
        let isLight = true;
        
        if (AIRLINES && AIRLINES[t.airlineCode]) {
            const al = AIRLINES[t.airlineCode];
            airlineName = al.name;
            airlineColor = al.color;
            isLight = al.textLight;
        }

        flights.push({
            id: `SCHED-${t.flightNo}-${hourEpoch}`,
            flightNo: t.flightNo,
            callsign: t.flightNo,
            hex: `7C${('0000' + i.toString(16).toUpperCase()).slice(-4)}`,
            airline: airlineName,
            airlineCode: t.airlineCode,
            airlineColor: airlineColor,
            airlineTextLight: isLight,
            aircraftType: 'Boeing 737-800',
            registration: `VH-VH${i}`,
            maxAltitude: 39000,
            maxSpeed: 450,
            origin: originObj,
            dest: destObj,
            distanceKm: Math.round(distanceKm),
            durationMs: Math.round(durationMs),
            departureTime: departureTime,
            arrivalTime: arrivalTime,
            status: status,
            delayMinutes: delayMinutes,
            progress: 0,
            currentLat: lat,
            currentLon: lon,
            currentAlt: 0,
            currentSpeed: 0,
            currentHeading: 0,
            verticalRate: 0,
            history: [],
            isLive: true
        });
    });
    return flights;
}

// Map raw feed data to tracking flight model
function parseFlightRadar24Data(raw) {
    if (!raw) return [];
    
    const parsedFlights = [];
    const now = Date.now();

    // Iterate over keys, ignoring metadata fields
    Object.keys(raw).forEach(key => {
        if (key === 'full_count' || key === 'version' || key === 'stats') return;
        
        const flightArr = raw[key];
        if (!Array.isArray(flightArr) || flightArr.length < 17) return;

        try {
            const safeStr = (v) => (v === null || v === undefined ? '' : String(v)).trim();
            const callsign = safeStr(flightArr[16]);
            let flightNo = safeStr(flightArr[13]) || callsign;
            if (!flightNo) return;

            // Convert to IATA format if it is ICAO
            if (AIRLINES) {
                const match = flightNo.match(/^([A-Z]{3})(\d{1,4}[A-Z]?)$/i);
                if (match) {
                    const icaoPrefix = match[1].toUpperCase();
                    const numPart = match[2];
                    if (AIRLINES[icaoPrefix]) {
                        flightNo = AIRLINES[icaoPrefix].code + numPart;
                    }
                }
            }

            if (flightArr[1] === null || flightArr[1] === undefined || flightArr[2] === null || flightArr[2] === undefined) return;
            const lat = Number(flightArr[1]);
            const lon = Number(flightArr[2]);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

            // Resolve airline brand details (O(1) lookup via precomputed maps, safe against non-string fields)
            const rawAirlineCode = safeStr(flightArr[18]).toUpperCase();
            let airlineName = "Charter / Cargo / General Aviation";
            let airlineColor = "#6b7280"; // Gray default
            let isLight = true;
            let matchedKey = null;

            if (AIRLINES) {
                if (rawAirlineCode && AIRLINES[rawAirlineCode]) {
                    matchedKey = rawAirlineCode;
                } else {
                    const callsignPrefix = callsign.slice(0, 3).toUpperCase();
                    if (AIRLINES[callsignPrefix]) {
                        matchedKey = callsignPrefix;
                    } else {
                        const iataPrefix = flightNo.slice(0, 2).toUpperCase();
                        if (IATA_TO_AIRLINE_KEY.has(iataPrefix)) {
                            matchedKey = IATA_TO_AIRLINE_KEY.get(iataPrefix);
                        }
                    }
                }

                if (matchedKey && AIRLINES[matchedKey]) {
                    const al = AIRLINES[matchedKey];
                    airlineName = al.name;
                    airlineColor = al.color;
                    isLight = al.textLight;
                }
            }
            const airlineCode = matchedKey || rawAirlineCode;

            const altFt = Number(flightArr[4]) || 0;
            const speedKts = Number(flightArr[5]) || 0;
            const heading = Number(flightArr[3]) || 0;
            const registration = safeStr(flightArr[9]);
            const aircraftType = safeStr(flightArr[8]) || 'Unknown';
            const originCode = safeStr(flightArr[11]);
            const destCode = safeStr(flightArr[12]);
            const onGround = !!flightArr[14] || altFt < 200;
            const verticalRate = Number(flightArr[15]) || 0;

            // Look up airport records
            let origin = AIRPORTS && AIRPORTS[originCode] ? AIRPORTS[originCode] : {
                code: originCode || 'UNK',
                name: originCode ? `${originCode} Airport` : 'Unknown Origin',
                city: originCode || 'Unknown',
                state: 'INTL',
                lat: null,
                lon: null
            };

            let dest = AIRPORTS && AIRPORTS[destCode] ? AIRPORTS[destCode] : {
                code: destCode || 'UNK',
                name: destCode ? `${destCode} Airport` : 'Unknown Destination',
                city: destCode || 'Unknown',
                state: 'INTL',
                lat: null,
                lon: null
            };

            // Estimate progress & ETA if coordinates exist
            let distanceKm = 0;
            let progress = 0.5;
            let departureTime = new Date(now - 30 * 60 * 1000);
            let arrivalTime = new Date(now + 30 * 60 * 1000);
            let delayMinutes = 0;

            if (origin.lat !== null && origin.lon !== null && dest.lat !== null && dest.lon !== null) {
                distanceKm = getDistance(origin.lat, origin.lon, dest.lat, dest.lon);
                const distFromOrigin = getDistance(origin.lat, origin.lon, lat, lon);
                progress = distanceKm > 0 ? distFromOrigin / distanceKm : 0.5;
                progress = Math.min(0.99, Math.max(0.01, progress));

                const speedKmh = speedKts * 1.852;
                const remainingDist = getDistance(lat, lon, dest.lat, dest.lon);
                const remainingMs = speedKmh > 50 ? (remainingDist / speedKmh) * 3600 * 1000 : 30 * 60 * 1000;
                const elapsedMs = remainingMs * (progress / (1 - progress));
                
                departureTime = new Date(now - elapsedMs);
                arrivalTime = new Date(now + remainingMs);
            }

            let status = "En Route";
            if (onGround) {
                let isAtOrigin = false;
                if (origin.lat !== null && origin.lon !== null) {
                    const distFromOrigin = getDistance(origin.lat, origin.lon, lat, lon);
                    if (distFromOrigin < 4) {
                        isAtOrigin = true;
                    }
                }
                
                if (isAtOrigin) {
                    progress = 0;
                    // Deterministic status per flight & hour so live ticks don't flicker randomly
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
                    
                    // Scheduled departure/arrival estimate (delayMinutes added dynamically in UI)
                    departureTime = new Date(now + 10 * 60 * 1000);
                    arrivalTime = new Date(departureTime.getTime() + (distanceKm > 0 ? (distanceKm / 750) * 3600 * 1000 : 60 * 60 * 1000));
                } else {
                    status = "Landed";
                    progress = 1;
                }
            } else if (verticalRate < -600 && progress > 0.88) {
                status = "Descending";
            } else if (verticalRate > 600 && progress < 0.15) {
                status = "Climbing";
            }

            const hex = safeStr(flightArr[0]).toUpperCase();
            const durationMs = Math.max(0, Math.round(arrivalTime.getTime() - departureTime.getTime()));

            parsedFlights.push({
                id: `LIVE-${flightNo}-${key}`,
                flightNo: flightNo,
                callsign: callsign,
                hex: hex,
                airline: airlineName,
                airlineCode: airlineCode,
                airlineColor: airlineColor,
                airlineTextLight: isLight,
                aircraftType: aircraftType,
                registration: registration,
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
                currentSpeed: speedKts,
                currentHeading: heading,
                verticalRate: verticalRate,
                history: [],
                isLive: true
            });
        } catch (flightErr) {
            // Skip any malformed upstream FR24 record without breaking the entire feed
        }
    });

    return parsedFlights;
}

// Start HTTP Server
const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
        });
        res.end();
        return;
    }

    let safeUrl;
    try {
        safeUrl = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad Request');
        return;
    }

    if (safeUrl.includes('..') || safeUrl.includes('\0')) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    // 1. API Route: Fetch Live Flights
    if (safeUrl === '/api/live-flights') {
        const now = Date.now();
        
        // Serve cached version if fresh
        if (fr24Cache.data && (now - fr24Cache.timestamp < CACHE_TTL_MS)) {
            const bookedFlights = generateBookedScheduledFlights(now);
            const combinedFlights = [...fr24Cache.data, ...bookedFlights];
            sendJsonResponse(req, res, { 
                success: true, 
                fallback: false,
                cached: true,
                flightsCount: combinedFlights.length,
                flights: combinedFlights 
            });
            return;
        }

        // Deduplicate concurrent upstream FR24 requests
        if (!inFlightFr24Promise) {
            inFlightFr24Promise = fetchFlightRadar24Data()
                .then(data => {
                    const flights = parseFlightRadar24Data(data);
                    if (flights.length === 0 && fr24Cache.data && fr24Cache.data.length > 0) {
                        throw new Error("FlightRadar24 returned empty feed");
                    }
                    if (flights.length > 0) {
                        fr24Cache.data = flights;
                        fr24Cache.timestamp = Date.now();
                    }
                    return flights;
                })
                .finally(() => {
                    inFlightFr24Promise = null;
                });
        }

        inFlightFr24Promise
            .then(flights => {
                const bookedFlights = generateBookedScheduledFlights(Date.now());
                const combinedFlights = [...flights, ...bookedFlights];
                sendJsonResponse(req, res, { 
                    success: true, 
                    fallback: false,
                    cached: false,
                    flightsCount: combinedFlights.length,
                    flights: combinedFlights 
                });
            })
            .catch(err => {
                console.log("FlightRadar24 fetch failed, using fallback metrics:", err.message);
                
                if (fr24Cache.data) {
                    const bookedFlights = generateBookedScheduledFlights(Date.now());
                    const combinedFlights = [...fr24Cache.data, ...bookedFlights];
                    sendJsonResponse(req, res, { 
                        success: true, 
                        fallback: false,
                        cached: true,
                        stale: true,
                        flightsCount: combinedFlights.length,
                        flights: combinedFlights 
                    });
                    return;
                }

                sendJsonResponse(req, res, { 
                    success: false, 
                    fallback: true, 
                    error: err.message,
                    flights: [] 
                });
            });
        return;
    }

    // 2. API Route: Fetch Enriched Aircraft & Route Details
    if (safeUrl === '/api/aircraft-details') {
        let parsedUrl;
        try {
            parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
        } catch (e) {
            sendJsonResponse(req, res, { success: false, error: 'Invalid query URL' }, 400);
            return;
        }

        const hex = (parsedUrl.searchParams.get('hex') || '').trim().toUpperCase();
        const callsign = (parsedUrl.searchParams.get('callsign') || '').trim().toUpperCase();
        const type = (parsedUrl.searchParams.get('type') || '').trim().toUpperCase();
        const reg = (parsedUrl.searchParams.get('reg') || '').trim().toUpperCase();

        const cacheKey = `${hex}_${callsign}_${type}_${reg}`;
        const now = Date.now();

        if (aircraftDetailsCache.has(cacheKey)) {
            const cachedItem = aircraftDetailsCache.get(cacheKey);
            if (now - cachedItem.timestamp < AIRCRAFT_CACHE_TTL_MS) {
                sendJsonResponse(req, res, {
                    success: true,
                    cached: true,
                    data: cachedItem.data
                });
                return;
            }
            aircraftDetailsCache.delete(cacheKey);
        }

        // Deduplicate concurrent detail requests for the same aircraft
        let detailPromise = inFlightDetailsPromises.get(cacheKey);
        if (!detailPromise) {
            detailPromise = Promise.all([
                hex ? fetchHexDBAircraft(hex) : Promise.resolve(null),
                callsign ? fetchHexDBRoute(callsign) : Promise.resolve(null)
            ]).then(async ([hexData, routeData]) => {
                const resolvedReg = (hexData && hexData.Registration) ? hexData.Registration : reg;
                const resolvedManufacturer = (hexData && hexData.Manufacturer) ? hexData.Manufacturer : '';
                const resolvedType = (hexData && hexData.ICAOTypeCode) ? hexData.ICAOTypeCode : type;
                const resolvedModel = (hexData && hexData.Type) ? hexData.Type : '';
                const registeredOwners = (hexData && hexData.RegisteredOwners) ? hexData.RegisteredOwners : '';
                const operatorCode = (hexData && hexData.OperatorFlagCode) ? hexData.OperatorFlagCode : '';

                // Resolve rich aircraft technical specifications
                const specs = getAircraftSpecs ? getAircraftSpecs(resolvedType, resolvedModel) : null;

                // Fetch aircraft photo from Wikimedia
                const photoData = await fetchAircraftPhoto(
                    resolvedReg,
                    registeredOwners,
                    resolvedModel || (specs ? specs.name : resolvedType)
                );

                const enrichedPayload = {
                    hex: hex || (hexData ? hexData.ModeS : ''),
                    registration: resolvedReg,
                    manufacturer: resolvedManufacturer || (specs ? specs.manufacturer : 'Aviation Manufacturer'),
                    modelName: resolvedModel || (specs ? specs.name : resolvedType),
                    icaoType: resolvedType,
                    registeredOwners: registeredOwners || (operatorCode ? `Operator Code: ${operatorCode}` : 'Commercial Air Transport'),
                    operatorCode: operatorCode,
                    specs: specs,
                    route: routeData ? routeData.route : null,
                    photo: photoData ? photoData.url : null,
                    photoTitle: photoData ? photoData.title : null
                };

                aircraftDetailsCache.set(cacheKey, {
                    data: enrichedPayload,
                    timestamp: Date.now()
                });

                if (aircraftDetailsCache.size > 2000) {
                    const oldest = aircraftDetailsCache.keys().next().value;
                    aircraftDetailsCache.delete(oldest);
                }

                return enrichedPayload;
            }).finally(() => {
                inFlightDetailsPromises.delete(cacheKey);
            });
            inFlightDetailsPromises.set(cacheKey, detailPromise);
        }

        detailPromise
            .then(enrichedPayload => {
                sendJsonResponse(req, res, {
                    success: true,
                    cached: false,
                    data: enrichedPayload
                });
            })
            .catch(err => {
                const fallbackSpecs = getAircraftSpecs ? getAircraftSpecs(type, '') : null;
                const fallbackPayload = {
                    hex: hex,
                    registration: reg,
                    manufacturer: fallbackSpecs ? fallbackSpecs.manufacturer : 'Aviation Manufacturer',
                    modelName: fallbackSpecs ? fallbackSpecs.name : type,
                    icaoType: type,
                    registeredOwners: 'Commercial Air Transport',
                    operatorCode: '',
                    specs: fallbackSpecs,
                    route: null
                };

                sendJsonResponse(req, res, {
                    success: true,
                    fallback: true,
                    error: err.message,
                    data: fallbackPayload
                });
            });
        return;
    }

    // 3. Static File Server (with path containment, gzip & caching)
    const relPath = safeUrl === '/' ? 'index.html' : safeUrl.replace(/^\/+/, '');
    const rootDir = path.resolve(__dirname);
    const filePath = path.resolve(rootDir, relPath);

    if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    const extname = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT' || error.code === 'EISDIR') {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('404 Not Found');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end(`Server Error: ${error.code}`);
            }
            return;
        }

        const headers = { 'Content-Type': contentType };
        if (extname === '.html') {
            headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
            headers['Pragma'] = 'no-cache';
            headers['Expires'] = '0';
        } else if ((req.url || '').includes('?v=')) {
            headers['Cache-Control'] = 'public, max-age=31536000, immutable';
        } else {
            headers['Cache-Control'] = 'public, max-age=3600';
        }

        if (req.method === 'HEAD') {
            headers['Content-Length'] = content.length;
            res.writeHead(200, headers);
            res.end();
            return;
        }

        const acceptEncoding = req.headers['accept-encoding'] || '';
        if (COMPRESSIBLE_EXTS.has(extname) && content.length > 1024 && acceptEncoding.includes('gzip')) {
            zlib.gzip(content, (gzipErr, compressed) => {
                if (res.writableEnded || res.finished) return;
                if (gzipErr) {
                    res.writeHead(200, headers);
                    res.end(content);
                    return;
                }
                headers['Content-Encoding'] = 'gzip';
                headers['Vary'] = 'Accept-Encoding';
                res.writeHead(200, headers);
                res.end(compressed);
            });
        } else {
            res.writeHead(200, headers);
            res.end(content);
        }
    });
});

server.on('clientError', (err, socket) => {
    if (socket && socket.writable) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    }
});

server.listen(PORT, () => {
    console.log(`Australian Flight Tracker v2 backend active at http://localhost:${PORT}/`);
    console.log(`Live FR24 proxy route active at http://localhost:${PORT}/api/live-flights`);
});
