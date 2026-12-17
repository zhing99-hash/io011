// Coarse, region-level visitor geolocation.
// Never stores raw IPs: the IP is used transiently for lookup, then discarded.
// Resolution order (GEO_PROVIDER=auto): trusted edge headers -> ipwho.is -> timezone hint.

import { isPrivateIp } from './util.mjs';

const TZ_FALLBACK = {
  'Asia/Shanghai': { country: 'China', countryCode: 'CN', region: '上海市', city: '上海', lat: 31.2304, lng: 121.4737 },
  'Asia/Chongqing': { country: 'China', countryCode: 'CN', region: '重庆市', city: '重庆', lat: 29.563, lng: 106.5516 },
  'Asia/Hong_Kong': { country: 'China', countryCode: 'CN', region: '香港特别行政区', city: '香港', lat: 22.3193, lng: 114.1694 },
  'Asia/Macau': { country: 'China', countryCode: 'CN', region: '澳门特别行政区', city: '澳门', lat: 22.1987, lng: 113.5439 },
  'Asia/Taipei': { country: 'China', countryCode: 'CN', region: '台湾省', city: '台北', lat: 25.033, lng: 121.5654 },
  'Asia/Tokyo': { country: 'Japan', countryCode: 'JP', region: 'Tokyo', city: 'Tokyo', lat: 35.6762, lng: 139.6503 },
  'Asia/Seoul': { country: 'South Korea', countryCode: 'KR', region: 'Seoul', city: 'Seoul', lat: 37.5665, lng: 126.978 },
  'Asia/Singapore': { country: 'Singapore', countryCode: 'SG', region: 'Singapore', city: 'Singapore', lat: 1.3521, lng: 103.8198 },
  'Asia/Kolkata': { country: 'India', countryCode: 'IN', region: 'Maharashtra', city: 'Mumbai', lat: 19.076, lng: 72.8777 },
  'Asia/Calcutta': { country: 'India', countryCode: 'IN', region: 'Maharashtra', city: 'Mumbai', lat: 19.076, lng: 72.8777 },
  'Asia/Dubai': { country: 'United Arab Emirates', countryCode: 'AE', region: 'Dubai', city: 'Dubai', lat: 25.2048, lng: 55.2708 },
  'Asia/Bangkok': { country: 'Thailand', countryCode: 'TH', region: 'Bangkok', city: 'Bangkok', lat: 13.7563, lng: 100.5018 },
  'Asia/Jakarta': { country: 'Indonesia', countryCode: 'ID', region: 'Jakarta', city: 'Jakarta', lat: -6.2088, lng: 106.8456 },
  'Asia/Kuala_Lumpur': { country: 'Malaysia', countryCode: 'MY', region: 'Kuala Lumpur', city: 'Kuala Lumpur', lat: 3.139, lng: 101.6869 },
  'Asia/Manila': { country: 'Philippines', countryCode: 'PH', region: 'Metro Manila', city: 'Manila', lat: 14.5995, lng: 120.9842 },
  'Asia/Ho_Chi_Minh': { country: 'Vietnam', countryCode: 'VN', region: 'Ho Chi Minh', city: 'Ho Chi Minh City', lat: 10.8231, lng: 106.6297 },
  'Asia/Tashkent': { country: 'Uzbekistan', countryCode: 'UZ', region: 'Tashkent', city: 'Tashkent', lat: 41.2995, lng: 69.2401 },
  'Europe/London': { country: 'United Kingdom', countryCode: 'GB', region: 'England', city: 'London', lat: 51.5074, lng: -0.1278 },
  'Europe/Paris': { country: 'France', countryCode: 'FR', region: 'Ile-de-France', city: 'Paris', lat: 48.8566, lng: 2.3522 },
  'Europe/Berlin': { country: 'Germany', countryCode: 'DE', region: 'Berlin', city: 'Berlin', lat: 52.52, lng: 13.405 },
  'Europe/Madrid': { country: 'Spain', countryCode: 'ES', region: 'Madrid', city: 'Madrid', lat: 40.4168, lng: -3.7038 },
  'Europe/Moscow': { country: 'Russia', countryCode: 'RU', region: 'Moscow', city: 'Moscow', lat: 55.7558, lng: 37.6173 },
  'Europe/Amsterdam': { country: 'Netherlands', countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', lat: 52.3676, lng: 4.9041 },
  'Europe/Zurich': { country: 'Switzerland', countryCode: 'CH', region: 'Zurich', city: 'Zurich', lat: 47.3769, lng: 8.5417 },
  'Europe/Stockholm': { country: 'Sweden', countryCode: 'SE', region: 'Stockholm', city: 'Stockholm', lat: 59.3293, lng: 18.0686 },
  'Africa/Cairo': { country: 'Egypt', countryCode: 'EG', region: 'Cairo', city: 'Cairo', lat: 30.0444, lng: 31.2357 },
  'Africa/Johannesburg': { country: 'South Africa', countryCode: 'ZA', region: 'Gauteng', city: 'Johannesburg', lat: -26.2041, lng: 28.0473 },
  'Africa/Lagos': { country: 'Nigeria', countryCode: 'NG', region: 'Lagos', city: 'Lagos', lat: 6.5244, lng: 3.3792 },
  'America/New_York': { country: 'United States', countryCode: 'US', region: 'New York', city: 'New York', lat: 40.7128, lng: -74.006 },
  'America/Chicago': { country: 'United States', countryCode: 'US', region: 'Illinois', city: 'Chicago', lat: 41.8781, lng: -87.6298 },
  'America/Denver': { country: 'United States', countryCode: 'US', region: 'Colorado', city: 'Denver', lat: 39.7392, lng: -104.9903 },
  'America/Los_Angeles': { country: 'United States', countryCode: 'US', region: 'California', city: 'San Francisco', lat: 37.7749, lng: -122.4194 },
  'America/Toronto': { country: 'Canada', countryCode: 'CA', region: 'Ontario', city: 'Toronto', lat: 43.6532, lng: -79.3832 },
  'America/Vancouver': { country: 'Canada', countryCode: 'CA', region: 'British Columbia', city: 'Vancouver', lat: 49.2827, lng: -123.1207 },
  'America/Mexico_City': { country: 'Mexico', countryCode: 'MX', region: 'Mexico City', city: 'Mexico City', lat: 19.4326, lng: -99.1332 },
  'America/Sao_Paulo': { country: 'Brazil', countryCode: 'BR', region: 'Sao Paulo', city: 'Sao Paulo', lat: -23.5505, lng: -46.6333 },
  'America/Argentina/Buenos_Aires': { country: 'Argentina', countryCode: 'AR', region: 'Buenos Aires', city: 'Buenos Aires', lat: -34.6037, lng: -58.3816 },
  'Australia/Sydney': { country: 'Australia', countryCode: 'AU', region: 'New South Wales', city: 'Sydney', lat: -33.8688, lng: 151.2093 },
  'Australia/Melbourne': { country: 'Australia', countryCode: 'AU', region: 'Victoria', city: 'Melbourne', lat: -37.8136, lng: 144.9631 },
  'Pacific/Auckland': { country: 'New Zealand', countryCode: 'NZ', region: 'Auckland', city: 'Auckland', lat: -36.8485, lng: 174.7633 },
};

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function safeDecode(value) {
  if (typeof value !== 'string') return '';
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return value.trim();
  }
}

function cleanRegion(region) {
  if (!region) return null;
  const lat = num(region.lat);
  const lng = num(region.lng);
  const countryCode = String(region.countryCode || '').toUpperCase().slice(0, 2) || null;
  return {
    country: region.country || countryCode || 'Unknown',
    countryCode,
    region: region.region || null,
    city: region.city || null,
    lat: lat !== null && lat >= -90 && lat <= 90 ? lat : null,
    lng: lng !== null && lng >= -180 && lng <= 180 ? lng : null,
    source: region.source || 'unknown',
  };
}

export function regionFromEdgeHeaders(headers) {
  const h = headers || {};
  const cfCountry = String(h['cf-ipcountry'] || '').toUpperCase();
  if (cfCountry) {
    return cleanRegion({
      country: cfCountry,
      countryCode: cfCountry,
      region: safeDecode(h['cf-region'] || ''),
      city: safeDecode(h['cf-city'] || ''),
      lat: h['cf-iplatitude'],
      lng: h['cf-iplongitude'],
      source: 'edge-headers',
    });
  }
  const vCountry = String(h['x-vercel-ip-country'] || '').toUpperCase();
  if (vCountry) {
    return cleanRegion({
      country: vCountry,
      countryCode: vCountry,
      region: safeDecode(h['x-vercel-ip-country-region'] || ''),
      city: safeDecode(h['x-vercel-ip-city'] || ''),
      lat: h['x-vercel-ip-latitude'],
      lng: h['x-vercel-ip-longitude'],
      source: 'edge-headers',
    });
  }
  return null;
}

export function regionFromTimeZone(timeZone) {
  const hit = TZ_FALLBACK[timeZone];
  return hit ? cleanRegion({ ...hit, source: 'timezone' }) : null;
}

export function createGeoResolver(config, { fetchImpl = fetch } = {}) {
  const cache = new Map(); // key -> { value, expiresAt }
  const inflight = new Map();
  const ttlMs = 24 * 3600_000;
  const provider = config.geoProvider;

  async function lookup(key) {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    if (inflight.has(key)) return inflight.get(key);
    const url = key === 'self' ? 'https://ipwho.is/' : `https://ipwho.is/${encodeURIComponent(key)}`;
    const task = (async () => {
      const res = await fetchImpl(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'io011-atlas/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`ipwho.is HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.success === false) throw new Error('ipwho.is lookup failed');
      const value = cleanRegion({
        country: data.country,
        countryCode: data.country_code,
        region: data.region,
        city: data.city,
        lat: data.latitude,
        lng: data.longitude,
        source: 'ip',
      });
      if (cache.size > 2000) cache.clear();
      cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })().finally(() => inflight.delete(key));
    inflight.set(key, task);
    return task;
  }

  return {
    provider,
    async resolve({ headers = {}, ip = '', timezone = '' } = {}) {
      if (provider === 'off') {
        return regionFromTimeZone(timezone);
      }

      if (config.trustGeoHeaders) {
        const edge = regionFromEdgeHeaders(headers);
        if (edge) return edge;
      }

      if (provider === 'auto' || provider === 'ipwhois') {
        try {
          const key = isPrivateIp(ip) ? 'self' : ip;
          const region = await lookup(key);
          if (region) return region;
        } catch {
          // fall through to timezone hint
        }
      }

      if (provider === 'headers') {
        const edge = config.trustGeoHeaders ? regionFromEdgeHeaders(headers) : null;
        if (edge) return edge;
      }

      return regionFromTimeZone(timezone);
    },
    _cache: cache,
  };
}
