/**
 * Hand-written facts the source files do not carry. Kept apart from the build logic.
 * Codes follow ISO 3166-2; QIDs are Wikidata items.
 */

/* ---------------------------------------------------------------- countries */

export const ID_ALIASES = { KOS: 'XKX' };

/** Natural Earth QIDs that point at the wrong item. */
export const COUNTRY_QID = { PSE: 'Q219060', SHN: 'Q192184', PGA: 'Q215664', ESB: 'Q37362', WSB: 'Q37362' };

/** English Wikipedia titles where Natural Earth's NAME_EN is not the article. */
export const COUNTRY_WIKI = {
  CHN: 'China',
  GEO: 'Georgia (country)',
  IRL: 'Republic of Ireland',
  PSE: 'Palestine',
  FSM: 'Federated States of Micronesia',
  GMB: 'The Gambia',
  BHS: 'The Bahamas',
  CIV: 'Ivory Coast',
  CZE: 'Czech Republic',
  TLS: 'East Timor',
  MAF: 'Collectivity of Saint Martin',
  SHN: 'Saint Helena, Ascension and Tristan da Cunha',
  USG: 'Guantanamo Bay Naval Base',
  BRI: 'Brazilian Island',
  IOA: 'Australian Indian Ocean Territories',
  CSI: 'Coral Sea Islands',
  PGA: 'Spratly Islands',
  CLP: 'Clipperton Island',
  SCR: 'Scarborough Shoal',
  ESB: 'Akrotiri and Dhekelia',
  WSB: 'Akrotiri and Dhekelia',
};

/** Languages listed first in `native`, where the source order is not the most useful. */
export const NATIVE_FIRST = {
  IND: ['hin', 'eng'],
  PAK: ['urd', 'eng'],
};

/** Capitals that populated places spells differently. */
export const CAPITAL_ALIASES = { 'Ulan Bator': 'Ulaanbaatar', 'City of Victoria': 'Hong Kong', 'Hagåtña': 'Agana', Ngerulmud: 'Melekeok' };

/** Capital's zone, for countries with several. */
export const CAPITAL_ZONE = {
  ARG: 'America/Argentina/Buenos_Aires',
  AUS: 'Australia/Sydney',
  BRA: 'America/Sao_Paulo',
  CAN: 'America/Toronto',
  CHL: 'America/Santiago',
  CHN: 'Asia/Shanghai',
  COD: 'Africa/Kinshasa',
  CYP: 'Asia/Nicosia',
  DEU: 'Europe/Berlin',
  ECU: 'America/Guayaquil',
  ESP: 'Europe/Madrid',
  FSM: 'Pacific/Pohnpei',
  GRL: 'America/Nuuk',
  IDN: 'Asia/Jakarta',
  KAZ: 'Asia/Almaty',
  KIR: 'Pacific/Tarawa',
  MEX: 'America/Mexico_City',
  MHL: 'Pacific/Majuro',
  MNG: 'Asia/Ulaanbaatar',
  MYS: 'Asia/Kuala_Lumpur',
  NZL: 'Pacific/Auckland',
  PNG: 'Pacific/Port_Moresby',
  PRT: 'Europe/Lisbon',
  PSE: 'Asia/Hebron',
  PYF: 'Pacific/Tahiti',
  RUS: 'Europe/Moscow',
  UKR: 'Europe/Kyiv',
  USA: 'America/New_York',
  UZB: 'Asia/Tashkent',
};

/** Territories without an ISO 3166-1 alpha-2 code. */
export const ZONES_NO_ISO = { ESB: ['Asia/Nicosia'], WSB: ['Asia/Nicosia'], USG: ['America/Havana'] };

/** ICU still reports some pre-rename identifiers. */
export const ZONE_RENAMES = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'America/Godthab': 'America/Nuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Coral_Harbour': 'America/Atikokan',
};

/** [zone, lon, lat]: a place takes the zone of the nearest anchor in its country. */
export const ZONE_ANCHORS = {
  RUS: [
    ['Europe/Kaliningrad', 20.5, 54.7], ['Europe/Moscow', 37.6, 55.8], ['Europe/Moscow', 30.3, 59.9], ['Europe/Moscow', 39.7, 47.2], ['Europe/Moscow', 49.1, 55.8],
    ['Europe/Kirov', 49.7, 58.6], ['Europe/Volgograd', 44.5, 48.7], ['Europe/Astrakhan', 48.0, 46.3], ['Europe/Saratov', 46.0, 51.5], ['Europe/Ulyanovsk', 48.4, 54.3],
    ['Europe/Samara', 50.1, 53.2], ['Asia/Yekaterinburg', 60.6, 56.8], ['Asia/Yekaterinburg', 56.0, 54.7], ['Asia/Omsk', 73.4, 55.0], ['Asia/Novosibirsk', 82.9, 55.0],
    ['Asia/Barnaul', 83.8, 53.4], ['Asia/Tomsk', 85.0, 56.5], ['Asia/Novokuznetsk', 87.1, 53.8], ['Asia/Krasnoyarsk', 92.9, 56.0], ['Asia/Irkutsk', 104.3, 52.3],
    ['Asia/Chita', 113.5, 52.0], ['Asia/Yakutsk', 129.7, 62.0], ['Asia/Vladivostok', 131.9, 43.1], ['Asia/Vladivostok', 135.1, 48.5], ['Asia/Magadan', 150.8, 59.6],
    ['Asia/Sakhalin', 142.7, 47.0], ['Asia/Kamchatka', 158.7, 53.0], ['Asia/Anadyr', 177.5, 64.7],
  ],
  UKR: [['Europe/Kyiv', 30.5, 50.4], ['Europe/Kyiv', 36.2, 50.0], ['Europe/Kyiv', 35.0, 47.0], ['Europe/Simferopol', 34.1, 45.0]],
  MNG: [['Asia/Ulaanbaatar', 106.9, 47.9], ['Asia/Hovd', 91.6, 48.0]],
  COD: [['Africa/Kinshasa', 15.3, -4.3], ['Africa/Kinshasa', 18.3, 0.1], ['Africa/Lubumbashi', 27.5, -11.7], ['Africa/Lubumbashi', 25.2, 0.5], ['Africa/Lubumbashi', 23.6, -6.1]],
  ESP: [['Europe/Madrid', -3.7, 40.4], ['Europe/Madrid', 2.2, 41.4], ['Europe/Madrid', -5.9, 37.4], ['Atlantic/Canary', -15.4, 28.1]],
  PRT: [['Europe/Lisbon', -9.1, 38.7], ['Atlantic/Madeira', -16.9, 32.6], ['Atlantic/Azores', -25.7, 37.7]],
  NZL: [['Pacific/Auckland', 174.8, -36.9], ['Pacific/Auckland', 172.6, -43.5], ['Pacific/Chatham', -176.6, -44.0]],
  ECU: [['America/Guayaquil', -79.9, -2.2], ['America/Guayaquil', -78.5, -0.2], ['Pacific/Galapagos', -90.3, -0.7]],
  MYS: [['Asia/Kuala_Lumpur', 101.7, 3.1], ['Asia/Kuala_Lumpur', 102.2, 6.1], ['Asia/Kuching', 110.3, 1.5], ['Asia/Kuching', 116.1, 6.0]],
  PNG: [['Pacific/Port_Moresby', 147.2, -9.4], ['Pacific/Bougainville', 155.5, -6.2]],
  UZB: [['Asia/Tashkent', 69.3, 41.3], ['Asia/Samarkand', 67.0, 39.7], ['Asia/Samarkand', 60.6, 41.6]],
  PSE: [['Asia/Hebron', 35.1, 31.5], ['Asia/Gaza', 34.4, 31.5]],
  KIR: [['Pacific/Tarawa', 173.0, 1.4], ['Pacific/Kanton', -171.7, -2.8], ['Pacific/Kiritimati', -157.4, 1.9]],
  FSM: [['Pacific/Chuuk', 151.8, 7.4], ['Pacific/Pohnpei', 158.2, 6.9], ['Pacific/Kosrae', 163.0, 5.3]],
  PYF: [['Pacific/Tahiti', -149.6, -17.5], ['Pacific/Marquesas', -139.6, -9.0], ['Pacific/Gambier', -135.0, -23.1]],
  GRL: [['America/Nuuk', -51.7, 64.2], ['America/Scoresbysund', -22.0, 70.5], ['America/Danmarkshavn', -18.7, 76.8], ['America/Thule', -68.7, 76.5]],
};

const byRegion = (table) => Object.fromEntries(Object.entries(table).flatMap(([zone, names]) => names.split(',').map((n) => [n, zone])));

/** Admin-1 name (as in Natural Earth populated places) -> zone, then the country's default. */
export const ZONE_BY_ADM1 = {
  USA: byRegion({
    'America/Chicago': 'Alabama,Arkansas,Illinois,Iowa,Kansas,Louisiana,Minnesota,Mississippi,Missouri,Nebraska,North Dakota,Oklahoma,South Dakota,Tennessee,Texas,Wisconsin',
    'America/Denver': 'Colorado,Montana,New Mexico,Utah,Wyoming',
    'America/Boise': 'Idaho',
    'America/Phoenix': 'Arizona',
    'America/Los_Angeles': 'California,Nevada,Oregon,Washington',
    'America/Anchorage': 'Alaska',
    'Pacific/Honolulu': 'Hawaii',
    'America/Detroit': 'Michigan',
    'America/Indiana/Indianapolis': 'Indiana',
    'America/Kentucky/Louisville': 'Kentucky',
  }),
  CAN: byRegion({
    'America/Vancouver': 'British Columbia',
    'America/Edmonton': 'Alberta,Northwest Territories',
    'America/Regina': 'Saskatchewan',
    'America/Winnipeg': 'Manitoba',
    'America/Toronto': 'Ontario,Québec,Quebec',
    'America/Moncton': 'New Brunswick',
    'America/Halifax': 'Nova Scotia,Prince Edward Island',
    'America/St_Johns': 'Newfoundland and Labrador',
    'America/Whitehorse': 'Yukon',
    'America/Iqaluit': 'Nunavut',
  }),
  AUS: byRegion({
    'Australia/Sydney': 'New South Wales,Australian Capital Territory',
    'Australia/Melbourne': 'Victoria',
    'Australia/Brisbane': 'Queensland',
    'Australia/Adelaide': 'South Australia',
    'Australia/Perth': 'Western Australia',
    'Australia/Hobart': 'Tasmania',
    'Australia/Darwin': 'Northern Territory',
  }),
  BRA: byRegion({
    'America/Rio_Branco': 'Acre',
    'America/Manaus': 'Amazonas',
    'America/Boa_Vista': 'Roraima',
    'America/Porto_Velho': 'Rondônia',
    'America/Cuiaba': 'Mato Grosso',
    'America/Campo_Grande': 'Mato Grosso do Sul',
    'America/Belem': 'Pará,Amapá',
    'America/Araguaina': 'Tocantins',
    'America/Fortaleza': 'Maranhão,Piauí,Ceará,Rio Grande do Norte,Paraíba',
    'America/Recife': 'Pernambuco',
    'America/Maceio': 'Alagoas,Sergipe',
    'America/Bahia': 'Bahia',
  }),
  MEX: byRegion({
    'America/Tijuana': 'Baja California',
    'America/Mazatlan': 'Baja California Sur,Sinaloa,Nayarit',
    'America/Hermosillo': 'Sonora',
    'America/Chihuahua': 'Chihuahua',
    'America/Cancun': 'Quintana Roo',
  }),
  IDN: byRegion({
    'Asia/Pontianak': 'Kalimantan Barat,Kalimantan Tengah',
    'Asia/Makassar': 'Bali,Nusa Tenggara Barat,Nusa Tenggara Timur,Kalimantan Selatan,Kalimantan Timur,Kalimantan Utara,Sulawesi Selatan,Sulawesi Utara,Sulawesi Tengah,Sulawesi Tenggara,Sulawesi Barat,Gorontalo',
    'Asia/Jayapura': 'Maluku,Maluku Utara,Papua,Irian Jaya Barat,Papua Barat',
  }),
};

/* ---------------------------------------------------------------- admin-1 */

/** Which Natural Earth field groups an over-fragmented country into the level people expect. */
export const GROUP_BY = {
  GBR: 'geonunit',
  FRA: 'region', ITA: 'region', ESP: 'region', PHL: 'region', LVA: 'region', SVN: 'region',
  UGA: 'region', BFA: 'region', GIN: 'region', LKA: 'region', AZE: 'region',
};

export const GROUP_TYPE = {
  GBR: 'Country', FRA: 'Region', ITA: 'Region', ESP: 'Autonomous Community', PHL: 'Region', LVA: 'Planning Region',
  SVN: 'Statistical Region', UGA: 'Region', BFA: 'Region', GIN: 'Region', LKA: 'Province', AZE: 'Economic Region',
};

/** Natural Earth group value -> [ISO code, name, local name, capital, QID, wiki title] */
export const GROUPS = {
  GBR: {
    England: ['GB-ENG', 'England', '', 'London', 'Q21', 'England'],
    Scotland: ['GB-SCT', 'Scotland', 'Alba', 'Edinburgh', 'Q22', 'Scotland'],
    Wales: ['GB-WLS', 'Wales', 'Cymru', 'Cardiff', 'Q25', 'Wales'],
    'Northern Ireland': ['GB-NIR', 'Northern Ireland', 'Tuaisceart Éireann', 'Belfast', 'Q26', 'Northern Ireland'],
  },
  FRA: {
    'Auvergne-Rhône-Alpes': ['FR-ARA', 'Auvergne-Rhône-Alpes', 'Auvergne-Rhône-Alpes', 'Lyon', 'Q18338206', 'Auvergne-Rhône-Alpes'],
    'Bourgogne-Franche-Comté': ['FR-BFC', 'Bourgogne-Franche-Comté', 'Bourgogne-Franche-Comté', 'Dijon', 'Q18578267', 'Bourgogne-Franche-Comté'],
    Bretagne: ['FR-BRE', 'Brittany', 'Bretagne', 'Rennes', 'Q12130', 'Brittany (administrative region)'],
    'Centre-Val de Loire': ['FR-CVL', 'Centre-Val de Loire', 'Centre-Val de Loire', 'Orléans', 'Q13947', 'Centre-Val de Loire'],
    Corse: ['FR-COR', 'Corsica', 'Corse', 'Ajaccio', 'Q14112', 'Corsica'],
    'Grand Est': ['FR-GES', 'Grand Est', 'Grand Est', 'Strasbourg', 'Q18677983', 'Grand Est'],
    'Hauts-de-France': ['FR-HDF', 'Hauts-de-France', 'Hauts-de-France', 'Lille', 'Q18677767', 'Hauts-de-France'],
    'Île-de-France': ['FR-IDF', 'Île-de-France', 'Île-de-France', 'Paris', 'Q13917', 'Île-de-France'],
    Normandie: ['FR-NOR', 'Normandy', 'Normandie', 'Rouen', 'Q18677875', 'Normandy (administrative region)'],
    'Nouvelle-Aquitaine': ['FR-NAQ', 'Nouvelle-Aquitaine', 'Nouvelle-Aquitaine', 'Bordeaux', 'Q18678082', 'Nouvelle-Aquitaine'],
    Occitanie: ['FR-OCC', 'Occitania', 'Occitanie', 'Toulouse', 'Q18678265', 'Occitania (administrative region)'],
    'Pays de la Loire': ['FR-PDL', 'Pays de la Loire', 'Pays de la Loire', 'Nantes', 'Q16994', 'Pays de la Loire'],
    "Provence-Alpes-Côte-d'Azur": ['FR-PAC', "Provence-Alpes-Côte d'Azur", "Provence-Alpes-Côte d'Azur", 'Marseille', 'Q15104', "Provence-Alpes-Côte d'Azur"],
    Guadeloupe: ['FR-971', 'Guadeloupe', 'Guadeloupe', 'Basse-Terre', 'Q17012', 'Guadeloupe'],
    Martinique: ['FR-972', 'Martinique', 'Martinique', 'Fort-de-France', 'Q17054', 'Martinique'],
    'Guyane française': ['FR-973', 'French Guiana', 'Guyane', 'Cayenne', 'Q3769', 'French Guiana'],
    Réunion: ['FR-974', 'Réunion', 'La Réunion', 'Saint-Denis', 'Q17070', 'Réunion'],
    Mayotte: ['FR-976', 'Mayotte', 'Mayotte', 'Mamoudzou', 'Q17063', 'Mayotte'],
  },
  ITA: {
    Abruzzo: ['IT-65', 'Abruzzo', 'Abruzzo', "L'Aquila", 'Q1284', 'Abruzzo'],
    Apulia: ['IT-75', 'Apulia', 'Puglia', 'Bari', 'Q1447', 'Apulia'],
    Basilicata: ['IT-77', 'Basilicata', 'Basilicata', 'Potenza', 'Q1452', 'Basilicata'],
    Calabria: ['IT-78', 'Calabria', 'Calabria', 'Catanzaro', 'Q1458', 'Calabria'],
    Campania: ['IT-72', 'Campania', 'Campania', 'Naples', 'Q1438', 'Campania'],
    'Emilia-Romagna': ['IT-45', 'Emilia-Romagna', 'Emilia-Romagna', 'Bologna', 'Q1263', 'Emilia-Romagna'],
    'Friuli-Venezia Giulia': ['IT-36', 'Friuli-Venezia Giulia', 'Friuli-Venezia Giulia', 'Trieste', 'Q1250', 'Friuli-Venezia Giulia'],
    Lazio: ['IT-62', 'Lazio', 'Lazio', 'Rome', 'Q1282', 'Lazio'],
    Liguria: ['IT-42', 'Liguria', 'Liguria', 'Genoa', 'Q1256', 'Liguria'],
    Lombardia: ['IT-25', 'Lombardy', 'Lombardia', 'Milan', 'Q1210', 'Lombardy'],
    Marche: ['IT-57', 'Marche', 'Marche', 'Ancona', 'Q1279', 'Marche'],
    Molise: ['IT-67', 'Molise', 'Molise', 'Campobasso', 'Q1443', 'Molise'],
    Piemonte: ['IT-21', 'Piedmont', 'Piemonte', 'Turin', 'Q1216', 'Piedmont'],
    Sardegna: ['IT-88', 'Sardinia', 'Sardegna', 'Cagliari', 'Q1462', 'Sardinia'],
    Sicily: ['IT-82', 'Sicily', 'Sicilia', 'Palermo', 'Q1460', 'Sicily'],
    Toscana: ['IT-52', 'Tuscany', 'Toscana', 'Florence', 'Q1273', 'Tuscany'],
    'Trentino-Alto Adige': ['IT-32', 'Trentino-Alto Adige', 'Trentino-Alto Adige/Südtirol', 'Trento', 'Q1237', 'Trentino-Alto Adige/Südtirol'],
    Umbria: ['IT-55', 'Umbria', 'Umbria', 'Perugia', 'Q1280', 'Umbria'],
    "Valle d'Aosta": ['IT-23', 'Aosta Valley', "Valle d'Aosta", 'Aosta', 'Q1222', 'Aosta Valley'],
    Veneto: ['IT-34', 'Veneto', 'Veneto', 'Venice', 'Q1243', 'Veneto'],
  },
  ESP: {
    Andalucía: ['ES-AN', 'Andalusia', 'Andalucía', 'Seville', 'Q5783', 'Andalusia'],
    Aragón: ['ES-AR', 'Aragon', 'Aragón', 'Zaragoza', 'Q4040', 'Aragon'],
    Asturias: ['ES-AS', 'Asturias', 'Asturias', 'Oviedo', 'Q3934', 'Asturias'],
    'Islas Baleares': ['ES-IB', 'Balearic Islands', 'Illes Balears', 'Palma', 'Q5765', 'Balearic Islands'],
    'Canary Is.': ['ES-CN', 'Canary Islands', 'Canarias', 'Santa Cruz de Tenerife / Las Palmas', 'Q5813', 'Canary Islands'],
    Cantabria: ['ES-CB', 'Cantabria', 'Cantabria', 'Santander', 'Q3946', 'Cantabria'],
    'Castilla y León': ['ES-CL', 'Castile and León', 'Castilla y León', 'Valladolid', 'Q5739', 'Castile and León'],
    'Castilla-La Mancha': ['ES-CM', 'Castilla-La Mancha', 'Castilla-La Mancha', 'Toledo', 'Q5748', 'Castilla–La Mancha'],
    Cataluña: ['ES-CT', 'Catalonia', 'Catalunya', 'Barcelona', 'Q5705', 'Catalonia'],
    Valenciana: ['ES-VC', 'Valencian Community', 'Comunitat Valenciana', 'Valencia', 'Q5720', 'Valencian Community'],
    Extremadura: ['ES-EX', 'Extremadura', 'Extremadura', 'Mérida', 'Q5777', 'Extremadura'],
    Galicia: ['ES-GA', 'Galicia', 'Galicia', 'Santiago de Compostela', 'Q3908', 'Galicia (Spain)'],
    Madrid: ['ES-MD', 'Community of Madrid', 'Comunidad de Madrid', 'Madrid', 'Q5756', 'Community of Madrid'],
    Murcia: ['ES-MC', 'Region of Murcia', 'Región de Murcia', 'Murcia', 'Q5772', 'Region of Murcia'],
    'Foral de Navarra': ['ES-NC', 'Navarre', 'Navarra', 'Pamplona', 'Q4018', 'Navarre'],
    'País Vasco': ['ES-PV', 'Basque Country', 'Euskadi', 'Vitoria-Gasteiz', 'Q3995', 'Basque Country (autonomous community)'],
    'La Rioja': ['ES-RI', 'La Rioja', 'La Rioja', 'Logroño', 'Q5727', 'La Rioja'],
    Ceuta: ['ES-CE', 'Ceuta', 'Ceuta', 'Ceuta', 'Q5823', 'Ceuta'],
    Melilla: ['ES-ML', 'Melilla', 'Melilla', 'Melilla', 'Q5831', 'Melilla'],
  },
};

/** Natural Earth language column holding each country's local-script region names. */
export const LOCAL_LANG = Object.fromEntries(
  Object.entries({
    ar: 'DZA,EGY,IRQ,JOR,KWT,LBN,LBY,MAR,OMN,QAT,SAU,SYR,TUN,ARE,YEM,SDN,MRT,BHR',
    bn: 'BGD',
    de: 'DEU,AUT,CHE,LIE',
    es: 'ARG,BOL,CHL,COL,CRI,CUB,DOM,ECU,SLV,GTM,HND,MEX,NIC,PAN,PRY,PER,URY,VEN',
    fa: 'IRN,AFG',
    fr: 'SEN,MLI,NER,TCD,CMR,GAB,BEN,TGO,MDG,CIV',
    el: 'GRC,CYP',
    he: 'ISR',
    hi: 'NPL',
    hu: 'HUN',
    id: 'IDN',
    ja: 'JPN',
    ko: 'KOR,PRK',
    nl: 'NLD,BEL,SUR',
    pl: 'POL',
    pt: 'BRA,PRT,AGO,MOZ',
    ru: 'RUS,BLR,KAZ,KGZ',
    sv: 'SWE',
    tr: 'TUR',
    uk: 'UKR',
    ur: 'PAK',
    vi: 'VNM',
    zh: 'CHN,TWN',
  }).flatMap(([lang, list]) => list.split(',').map((id) => [id, lang])),
);

/** Wikipedia titles for names that would otherwise hit the wrong article. */
export const REGION_WIKI = {
  'US-GA': 'Georgia (U.S. state)',
  'US-WA': 'Washington (state)',
  'US-NY': 'New York (state)',
  'US-DC': 'Washington, D.C.',
  'PK-PB': 'Punjab, Pakistan',
  'PK-BA': 'Balochistan, Pakistan',
  'PK-SD': 'Sindh',
  'PK-KP': 'Khyber Pakhtunkhwa',
  'PK-TA': 'Federally Administered Tribal Areas',
  'PK-IS': 'Islamabad Capital Territory',
};

/**
 * Corrections to single units, keyed by Natural Earth's iso_3166_2. Natural Earth swaps the two
 * Moscow codes and describes Altai Krai as the Altai Republic; several titles are ambiguous.
 */
export const REGION_FIX = {
  'RU-MOW': { iso: 'RU-MOS', name: 'Moscow Oblast', wiki: 'Moscow Oblast' },
  'RU-MOS': { iso: 'RU-MOW', name: 'Moscow', wiki: 'Moscow', qid: 'Q649' },
  'RU-ALT': { name: 'Altai Krai', wiki: 'Altai Krai', qid: 'Q5942' },
  'RU-KAM': { name: 'Kamchatka Krai', wiki: 'Kamchatka Krai', type: 'Krai' },
  'RU-KR': { wiki: 'Republic of Karelia' },
  'RU-YEV': { name: 'Jewish Autonomous Oblast', wiki: 'Jewish Autonomous Oblast' },
  'BR-AC': { wiki: 'Acre (state)' },
  'BR-AM': { wiki: 'Amazonas (Brazilian state)' },
  'BR-DF': { name: 'Federal District', wiki: 'Federal District (Brazil)' },
  'BR-PR': { wiki: 'Paraná (state)' },
  'BR-RJ': { wiki: 'Rio de Janeiro (state)' },
  'BR-SC': { wiki: 'Santa Catarina (state)' },
  'BR-SP': { wiki: 'São Paulo (state)' },
  'MX-CHH': { wiki: 'Chihuahua (state)' },
  'MX-HID': { wiki: 'Hidalgo (state)' },
  'MX-DIF': { name: 'Mexico City', wiki: 'Mexico City' },
  'AU-VIC': { wiki: 'Victoria (state)' },
  'CA-BC': { qid: 'Q1973' },
  'CA-PE': { qid: 'Q1978' },
  'DE-HB': { name: 'Bremen', wiki: 'Bremen (state)' },
  'CN-XZ': { wiki: 'Tibet Autonomous Region' },
};

/** Display names where Natural Earth's are abbreviated or dated. */
export const REGION_NAME = {
  'PK-BA': 'Balochistan',
  'PK-SD': 'Sindh',
  'PK-KP': 'Khyber Pakhtunkhwa',
  'PK-TA': 'Federally Administered Tribal Areas',
  'PK-IS': 'Islamabad Capital Territory',
};

export const US_CAPITALS = Object.fromEntries(
  'AL:Montgomery,AK:Juneau,AZ:Phoenix,AR:Little Rock,CA:Sacramento,CO:Denver,CT:Hartford,DE:Dover,FL:Tallahassee,GA:Atlanta,HI:Honolulu,ID:Boise,IL:Springfield,IN:Indianapolis,IA:Des Moines,KS:Topeka,KY:Frankfort,LA:Baton Rouge,ME:Augusta,MD:Annapolis,MA:Boston,MI:Lansing,MN:Saint Paul,MS:Jackson,MO:Jefferson City,MT:Helena,NE:Lincoln,NV:Carson City,NH:Concord,NJ:Trenton,NM:Santa Fe,NY:Albany,NC:Raleigh,ND:Bismarck,OH:Columbus,OK:Oklahoma City,OR:Salem,PA:Harrisburg,RI:Providence,SC:Columbia,SD:Pierre,TN:Nashville,TX:Austin,UT:Salt Lake City,VT:Montpelier,VA:Richmond,WA:Olympia,WV:Charleston,WI:Madison,WY:Cheyenne,DC:Washington'
    .split(',')
    .map((pair) => pair.split(':'))
    .map(([code, city]) => [`US-${code}`, city]),
);

export const CHINA_CAPITALS = Object.fromEntries(
  'AH:Hefei,BJ:Beijing,CQ:Chongqing,FJ:Fuzhou,GS:Lanzhou,GD:Guangzhou,GX:Nanning,GZ:Guiyang,HI:Haikou,HE:Shijiazhuang,HL:Harbin,HA:Zhengzhou,HB:Wuhan,HN:Changsha,JS:Nanjing,JX:Nanchang,JL:Changchun,LN:Shenyang,NM:Hohhot,NX:Yinchuan,QH:Xining,SN:Xi\'an,SD:Jinan,SH:Shanghai,SX:Taiyuan,SC:Chengdu,TJ:Tianjin,XJ:Ürümqi,XZ:Lhasa,YN:Kunming,ZJ:Hangzhou'
    .split(',')
    .map((pair) => pair.split(':'))
    .map(([code, city]) => [`CN-${code}`, city]),
);

/* ---------------------------------------------------------------- India */

/** State name -> [ISO code, type, Hindi name, capital, QID, wiki title] */
/** Spellings in the state boundary file that differ from the official names used below. */
export const INDIA_ALIASES = {
  'Andaman & Nicobar': 'Andaman and Nicobar Islands',
  'Jammu & Kashmir': 'Jammu and Kashmir',
};

export const INDIA = {
  'Andhra Pradesh': ['IN-AP', 'State', 'आंध्र प्रदेश', 'Amaravati', 'Q1159', 'Andhra Pradesh'],
  'Arunachal Pradesh': ['IN-AR', 'State', 'अरुणाचल प्रदेश', 'Itanagar', 'Q1162', 'Arunachal Pradesh'],
  Assam: ['IN-AS', 'State', 'असम', 'Dispur', 'Q1164', 'Assam'],
  Bihar: ['IN-BR', 'State', 'बिहार', 'Patna', 'Q1165', 'Bihar'],
  Chhattisgarh: ['IN-CG', 'State', 'छत्तीसगढ़', 'Raipur', 'Q1168', 'Chhattisgarh'],
  Goa: ['IN-GA', 'State', 'गोवा', 'Panaji', 'Q1171', 'Goa'],
  Gujarat: ['IN-GJ', 'State', 'गुजरात', 'Gandhinagar', 'Q1061', 'Gujarat'],
  Haryana: ['IN-HR', 'State', 'हरियाणा', 'Chandigarh', 'Q1174', 'Haryana'],
  'Himachal Pradesh': ['IN-HP', 'State', 'हिमाचल प्रदेश', 'Shimla', 'Q1177', 'Himachal Pradesh'],
  Jharkhand: ['IN-JH', 'State', 'झारखंड', 'Ranchi', 'Q1184', 'Jharkhand'],
  Karnataka: ['IN-KA', 'State', 'कर्नाटक', 'Bengaluru', 'Q1185', 'Karnataka'],
  Kerala: ['IN-KL', 'State', 'केरल', 'Thiruvananthapuram', 'Q1186', 'Kerala'],
  'Madhya Pradesh': ['IN-MP', 'State', 'मध्य प्रदेश', 'Bhopal', 'Q1188', 'Madhya Pradesh'],
  Maharashtra: ['IN-MH', 'State', 'महाराष्ट्र', 'Mumbai', 'Q1191', 'Maharashtra'],
  Manipur: ['IN-MN', 'State', 'मणिपुर', 'Imphal', 'Q1193', 'Manipur'],
  Meghalaya: ['IN-ML', 'State', 'मेघालय', 'Shillong', 'Q1195', 'Meghalaya'],
  Mizoram: ['IN-MZ', 'State', 'मिज़ोरम', 'Aizawl', 'Q1502', 'Mizoram'],
  Nagaland: ['IN-NL', 'State', 'नागालैंड', 'Kohima', 'Q1599', 'Nagaland'],
  Odisha: ['IN-OD', 'State', 'ओडिशा', 'Bhubaneswar', 'Q22048', 'Odisha'],
  Punjab: ['IN-PB', 'State', 'पंजाब', 'Chandigarh', 'Q22424', 'Punjab, India'],
  Rajasthan: ['IN-RJ', 'State', 'राजस्थान', 'Jaipur', 'Q1437', 'Rajasthan'],
  Sikkim: ['IN-SK', 'State', 'सिक्किम', 'Gangtok', 'Q1505', 'Sikkim'],
  'Tamil Nadu': ['IN-TN', 'State', 'तमिलनाडु', 'Chennai', 'Q1445', 'Tamil Nadu'],
  Telangana: ['IN-TS', 'State', 'तेलंगाना', 'Hyderabad', 'Q677037', 'Telangana'],
  Tripura: ['IN-TR', 'State', 'त्रिपुरा', 'Agartala', 'Q1363', 'Tripura'],
  'Uttar Pradesh': ['IN-UP', 'State', 'उत्तर प्रदेश', 'Lucknow', 'Q1498', 'Uttar Pradesh'],
  Uttarakhand: ['IN-UK', 'State', 'उत्तराखंड', 'Dehradun', 'Q1499', 'Uttarakhand'],
  'West Bengal': ['IN-WB', 'State', 'पश्चिम बंगाल', 'Kolkata', 'Q1356', 'West Bengal'],
  'Andaman and Nicobar Islands': ['IN-AN', 'Union Territory', 'अंडमान और निकोबार द्वीपसमूह', 'Sri Vijaya Puram (Port Blair)', 'Q40888', 'Andaman and Nicobar Islands'],
  Chandigarh: ['IN-CH', 'Union Territory', 'चंडीगढ़', 'Chandigarh', 'Q43433', 'Chandigarh'],
  'Dadra and Nagar Haveli and Daman and Diu': ['IN-DH', 'Union Territory', 'दादरा और नगर हवेली और दमन और दीव', 'Daman', 'Q77997266', 'Dadra and Nagar Haveli and Daman and Diu'],
  Delhi: ['IN-DL', 'Union Territory', 'दिल्ली', 'New Delhi', 'Q1353', 'Delhi'],
  'Jammu and Kashmir': ['IN-JK', 'Union Territory', 'जम्मू और कश्मीर', 'Srinagar (summer), Jammu (winter)', 'Q66278313', 'Jammu and Kashmir (union territory)'],
  Ladakh: ['IN-LA', 'Union Territory', 'लद्दाख़', 'Leh', 'Q200667', 'Ladakh'],
  Lakshadweep: ['IN-LD', 'Union Territory', 'लक्षद्वीप', 'Kavaratti', 'Q26927', 'Lakshadweep'],
  Puducherry: ['IN-PY', 'Union Territory', 'पुदुच्चेरी', 'Puducherry', 'Q66743', 'Puducherry (union territory)'],
};
