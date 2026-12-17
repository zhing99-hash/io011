// ---------------------------------------------------------------------------
// ORBITAL ATLAS — data layer
// Cities, glowing links and deterministic metrics for the demo.
// ---------------------------------------------------------------------------

export const CITIES = [
  {
    id: 'beijing', name: '北京', en: 'Beijing', code: 'BJS', country: '中国', countryCode: 'CN',
    lat: 39.9042, lng: 116.4074, tz: 'Asia/Shanghai', tzLabel: 'UTC+8',
    population: '21.9M', throughput: 9.2,
    desc: '千年古都与算力中枢在此重叠。光链从华北平原出发，向东连接东京，向西抵达伦敦与纽约。',
    tags: ['东亚枢纽', '算力中心', '千年古都'],
  },
  {
    id: 'shanghai', name: '上海', en: 'Shanghai', code: 'SHA', country: '中国', countryCode: 'CN',
    lat: 31.2304, lng: 121.4737, tz: 'Asia/Shanghai', tzLabel: 'UTC+8',
    population: '24.9M', throughput: 8.7,
    desc: '长江入海口的金融港口。光链沿太平洋两岸延展，把东京、新加坡与旧金山系在同一张网上。',
    tags: ['金融港口', '太平洋门户', '长三角'],
  },
  {
    id: 'tokyo', name: '东京', en: 'Tokyo', code: 'TYO', country: '日本', countryCode: 'JP',
    lat: 35.6762, lng: 139.6503, tz: 'Asia/Tokyo', tzLabel: 'UTC+9',
    population: '37.4M', throughput: 8.1,
    desc: '全球人口最多的都会区之一，也是东亚最密集的网络节点。向北连北京，向东跨洋直达旧金山。',
    tags: ['超级都会', '太平洋节点', '创新走廊'],
  },
  {
    id: 'singapore', name: '新加坡', en: 'Singapore', code: 'SIN', country: '新加坡', countryCode: 'SG',
    lat: 1.3521, lng: 103.8198, tz: 'Asia/Singapore', tzLabel: 'UTC+8',
    population: '5.9M', throughput: 7.9,
    desc: '马六甲海峡上的十字路口。向南连悉尼，向西连孟买与迪拜，是东南亚最重要的海底光缆登陆点。',
    tags: ['海峡十字路口', '东盟枢纽', '海底光缆'],
  },
  {
    id: 'sydney', name: '悉尼', en: 'Sydney', code: 'SYD', country: '澳大利亚', countryCode: 'AU',
    lat: -33.8688, lng: 151.2093, tz: 'Australia/Sydney', tzLabel: 'UTC+11',
    population: '5.3M', throughput: 5.4,
    desc: '南半球的端点。三条光链越过赤道，分别伸向上海、东京与新加坡，把大洋洲接入全球网络。',
    tags: ['南半球端点', '大洋洲门户', '海港城市'],
  },
  {
    id: 'dubai', name: '迪拜', en: 'Dubai', code: 'DXB', country: '阿联酋', countryCode: 'AE',
    lat: 25.2048, lng: 55.2708, tz: 'Asia/Dubai', tzLabel: 'UTC+4',
    population: '3.6M', throughput: 6.8,
    desc: '连接欧亚非的转接口。向东接新加坡与孟买，向西接伦敦，向西南接开罗，二十四小时不熄灯。',
    tags: ['欧亚非转接口', '航空枢纽', '自由区'],
  },
  {
    id: 'mumbai', name: '孟买', en: 'Mumbai', code: 'BOM', country: '印度', countryCode: 'IN',
    lat: 19.0760, lng: 72.8777, tz: 'Asia/Kolkata', tzLabel: 'UTC+5:30',
    population: '21.3M', throughput: 6.5,
    desc: '印度洋北岸的增长极。光链向东连新加坡，向西经迪拜抵达伦敦，承载南亚最繁忙的数据流。',
    tags: ['印度洋增长极', '金融中心', '阿拉伯海'],
  },
  {
    id: 'moscow', name: '莫斯科', en: 'Moscow', code: 'MOW', country: '俄罗斯', countryCode: 'RU',
    lat: 55.7558, lng: 37.6173, tz: 'Europe/Moscow', tzLabel: 'UTC+3',
    population: '12.6M', throughput: 4.9,
    desc: '横跨欧亚的北向节点。两条主干光链分别向东连北京、向西连巴黎，穿越广袤的内陆时区。',
    tags: ['欧亚北向节点', '科学城', '时区枢纽'],
  },
  {
    id: 'london', name: '伦敦', en: 'London', code: 'LON', country: '英国', countryCode: 'GB',
    lat: 51.5074, lng: -0.1278, tz: 'Europe/London', tzLabel: 'UTC+0',
    population: '9.0M', throughput: 8.9,
    desc: '格林尼治子午线上的老牌枢纽。跨大西洋光缆在此登陆，向东连北京、孟买，向西连纽约。',
    tags: ['跨大西洋枢纽', '老牌金融城', '格林尼治'],
  },
  {
    id: 'paris', name: '巴黎', en: 'Paris', code: 'PAR', country: '法国', countryCode: 'FR',
    lat: 48.8566, lng: 2.3522, tz: 'Europe/Paris', tzLabel: 'UTC+1',
    population: '11.2M', throughput: 6.1,
    desc: '西欧的创意与数据走廊。光链向西北连伦敦，向东连莫斯科，向南越过地中海抵达开罗。',
    tags: ['西欧创意走廊', '时尚之都', '数据走廊'],
  },
  {
    id: 'cairo', name: '开罗', en: 'Cairo', code: 'CAI', country: '埃及', countryCode: 'EG',
    lat: 30.0444, lng: 31.2357, tz: 'Africa/Cairo', tzLabel: 'UTC+2',
    population: '21.3M', throughput: 4.2,
    desc: '尼罗河畔的非洲门户。三条光链分别通向迪拜、巴黎与约翰内斯堡，串联起两片大陆。',
    tags: ['非洲门户', '尼罗河畔', '古城'],
  },
  {
    id: 'newyork', name: '纽约', en: 'New York', code: 'NYC', country: '美国', countryCode: 'US',
    lat: 40.7128, lng: -74.0060, tz: 'America/New_York', tzLabel: 'UTC-5',
    population: '18.8M', throughput: 9.4,
    desc: '跨大西洋与跨太平洋航线的交汇点。向东跨洋连伦敦与北京，向南直抵圣保罗，是不夜的中枢。',
    tags: ['跨洋交汇点', '金融中枢', '不夜城'],
  },
  {
    id: 'sanfrancisco', name: '旧金山', en: 'San Francisco', code: 'SFO', country: '美国', countryCode: 'US',
    lat: 37.7749, lng: -122.4194, tz: 'America/Los_Angeles', tzLabel: 'UTC-8',
    population: '4.7M', throughput: 7.6,
    desc: '太平洋东岸的创新港口。两条跨洋光链分别连向上海与东京，湾区数据由此进入亚洲。',
    tags: ['太平洋创新港', '湾区', '科技走廊'],
  },
  {
    id: 'saopaulo', name: '圣保罗', en: 'São Paulo', code: 'SAO', country: '巴西', countryCode: 'BR',
    lat: -23.5505, lng: -46.6333, tz: 'America/Sao_Paulo', tzLabel: 'UTC-3',
    population: '22.4M', throughput: 5.1,
    desc: '南美最大的城市节点。光链向北连纽约，向东跨大西洋连约翰内斯堡，构成南南合作的新走廊。',
    tags: ['南美最大节点', '葡语门户', '金融中心'],
  },
  {
    id: 'johannesburg', name: '约翰内斯堡', en: 'Johannesburg', code: 'JNB', country: '南非', countryCode: 'ZA',
    lat: -26.2041, lng: 28.0473, tz: 'Africa/Johannesburg', tzLabel: 'UTC+2',
    population: '6.2M', throughput: 3.8,
    desc: '非洲南端的金融中心。向北连开罗，向西跨洋连圣保罗，是非洲大陆最靠南的发光节点。',
    tags: ['非洲南端', '金融中心', '黄金之城'],
  },
];

// 25 glowing links. Order is irrelevant; arcs are undirected.
export const LINKS = [
  ['beijing', 'london'],
  ['beijing', 'newyork'],
  ['beijing', 'tokyo'],
  ['beijing', 'singapore'],
  ['beijing', 'moscow'],
  ['shanghai', 'tokyo'],
  ['shanghai', 'singapore'],
  ['shanghai', 'sanfrancisco'],
  ['shanghai', 'sydney'],
  ['tokyo', 'sanfrancisco'],
  ['tokyo', 'sydney'],
  ['singapore', 'sydney'],
  ['singapore', 'mumbai'],
  ['singapore', 'dubai'],
  ['mumbai', 'dubai'],
  ['mumbai', 'london'],
  ['dubai', 'london'],
  ['dubai', 'cairo'],
  ['cairo', 'paris'],
  ['cairo', 'johannesburg'],
  ['paris', 'london'],
  ['london', 'newyork'],
  ['newyork', 'saopaulo'],
  ['saopaulo', 'johannesburg'],
  ['moscow', 'paris'],
];

export const cityById = Object.fromEntries(CITIES.map((c) => [c.id, c]));

// --- deterministic pseudo-random helpers -----------------------------------
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- great-circle distance / link latency ----------------------------------
const RAD = Math.PI / 180;

export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export function linkLatency(a, b) {
  const jitter = (hashString(a.id + b.id) % 9) - 4;
  return Math.max(9, Math.round(distanceKm(a, b) / 215 + 9 + jitter));
}

export function connectionsOf(cityId) {
  const city = cityById[cityId];
  return LINKS
    .filter(([a, b]) => a === cityId || b === cityId)
    .map(([a, b]) => {
      const other = cityById[a === cityId ? b : a];
      return { city: other, latency: linkLatency(city, other) };
    })
    .sort((x, y) => x.latency - y.latency);
}

export function avgLatencyOf(cityId) {
  const list = connectionsOf(cityId);
  return Math.round(list.reduce((sum, l) => sum + l.latency, 0) / list.length);
}

export function networkAvgLatency() {
  const values = LINKS.map(([a, b]) => linkLatency(cityById[a], cityById[b]));
  return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
}

// --- 24h traffic series (Tbps) ---------------------------------------------
export function trafficSeries(city) {
  const rand = mulberry32(hashString(city.id) ^ 0x9e3779b9);
  const phase = rand() * Math.PI * 2;
  const base = 0.34 + rand() * 0.1;
  const trend = 0.0018 + rand() * 0.004;
  const points = [];
  let prev = base;
  for (let i = 0; i < 24; i += 1) {
    const seasonal = 0.11 * Math.sin((i / 24) * Math.PI * 2 + phase)
      + 0.045 * Math.sin((i / 24) * Math.PI * 4 + phase * 1.7);
    const noise = (rand() - 0.5) * 0.06;
    const raw = Math.min(0.96, Math.max(0.2, base + trend * i + seasonal + noise));
    prev = prev * 0.25 + raw * 0.75;
    points.push(prev * city.throughput * 1.16);
  }
  return points;
}

export function formatCoords(lat, lng) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lng).toFixed(2)}°${ew}`;
}

export function localTimeParts(timeZone, date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '00';
  return { h: get('hour'), m: get('minute'), s: get('second') };
}

export function localDateLabel(timeZone, date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone, month: 'long', day: 'numeric', weekday: 'short',
  }).format(date);
}

export function tzOffsetLabel(timeZone, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    return raw.replace('GMT', 'UTC');
  } catch {
    return 'UTC';
  }
}
