/**
 * AeroTrack Pro - Aviation Aircraft Technical Specifications Database
 * Comprehensive catalog of aircraft technical specifications, engine configurations,
 * seating capacities, operational ceilings, and cruising speeds.
 */

const AIRCRAFT_SPECS_DB = {
    // === BOEING AIRCRAFT ===
    'B738': {
        name: 'Boeing 737-800',
        manufacturer: 'Boeing',
        family: '737 Next Generation',
        category: 'Narrow-Body Twin-Jet',
        capacity: '174–189 Passengers',
        engines: '2× CFM International CFM56-7B',
        cruiseSpeed: '840 km/h (Mach 0.785)',
        maxRange: '5,765 km (3,115 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.8 m'
    },
    'B737': {
        name: 'Boeing 737-700',
        manufacturer: 'Boeing',
        family: '737 Next Generation',
        category: 'Narrow-Body Twin-Jet',
        capacity: '128–149 Passengers',
        engines: '2× CFM International CFM56-7B',
        cruiseSpeed: '840 km/h (Mach 0.785)',
        maxRange: '6,000 km (3,240 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.8 m'
    },
    'B739': {
        name: 'Boeing 737-900ER',
        manufacturer: 'Boeing',
        family: '737 Next Generation',
        category: 'Narrow-Body Twin-Jet',
        capacity: '180–215 Passengers',
        engines: '2× CFM International CFM56-7B',
        cruiseSpeed: '840 km/h (Mach 0.785)',
        maxRange: '5,460 km (2,950 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.8 m'
    },
    'B38M': {
        name: 'Boeing 737 MAX 8',
        manufacturer: 'Boeing',
        family: '737 MAX',
        category: 'Narrow-Body Twin-Jet',
        capacity: '178–200 Passengers',
        engines: '2× CFM International LEAP-1B',
        cruiseSpeed: '840 km/h (Mach 0.79)',
        maxRange: '6,570 km (3,550 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.9 m'
    },
    'B788': {
        name: 'Boeing 787-8 Dreamliner',
        manufacturer: 'Boeing',
        family: '787 Dreamliner',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '242–259 Passengers',
        engines: '2× GEnx-1B / Rolls-Royce Trent 1000',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '13,530 km (7,305 nmi)',
        serviceCeiling: '43,000 ft',
        wingspan: '60.1 m'
    },
    'B789': {
        name: 'Boeing 787-9 Dreamliner',
        manufacturer: 'Boeing',
        family: '787 Dreamliner',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '290–336 Passengers',
        engines: '2× GEnx-1B / Rolls-Royce Trent 1000',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '14,140 km (7,635 nmi)',
        serviceCeiling: '43,000 ft',
        wingspan: '60.1 m'
    },
    'B78X': {
        name: 'Boeing 787-10 Dreamliner',
        manufacturer: 'Boeing',
        family: '787 Dreamliner',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '330–380 Passengers',
        engines: '2× GEnx-1B / Rolls-Royce Trent 1000',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '11,730 km (6,330 nmi)',
        serviceCeiling: '41,100 ft',
        wingspan: '60.1 m'
    },
    'B77W': {
        name: 'Boeing 777-300ER',
        manufacturer: 'Boeing',
        family: '777 Family',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '350–396 Passengers',
        engines: '2× General Electric GE90-115B',
        cruiseSpeed: '892 km/h (Mach 0.84)',
        maxRange: '13,650 km (7,370 nmi)',
        serviceCeiling: '43,100 ft',
        wingspan: '64.8 m'
    },
    'B772': {
        name: 'Boeing 777-200ER',
        manufacturer: 'Boeing',
        family: '777 Family',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '313–396 Passengers',
        engines: '2× GE90 / PW4000 / Trent 800',
        cruiseSpeed: '892 km/h (Mach 0.84)',
        maxRange: '13,080 km (7,065 nmi)',
        serviceCeiling: '43,100 ft',
        wingspan: '60.9 m'
    },
    'B744': {
        name: 'Boeing 747-400',
        manufacturer: 'Boeing',
        family: '747 Queen of the Skies',
        category: 'Quad-Jet Wide-Body Heavy',
        capacity: '416–524 Passengers',
        engines: '4× CF6-80C2 / RB211-524G',
        cruiseSpeed: '907 km/h (Mach 0.855)',
        maxRange: '13,450 km (7,260 nmi)',
        serviceCeiling: '45,000 ft',
        wingspan: '64.4 m'
    },
    'B712': {
        name: 'Boeing 717-200',
        manufacturer: 'Boeing',
        family: 'Boeing 717 (MD-95)',
        category: 'Regional Narrow-Body Twin-Jet',
        capacity: '110–125 Passengers',
        engines: '2× Rolls-Royce BR715',
        cruiseSpeed: '810 km/h (Mach 0.77)',
        maxRange: '3,815 km (2,060 nmi)',
        serviceCeiling: '37,000 ft',
        wingspan: '28.4 m'
    },

    // === AIRBUS AIRCRAFT ===
    'A320': {
        name: 'Airbus A320-200',
        manufacturer: 'Airbus',
        family: 'A320 Family',
        category: 'Narrow-Body Twin-Jet',
        capacity: '150–186 Passengers',
        engines: '2× CFM International CFM56 / IAE V2500',
        cruiseSpeed: '828 km/h (Mach 0.78)',
        maxRange: '6,100 km (3,300 nmi)',
        serviceCeiling: '39,000 ft',
        wingspan: '35.8 m'
    },
    'A20N': {
        name: 'Airbus A320neo',
        manufacturer: 'Airbus',
        family: 'A320neo Family',
        category: 'Narrow-Body Twin-Jet',
        capacity: '165–186 Passengers',
        engines: '2× CFM LEAP-1A / PW1100G',
        cruiseSpeed: '833 km/h (Mach 0.78)',
        maxRange: '6,300 km (3,400 nmi)',
        serviceCeiling: '39,800 ft',
        wingspan: '35.8 m'
    },
    'A321': {
        name: 'Airbus A321-200',
        manufacturer: 'Airbus',
        family: 'A320 Family',
        category: 'Narrow-Body Twin-Jet',
        capacity: '185–220 Passengers',
        engines: '2× CFM56-5B / IAE V2500-A5',
        cruiseSpeed: '833 km/h (Mach 0.78)',
        maxRange: '5,950 km (3,200 nmi)',
        serviceCeiling: '39,000 ft',
        wingspan: '35.8 m'
    },
    'A21N': {
        name: 'Airbus A321neo / LR / XLR',
        manufacturer: 'Airbus',
        family: 'A320neo Family',
        category: 'Narrow-Body Long-Range Twin-Jet',
        capacity: '180–244 Passengers',
        engines: '2× CFM LEAP-1A / PW1100G-JM',
        cruiseSpeed: '833 km/h (Mach 0.78)',
        maxRange: '7,400–8,700 km (4,000–4,700 nmi)',
        serviceCeiling: '39,800 ft',
        wingspan: '35.8 m'
    },
    'A319': {
        name: 'Airbus A319-100',
        manufacturer: 'Airbus',
        family: 'A320 Family',
        category: 'Narrow-Body Twin-Jet',
        capacity: '124–156 Passengers',
        engines: '2× CFM56-5B / IAE V2500-A5',
        cruiseSpeed: '828 km/h (Mach 0.78)',
        maxRange: '6,950 km (3,750 nmi)',
        serviceCeiling: '39,000 ft',
        wingspan: '35.8 m'
    },
    'A332': {
        name: 'Airbus A330-200',
        manufacturer: 'Airbus',
        family: 'A330 Family',
        category: 'Wide-Body Medium/Long-Range Twin-Jet',
        capacity: '247–300 Passengers',
        engines: '2× GE CF6-80E1 / Trent 700 / PW4000',
        cruiseSpeed: '871 km/h (Mach 0.82)',
        maxRange: '13,450 km (7,260 nmi)',
        serviceCeiling: '41,100 ft',
        wingspan: '60.3 m'
    },
    'A333': {
        name: 'Airbus A330-300',
        manufacturer: 'Airbus',
        family: 'A330 Family',
        category: 'Wide-Body Medium/Long-Range Twin-Jet',
        capacity: '277–375 Passengers',
        engines: '2× GE CF6-80E1 / Trent 700 / PW4000',
        cruiseSpeed: '871 km/h (Mach 0.82)',
        maxRange: '11,750 km (6,350 nmi)',
        serviceCeiling: '41,100 ft',
        wingspan: '60.3 m'
    },
    'A339': {
        name: 'Airbus A330-900neo',
        manufacturer: 'Airbus',
        family: 'A330neo Family',
        category: 'Wide-Body Long-Range Twin-Jet',
        capacity: '287–440 Passengers',
        engines: '2× Rolls-Royce Trent 7000',
        cruiseSpeed: '871 km/h (Mach 0.82)',
        maxRange: '13,330 km (7,200 nmi)',
        serviceCeiling: '41,450 ft',
        wingspan: '64.0 m'
    },
    'A359': {
        name: 'Airbus A350-900',
        manufacturer: 'Airbus',
        family: 'A350 XWB',
        category: 'Wide-Body Ultra-Long-Range Twin-Jet',
        capacity: '300–350 Passengers',
        engines: '2× Rolls-Royce Trent XWB-84',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '15,000 km (8,100 nmi)',
        serviceCeiling: '43,100 ft',
        wingspan: '64.75 m'
    },
    'A35K': {
        name: 'Airbus A350-1000 (Project Sunrise)',
        manufacturer: 'Airbus',
        family: 'A350 XWB',
        category: 'Wide-Body Ultra-Long-Range Twin-Jet',
        capacity: '350–410 Passengers',
        engines: '2× Rolls-Royce Trent XWB-97',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '16,100 km (8,700 nmi)',
        serviceCeiling: '43,100 ft',
        wingspan: '64.75 m'
    },
    'A388': {
        name: 'Airbus A380-800 Superjumbo',
        manufacturer: 'Airbus',
        family: 'A380 Double-Deck',
        category: 'Quad-Jet Double-Deck Wide-Body Heavy',
        capacity: '484–853 Passengers (Qantas: 485)',
        engines: '4× Rolls-Royce Trent 900 / GP7200',
        cruiseSpeed: '903 km/h (Mach 0.85)',
        maxRange: '15,200 km (8,200 nmi)',
        serviceCeiling: '43,000 ft',
        wingspan: '79.75 m'
    },
    'BCS3': {
        name: 'Airbus A220-300',
        manufacturer: 'Airbus / Bombardier',
        family: 'A220 Family',
        category: 'Regional Narrow-Body Twin-Jet',
        capacity: '137–160 Passengers (QantasLink: 137)',
        engines: '2× Pratt & Whitney PW1500G',
        cruiseSpeed: '829 km/h (Mach 0.78)',
        maxRange: '6,297 km (3,400 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.1 m'
    },
    'A220': {
        name: 'Airbus A220-300',
        manufacturer: 'Airbus / Bombardier',
        family: 'A220 Family',
        category: 'Regional Narrow-Body Twin-Jet',
        capacity: '137–160 Passengers',
        engines: '2× Pratt & Whitney PW1500G',
        cruiseSpeed: '829 km/h (Mach 0.78)',
        maxRange: '6,297 km (3,400 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '35.1 m'
    },

    // === REGIONAL JETS & TURBOPROPS ===
    'DH8D': {
        name: 'De Havilland Canada DHC-8-402 Dash 8-Q400',
        manufacturer: 'De Havilland Canada / Bombardier',
        family: 'Dash 8 Series',
        category: 'Twin-Engine Turboprop Regional',
        capacity: '74–78 Passengers',
        engines: '2× Pratt & Whitney Canada PW150A',
        cruiseSpeed: '667 km/h (360 kts)',
        maxRange: '2,040 km (1,100 nmi)',
        serviceCeiling: '27,000 ft',
        wingspan: '28.4 m'
    },
    'DH8C': {
        name: 'De Havilland Canada DHC-8-300 Dash 8-Q300',
        manufacturer: 'De Havilland Canada / Bombardier',
        family: 'Dash 8 Series',
        category: 'Twin-Engine Turboprop Regional',
        capacity: '50–56 Passengers',
        engines: '2× Pratt & Whitney Canada PW123',
        cruiseSpeed: '532 km/h (287 kts)',
        maxRange: '1,711 km (924 nmi)',
        serviceCeiling: '25,000 ft',
        wingspan: '27.4 m'
    },
    'F100': {
        name: 'Fokker 100',
        manufacturer: 'Fokker',
        family: 'Fokker Regional',
        category: 'Regional Twin-Jet',
        capacity: '100–109 Passengers (Alliance / Network)',
        engines: '2× Rolls-Royce Tay 650-15',
        cruiseSpeed: '845 km/h (Mach 0.77)',
        maxRange: '3,170 km (1,710 nmi)',
        serviceCeiling: '35,000 ft',
        wingspan: '28.1 m'
    },
    'F70': {
        name: 'Fokker 70',
        manufacturer: 'Fokker',
        family: 'Fokker Regional',
        category: 'Regional Twin-Jet',
        capacity: '70–80 Passengers',
        engines: '2× Rolls-Royce Tay 620',
        cruiseSpeed: '845 km/h (Mach 0.77)',
        maxRange: '3,410 km (1,840 nmi)',
        serviceCeiling: '35,000 ft',
        wingspan: '28.1 m'
    },
    'E190': {
        name: 'Embraer E190-AR',
        manufacturer: 'Embraer',
        family: 'E-Jet Family',
        category: 'Regional Narrow-Body Twin-Jet',
        capacity: '94–100 Passengers (QantasLink / Alliance)',
        engines: '2× General Electric CF34-10E',
        cruiseSpeed: '870 km/h (Mach 0.82)',
        maxRange: '4,537 km (2,450 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '28.7 m'
    },
    'E195': {
        name: 'Embraer E195-E2',
        manufacturer: 'Embraer',
        family: 'E-Jet E2 Family',
        category: 'Regional Narrow-Body Twin-Jet',
        capacity: '120–146 Passengers',
        engines: '2× Pratt & Whitney PW1900G',
        cruiseSpeed: '870 km/h (Mach 0.82)',
        maxRange: '4,815 km (2,600 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '33.7 m'
    },
    'E75L': {
        name: 'Embraer E175 Long Wing',
        manufacturer: 'Embraer',
        family: 'E-Jet Family',
        category: 'Regional Twin-Jet',
        capacity: '76–88 Passengers',
        engines: '2× General Electric CF34-8E',
        cruiseSpeed: '870 km/h (Mach 0.82)',
        maxRange: '4,074 km (2,200 nmi)',
        serviceCeiling: '41,000 ft',
        wingspan: '28.7 m'
    },
    'SF34': {
        name: 'Saab 340B',
        manufacturer: 'Saab',
        family: 'Saab Regional',
        category: 'Twin-Engine Turboprop Regional',
        capacity: '34–36 Passengers (Regional Express Rex)',
        engines: '2× General Electric CT7-9B',
        cruiseSpeed: '467 km/h (252 kts)',
        maxRange: '1,730 km (935 nmi)',
        serviceCeiling: '25,000 ft',
        wingspan: '21.4 m'
    },
    'AT76': {
        name: 'ATR 72-600',
        manufacturer: 'ATR (Airbus / Leonardo)',
        family: 'ATR 72 Series',
        category: 'Twin-Engine Turboprop Regional',
        capacity: '68–78 Passengers',
        engines: '2× Pratt & Whitney Canada PW127M',
        cruiseSpeed: '510 km/h (275 kts)',
        maxRange: '1,528 km (825 nmi)',
        serviceCeiling: '25,000 ft',
        wingspan: '27.1 m'
    },

    // === GENERAL AVIATION & AEROMEDICAL (RFDS) ===
    'B350': {
        name: 'Beechcraft Super King Air 350',
        manufacturer: 'Beechcraft (Textron)',
        family: 'King Air Series',
        category: 'Twin-Turboprop Executive / Aeromedical',
        capacity: '8–11 Passengers / Medevac',
        engines: '2× Pratt & Whitney Canada PT6A-60A',
        cruiseSpeed: '578 km/h (312 kts)',
        maxRange: '3,345 km (1,806 nmi)',
        serviceCeiling: '35,000 ft',
        wingspan: '17.7 m'
    },
    'BE20': {
        name: 'Beechcraft Super King Air B200 (RFDS)',
        manufacturer: 'Beechcraft (Textron)',
        family: 'King Air Series',
        category: 'Twin-Turboprop Aeromedical / Utility',
        capacity: '6–10 Passengers / Critical Medevac',
        engines: '2× Pratt & Whitney Canada PT6A-42',
        cruiseSpeed: '536 km/h (289 kts)',
        maxRange: '3,338 km (1,800 nmi)',
        serviceCeiling: '35,000 ft',
        wingspan: '16.6 m'
    },
    'PC12': {
        name: 'Pilatus PC-12/47E (RFDS)',
        manufacturer: 'Pilatus Aircraft',
        family: 'PC-12 Series',
        category: 'Single-Engine Turboprop Utility / Medevac',
        capacity: '6–9 Passengers / Royal Flying Doctor',
        engines: '1× Pratt & Whitney Canada PT6A-67P',
        cruiseSpeed: '528 km/h (285 kts)',
        maxRange: '3,417 km (1,845 nmi)',
        serviceCeiling: '30,000 ft',
        wingspan: '16.3 m'
    },
    'PC24': {
        name: 'Pilatus PC-24 Super Versatile Jet',
        manufacturer: 'Pilatus Aircraft',
        family: 'PC-24 Series',
        category: 'Twin-Jet Aeromedical / Business Jet',
        capacity: '6–10 Passengers / RFDS Jet',
        engines: '2× Williams International FJ44-4A',
        cruiseSpeed: '815 km/h (440 kts)',
        maxRange: '3,760 km (2,030 nmi)',
        serviceCeiling: '45,000 ft',
        wingspan: '17.0 m'
    },
    'C172': {
        name: 'Cessna 172 Skyhawk',
        manufacturer: 'Cessna (Textron Aviation)',
        family: 'Skyhawk Series',
        category: 'Single-Engine Piston General Aviation',
        capacity: '4 Passengers (1 Pilot + 3)',
        engines: '1× Lycoming IO-360-L2A (180 hp)',
        cruiseSpeed: '226 km/h (122 kts)',
        maxRange: '1,185 km (640 nmi)',
        serviceCeiling: '14,000 ft',
        wingspan: '11.0 m'
    },
    'C208': {
        name: 'Cessna 208B Grand Caravan',
        manufacturer: 'Cessna (Textron Aviation)',
        family: 'Caravan Series',
        category: 'Single-Engine Turboprop Utility / Regional',
        capacity: '9–14 Passengers',
        engines: '1× Pratt & Whitney Canada PT6A-114A',
        cruiseSpeed: '344 km/h (186 kts)',
        maxRange: '1,982 km (1,070 nmi)',
        serviceCeiling: '25,000 ft',
        wingspan: '15.9 m'
    }
};

/**
 * Resolve detailed technical specifications based on ICAO Type Code or raw model string
 */
function getAircraftSpecs(typeCode, rawModel = '') {
    if (!typeCode && !rawModel) {
        return null;
    }

    const cleanCode = (typeCode || '').toUpperCase().trim();
    if (AIRCRAFT_SPECS_DB[cleanCode]) {
        return AIRCRAFT_SPECS_DB[cleanCode];
    }

    // Heuristic search over the database if exact code doesn't match (most specific variants first)
    const searchString = `${cleanCode} ${rawModel}`.toUpperCase();

    if (searchString.includes('MAX 8') || searchString.includes('737 MAX') || searchString.includes('B38M')) {
        return AIRCRAFT_SPECS_DB['B38M'];
    }
    if (searchString.includes('737-9') || searchString.includes('739')) {
        return AIRCRAFT_SPECS_DB['B739'];
    }
    if (searchString.includes('737-8') || searchString.includes('738') || searchString.includes('737NG')) {
        return AIRCRAFT_SPECS_DB['B738'];
    }
    if (searchString.includes('737-7') || searchString.includes('737')) {
        return AIRCRAFT_SPECS_DB['B737'];
    }
    if (searchString.includes('787-10') || searchString.includes('78X')) {
        return AIRCRAFT_SPECS_DB['B78X'];
    }
    if (searchString.includes('787-9') || searchString.includes('789')) {
        return AIRCRAFT_SPECS_DB['B789'];
    }
    if (searchString.includes('787-8') || searchString.includes('788') || searchString.includes('787') || searchString.includes('DREAMLINER')) {
        return AIRCRAFT_SPECS_DB['B788'];
    }
    if (searchString.includes('777-3') || searchString.includes('77W')) {
        return AIRCRAFT_SPECS_DB['B77W'];
    }
    if (searchString.includes('777') || searchString.includes('772')) {
        return AIRCRAFT_SPECS_DB['B772'];
    }
    if (searchString.includes('747')) {
        return AIRCRAFT_SPECS_DB['B744'];
    }
    if (searchString.includes('717')) {
        return AIRCRAFT_SPECS_DB['B712'];
    }
    if (searchString.includes('A321NEO') || searchString.includes('A321LR') || searchString.includes('A321XLR') || searchString.includes('A21N')) {
        return AIRCRAFT_SPECS_DB['A21N'];
    }
    if (searchString.includes('A321')) {
        return AIRCRAFT_SPECS_DB['A321'];
    }
    if (searchString.includes('A320NEO') || searchString.includes('A20N')) {
        return AIRCRAFT_SPECS_DB['A20N'];
    }
    if (searchString.includes('A320')) {
        return AIRCRAFT_SPECS_DB['A320'];
    }
    if (searchString.includes('A319')) {
        return AIRCRAFT_SPECS_DB['A319'];
    }
    if (searchString.includes('A330-9') || searchString.includes('A330NEO') || searchString.includes('A339')) {
        return AIRCRAFT_SPECS_DB['A339'];
    }
    if (searchString.includes('A330-2') || searchString.includes('A332')) {
        return AIRCRAFT_SPECS_DB['A332'];
    }
    if (searchString.includes('A330') || searchString.includes('A333')) {
        return AIRCRAFT_SPECS_DB['A333'];
    }
    if (searchString.includes('A350-1000') || searchString.includes('A35K')) {
        return AIRCRAFT_SPECS_DB['A35K'];
    }
    if (searchString.includes('A350') || searchString.includes('A359')) {
        return AIRCRAFT_SPECS_DB['A359'];
    }
    if (searchString.includes('A380') || searchString.includes('A388')) {
        return AIRCRAFT_SPECS_DB['A388'];
    }
    if (searchString.includes('A220') || searchString.includes('BCS3')) {
        return AIRCRAFT_SPECS_DB['BCS3'];
    }
    if (searchString.includes('Q300') || searchString.includes('DHC-8-300') || searchString.includes('DH8C')) {
        return AIRCRAFT_SPECS_DB['DH8C'];
    }
    if (searchString.includes('DASH 8') || searchString.includes('Q400') || searchString.includes('DH8D')) {
        return AIRCRAFT_SPECS_DB['DH8D'];
    }
    if (searchString.includes('FOKKER 100') || searchString.includes('F100')) {
        return AIRCRAFT_SPECS_DB['F100'];
    }
    if (searchString.includes('FOKKER 70') || searchString.includes('F70')) {
        return AIRCRAFT_SPECS_DB['F70'];
    }
    if (searchString.includes('E195') || searchString.includes('EMBRAER 195')) {
        return AIRCRAFT_SPECS_DB['E195'];
    }
    if (searchString.includes('E190') || searchString.includes('EMBRAER 190')) {
        return AIRCRAFT_SPECS_DB['E190'];
    }
    if (searchString.includes('E175') || searchString.includes('E75L') || searchString.includes('EMBRAER 175')) {
        return AIRCRAFT_SPECS_DB['E75L'];
    }
    if (searchString.includes('SAAB') || searchString.includes('SF34')) {
        return AIRCRAFT_SPECS_DB['SF34'];
    }
    if (searchString.includes('ATR 72') || searchString.includes('AT76') || searchString.includes('ATR72')) {
        return AIRCRAFT_SPECS_DB['AT76'];
    }
    if (searchString.includes('KING AIR 350') || searchString.includes('B350')) {
        return AIRCRAFT_SPECS_DB['B350'];
    }
    if (searchString.includes('KING AIR') || searchString.includes('B200') || searchString.includes('BE20')) {
        return AIRCRAFT_SPECS_DB['BE20'];
    }
    if (searchString.includes('PC-24') || searchString.includes('PC24')) {
        return AIRCRAFT_SPECS_DB['PC24'];
    }
    if (searchString.includes('PILATUS') || searchString.includes('PC-12') || searchString.includes('PC12')) {
        return AIRCRAFT_SPECS_DB['PC12'];
    }
    if (searchString.includes('C208') || searchString.includes('CARAVAN')) {
        return AIRCRAFT_SPECS_DB['C208'];
    }
    if (searchString.includes('C172') || searchString.includes('SKYHAWK')) {
        return AIRCRAFT_SPECS_DB['C172'];
    }

    // Default Generic Model Profile
    return {
        name: rawModel || cleanCode || 'Commercial Aircraft',
        manufacturer: 'Aviation Manufacturer',
        family: cleanCode || 'Jet / Turboprop',
        category: 'Commercial Air Transport',
        capacity: 'Variable by Configuration',
        engines: 'Turbofan / Turboprop',
        cruiseSpeed: '830 km/h (Standard Cruise)',
        maxRange: '5,000 km (Typical Sector Range)',
        serviceCeiling: '39,000 ft',
        wingspan: 'Standard Class C / D'
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        AIRCRAFT_SPECS_DB,
        getAircraftSpecs
    };
} else if (typeof window !== 'undefined') {
    window.AIRCRAFT_SPECS_DB = AIRCRAFT_SPECS_DB;
    window.getAircraftSpecs = getAircraftSpecs;
}
