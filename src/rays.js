// City → project light rays.
// A project's visitors are aggregated by IP country (see /api/v1/stats/projects
// → topCountries). Each country is mapped to one of the 15 hub cities; a thin
// animated ray then carries that attention from the hub city to the project's
// orbiting satellite. No user-identifying data is used here.

const SVG_NS = 'http://www.w3.org/2000/svg';

const COUNTRY_HUB = {
  // East / South-East Asia
  CN: 'shanghai', MN: 'shanghai', HK: 'shanghai', MO: 'shanghai',
  TW: 'tokyo', JP: 'tokyo', KR: 'tokyo', KP: 'tokyo',
  SG: 'singapore', MY: 'singapore', ID: 'singapore', TH: 'singapore', VN: 'singapore',
  PH: 'singapore', MM: 'singapore', KH: 'singapore', LA: 'singapore', BN: 'singapore',
  // Oceania
  AU: 'sydney', NZ: 'sydney', FJ: 'sydney', PG: 'sydney',
  // South / Central Asia
  IN: 'mumbai', PK: 'mumbai', BD: 'mumbai', LK: 'mumbai', NP: 'mumbai', BT: 'mumbai', MV: 'mumbai',
  KZ: 'moscow', UZ: 'moscow', KG: 'moscow', TJ: 'moscow', TM: 'moscow', AF: 'moscow',
  // Middle East
  AE: 'dubai', SA: 'dubai', QA: 'dubai', KW: 'dubai', OM: 'dubai', BH: 'dubai',
  JO: 'dubai', LB: 'dubai', SY: 'dubai', IQ: 'dubai', IR: 'dubai', IL: 'dubai', YE: 'dubai',
  TR: 'cairo', CY: 'cairo', GE: 'moscow', AM: 'moscow', AZ: 'moscow',
  // Europe
  GB: 'london', IE: 'london',
  FR: 'paris', DE: 'paris', NL: 'paris', BE: 'paris', LU: 'paris', CH: 'paris',
  AT: 'paris', IT: 'paris', ES: 'paris', PT: 'paris', GR: 'paris', SE: 'paris',
  NO: 'paris', DK: 'paris', FI: 'paris', IS: 'paris', PL: 'paris', CZ: 'paris',
  SK: 'paris', HU: 'paris', RO: 'paris', BG: 'paris', HR: 'paris', SI: 'paris',
  RS: 'paris', BA: 'paris', ME: 'paris', MK: 'paris', AL: 'paris', EE: 'paris',
  LV: 'paris', LT: 'paris', BY: 'moscow', UA: 'moscow', MD: 'moscow', RU: 'moscow',
  // Africa
  EG: 'cairo', LY: 'cairo', TN: 'cairo', DZ: 'cairo', MA: 'cairo', SD: 'cairo',
  ET: 'johannesburg', KE: 'johannesburg', UG: 'johannesburg', TZ: 'johannesburg',
  NG: 'johannesburg', GH: 'johannesburg', CI: 'johannesburg', SN: 'johannesburg',
  CM: 'johannesburg', ZA: 'johannesburg', ZW: 'johannesburg', ZM: 'johannesburg',
  BW: 'johannesburg', NA: 'johannesburg', MZ: 'johannesburg', AO: 'johannesburg',
  // Americas
  US: 'newyork', CA: 'newyork', MX: 'newyork', GL: 'newyork', CU: 'newyork',
  GT: 'newyork', CR: 'newyork', PA: 'newyork', DO: 'newyork', JM: 'newyork',
  BR: 'saopaulo', AR: 'saopaulo', CL: 'saopaulo', UY: 'saopaulo', PY: 'saopaulo',
  BO: 'saopaulo', PE: 'saopaulo', EC: 'saopaulo', CO: 'saopaulo', VE: 'saopaulo',
};

const DEFAULT_HUB = 'shanghai';

export function hubCityForCountry(countryCode) {
  const code = String(countryCode || '').trim().toUpperCase();
  return COUNTRY_HUB[code] || DEFAULT_HUB;
}

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function dist2(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export class ProjectRays {
  constructor({ svg, projectsUI, getCities }) {
    this.svg = svg;
    this.projectsUI = projectsUI;
    this.getCities = getCities;
    this.routes = [];
    this.routeKey = '';
    this.time = 0;
  }

  _build(specs) {
    if (!this.svg) return;
    this.svg.replaceChildren();
    this.routes = specs.map((spec, index) => {
      const group = svgEl('g', { class: 'project-ray-group' });
      const path = svgEl('path', { class: 'project-ray', stroke: spec.accent });
      const start = svgEl('circle', { class: 'project-ray-city', r: 1.5, fill: spec.accent });
      const pulseA = svgEl('circle', { class: 'project-ray-pulse', r: 1.8, fill: spec.accent });
      const pulseB = svgEl('circle', { class: 'project-ray-pulse', r: 1.2, fill: spec.accent, opacity: 0.55 });
      group.append(path, start, pulseA, pulseB);
      this.svg.append(group);
      return { ...spec, group, path, start, pulseA, pulseB, index };
    });
    this.routeKey = specs.map((s) => `${s.projectId}|${s.hub}|${s.weight}`).join(';');
  }

  update(dt, { orbitEnabled = false } = {}) {
    this.time += dt;
    if (!this.svg) return;
    const enabled = orbitEnabled
      && window.innerWidth > 980
      && !document.body.classList.contains('no-orbit')
      && !document.body.classList.contains('has-layer')
      && !document.body.classList.contains('projects-offline');
    this.svg.style.display = enabled ? '' : 'none';
    if (!enabled) return;

    const stats = this.projectsUI.visitStats || new Map();
    const satPositions = this.projectsUI.satPositions || new Map();
    const specs = [];
    for (const project of this.projectsUI.projects) {
      if (!satPositions.has(project.id)) continue;
      const stat = stats.get(project.id);
      const countries = Array.isArray(stat?.topCountries) ? stat.topCountries : [];
      const seenHubs = new Set();
      let picked = 0;
      for (const c of countries) {
        if (picked >= 2) break;
        if (!c || !c.countryCode) continue;
        const hub = hubCityForCountry(c.countryCode);
        if (!hub || seenHubs.has(hub)) continue;
        seenHubs.add(hub);
        specs.push({ projectId: project.id, hub, accent: project.accent || '#7ef7e4', weight: Number(c.visits) || 0 });
        picked += 1;
      }
    }
    const key = specs.map((s) => `${s.projectId}|${s.hub}|${s.weight}`).join(';');
    if (key !== this.routeKey || this.routes.length !== specs.length) this._build(specs);
    if (!this.routes.length) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svg.setAttribute('width', width);
    this.svg.setAttribute('height', height);

    const cities = this.getCities() || [];
    const cityMap = new Map();
    for (const c of cities) if (c.visible) cityMap.set(c.id, c);
    const activeId = this.projectsUI.activeProject?.id;
    const center = this.projectsUI.center;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    for (const route of this.routes) {
      const city = cityMap.get(route.hub);
      const sat = satPositions.get(route.projectId);
      if (!city || !sat) {
        route.group.style.display = 'none';
        continue;
      }
      const x0 = city.x;
      const y0 = city.y;
      const x2 = sat.x;
      const y2 = sat.y + 7; // water bubble under the badge
      const dx = x2 - x0;
      const dy = y2 - y0;
      const distance = Math.hypot(dx, dy);
      if (distance < 24 || distance > Math.max(width, height) * 1.1) {
        route.group.style.display = 'none';
        continue;
      }
      route.group.style.display = '';
      const mx = (x0 + x2) / 2;
      const my = (y0 + y2) / 2;
      const nx = -dy / distance;
      const ny = dx / distance;
      const bow = Math.min(78, Math.max(10, distance * 0.17));
      let cx = mx + nx * bow;
      let cy = my + ny * bow;
      if (center) {
        // Keep the curve outside the globe (bow away from the globe centre).
        if (dist2(cx, cy, center.x, center.y) < dist2(mx, my, center.x, center.y)) {
          cx = mx - nx * bow;
          cy = my - ny * bow;
        }
      }
      const active = route.projectId === activeId;
      route.path.setAttribute('d', `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
      route.path.classList.toggle('is-active', active);
      route.start.setAttribute('cx', x0.toFixed(1));
      route.start.setAttribute('cy', y0.toFixed(1));
      route.start.classList.toggle('is-active', active);

      const phaseA = (this.time * 0.27 + route.index * 0.113) % 1;
      const phaseB = (phaseA + 0.42) % 1;
      for (const [pulse, t, baseR] of [[route.pulseA, reduced ? 0.62 : phaseA, active ? 2.3 : 1.8], [route.pulseB, reduced ? 0.32 : phaseB, active ? 1.5 : 1.2]]) {
        const u = 1 - t;
        const px = u * u * x0 + 2 * u * t * cx + t * t * x2;
        const py = u * u * y0 + 2 * u * t * cy + t * t * y2;
        pulse.setAttribute('cx', px.toFixed(1));
        pulse.setAttribute('cy', py.toFixed(1));
        pulse.setAttribute('r', String(baseR));
        pulse.setAttribute('opacity', (0.35 + Math.sin(Math.PI * t) * 0.6).toFixed(2));
        pulse.classList.toggle('is-active', active);
      }
    }
  }
}
