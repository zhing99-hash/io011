// ---------------------------------------------------------------------------
// ORBITAL ATLAS — WebGL globe
// Three.js scene: textured Earth, atmosphere, stars, orbit ring, glowing arcs.
// Rotation / hover / drag / zoom logic lives here; DOM markers are in main.js.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { CITIES, LINKS, cityById, hashString, mulberry32 } from './data.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Latitude / longitude → position matching Three.js SphereGeometry UVs. */
export function latLngToVector3(lat, lng, radius = 1) {
  const phi = (90 - lat) * DEG;
  const theta = (lng + 180) * DEG;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function shortestAngle(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function slerpUnit(a, b, t) {
  const omega = Math.acos(clamp(a.dot(b), -1, 1));
  if (omega < 1e-5) return a.clone();
  const so = Math.sin(omega);
  return a.clone().multiplyScalar(Math.sin((1 - t) * omega) / so)
    .add(b.clone().multiplyScalar(Math.sin(t * omega) / so));
}

function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(214,255,249,0.9)');
  g.addColorStop(0.4, 'rgba(112,241,226,0.28)');
  g.addColorStop(1, 'rgba(112,241,226,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const EARTH_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_FRAGMENT = /* glsl */ `
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uSpec;
  uniform vec3 uSunDir;
  uniform float uAtmosphere;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 L = normalize(uSunDir);

    float ndl = dot(N, L);
    float lit = smoothstep(-0.22, 0.52, ndl);

    // Midnight-marble grade: desaturate a touch, cool the palette, deepen oceans.
    vec3 dayRaw = texture2D(uDay, vUv).rgb;
    float lum = dot(dayRaw, vec3(0.299, 0.587, 0.114));
    vec3 day = mix(vec3(lum), dayRaw, 0.82);
    day *= vec3(0.58, 0.84, 1.08);
    day = pow(max(day, 0.0), vec3(1.14));

    // Subtle teal lift in the oceans, warm lift on land.
    vec3 oceanTint = vec3(0.012, 0.060, 0.110) * (1.0 - smoothstep(0.02, 0.12, lum));
    vec3 col = day * (0.15 + 1.22 * lit) + oceanTint * (0.35 + 0.65 * lit);

    // Soft highlight roll-off so ice caps and bright deserts keep their detail.
    col = col / (1.0 + col * 0.14);

    // Warm band along the terminator.
    float term = smoothstep(-0.18, 0.15, ndl) * (1.0 - smoothstep(0.12, 0.55, ndl));
    col += vec3(0.85, 0.42, 0.18) * term * 0.09;

    // City lights on the night side (and faintly on the lit side).
    vec3 nightRaw = texture2D(uNight, vUv).rgb;
    float lights = smoothstep(0.20, 0.90, max(nightRaw.r, max(nightRaw.g, nightRaw.b)));
    col += vec3(1.0, 0.62, 0.30) * lights * (0.42 + 0.95 * (1.0 - lit));

    // Ocean sun glint.
    float ocean = texture2D(uSpec, vUv).r;
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), 56.0) * ocean * lit;
    col += vec3(0.34, 0.68, 0.95) * spec * 0.62;

    // Atmospheric limb.
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col += vec3(0.20, 0.58, 0.84) * fres * (0.55 + 0.55 * uAtmosphere);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const ATMOS_VERTEX = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMOS_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    // Distance from Earth's centre to the view ray through this pixel:
    // 1.0 at the planet's limb, growing to the shell radius at the outer edge.
    // Mapping that to a falloff removes the hard "soap bubble" edge and keeps
    // the glow hugged tightly around the planet.
    vec3 rd = normalize(vPosW - cameraPosition);
    float impact = length(cross(cameraPosition, rd));
    float t = clamp((impact - 1.0) / 0.175, 0.0, 1.0);
    float halo = pow(1.0 - t, 2.7);
    float haze = pow(1.0 - t, 1.2) * 0.16;
    float a = (halo * 0.95 + haze) * uIntensity * 0.72;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

const ARC_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ARC_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uSpeed;
  uniform float uTail;
  uniform float uOpacity;
  uniform float uSelected;
  uniform float uBase;
  uniform float uGain;
  uniform vec3 uColor;
  uniform vec3 uHighlight;
  varying vec2 vUv;

  float packet(float head, float x) {
    float d = head - x;
    return step(0.0, d) * (1.0 - smoothstep(0.0, uTail, d));
  }

  void main() {
    float headA = fract(uTime * uSpeed + uPhase);
    float headB = fract(headA + 0.52 + uPhase * 0.31);
    float trail = max(packet(headA, vUv.x), packet(headB, vUv.x) * 0.58);
    trail = pow(trail, 1.5);

    float fade = smoothstep(0.0, 0.035, vUv.x) * (1.0 - smoothstep(0.965, 1.0, vUv.x));
    float glow = clamp((uBase + trail * uGain) * uOpacity * fade, 0.0, 1.0);

    vec3 baseCol = mix(uColor, uHighlight, uSelected);
    vec3 col = mix(baseCol, vec3(1.0, 0.96, 0.88), trail * (0.30 + 0.40 * uSelected));

    gl_FragColor = vec4(col, glow);
    #include <colorspace_fragment>
  }
`;

export class GlobeScene {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.onStateChange = () => {};

    // Renderer ---------------------------------------------------------------
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // Scene & camera ---------------------------------------------------------
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 140);
    this.camera.position.set(0, 0.22, 4.8);
    this.camera.lookAt(0, 0, 0);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    // Globe world ------------------------------------------------------------
    this.world = new THREE.Group();
    // Yaw first (around the planet's polar axis), then pitch around the
    // camera-facing horizontal axis: this keeps drags intuitive and lets a
    // focused city land in the middle of the view.
    this.world.rotation.order = 'XYZ';
    this.scene.add(this.world);

    this.initialLng = 104;
    this.initialYaw = -Math.PI / 2 - this.initialLng * DEG;
    this.initialPitch = 0.18;
    this.yaw = this.initialYaw;
    this.pitch = this.initialPitch;
    this.autoSpeed = 0.055;
    this.autoOn = !reducedMotion;
    this.projectHover = false;

    // Interaction state --------------------------------------------------------
    this.hoverGlobe = false;
    this.markerHover = false;
    this.hoverId = null;
    this.activeId = null;
    this.dragging = false;
    this.activePointer = null;
    this.lastX = 0;
    this.lastY = 0;
    this.lastT = 0;
    this.inertiaY = 0;
    this.inertiaP = 0;
    this.focus = null;
    this.layerOpen = false;
    this.zoomTarget = 1;

    this.view = { x: 0, y: 0, dist: 4.8, tx: 0, ty: 0, tdist: 4.8 };
    this._snapView = true;
    this.stageFrame = null;
    this.visitorBeam = null;

    // Shared clock & scratch objects --------------------------------------------
    this.time = 0;
    this.clockUniform = { value: 0 };
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._proj = new THREE.Vector3();
    this._glowBoost = 0;

    // Construct scene pieces ------------------------------------------------------
    this.hitSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.045, 32, 24),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.scene.add(this.hitSphere);

    this.buildStars();
    this.buildEarth();
    this.buildOrbit();
    this.buildArcs();
    this.buildCityBeacons();

    // State for cities -------------------------------------------------------------
    this.cityStates = CITIES.map((c) => ({ id: c.id, pos: latLngToVector3(c.lat, c.lng, 1.012) }));

    this.bindEvents();

    const aspect = this.width / this.height;
    this.setSize(this.width, this.height);
    this._snapView = true;
    this.updateCamera(0, true);

    this.ready = false;
    this.readyPromise = this.loadTextures();

    // Start idle loop-friendly animation only after textures are requested.
    this._last = performance.now();
    void aspect;
  }

  // ---------------------------------------------------------------------------
  // Scene construction
  // ---------------------------------------------------------------------------

  buildStars() {
    this.stars = new THREE.Group();
    this.scene.add(this.stars);

    const rand = mulberry32(20261215);
    const shells = [
      { count: 950, size: 0.085, opacity: 0.72, rMin: 32, rMax: 68 },
      { count: 170, size: 0.18, opacity: 0.85, rMin: 30, rMax: 58 },
    ];
    const palette = [
      new THREE.Color('#d9efff'),
      new THREE.Color('#9fd8ff'),
      new THREE.Color('#ffffff'),
      new THREE.Color('#ffd9ae'),
      new THREE.Color('#8ef0e3'),
    ];

    shells.forEach((shell) => {
      const positions = new Float32Array(shell.count * 3);
      const colors = new Float32Array(shell.count * 3);
      for (let i = 0; i < shell.count; i += 1) {
        const u = rand();
        const v = rand();
        const theta = u * TAU;
        const phi = Math.acos(2 * v - 1);
        const r = shell.rMin + rand() * (shell.rMax - shell.rMin);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi);
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        const c = palette[Math.floor(rand() * palette.length)];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({
        size: shell.size,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: shell.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      this.stars.add(points);
    });
  }

  buildEarth() {
    this.earthGroup = new THREE.Group();
    this.world.add(this.earthGroup);

    this.earthUniforms = {
      uDay: { value: null },
      uNight: { value: null },
      uSpec: { value: null },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.42, 0.8).normalize() },
      uAtmosphere: { value: 0.5 },
    };

    this.earthMaterial = new THREE.ShaderMaterial({
      uniforms: this.earthUniforms,
      vertexShader: EARTH_VERTEX,
      fragmentShader: EARTH_FRAGMENT,
    });

    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 80), this.earthMaterial);
    this.earth.frustumCulled = false;
    this.earthGroup.add(this.earth);

    // Clouds (additive, very subtle)
    this.cloudUniforms = {
      uMap: { value: null },
      uSunDir: this.earthUniforms.uSunDir,
      uOpacity: { value: 0.16 },
    };
    this.cloudMaterial = new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      vertexShader: EARTH_VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uSunDir;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vPosW;
        void main() {
          vec4 c = texture2D(uMap, vUv);
          float ndl = dot(normalize(vNormalW), normalize(uSunDir));
          float lit = 0.25 + 0.75 * smoothstep(-0.25, 0.55, ndl);
          float a = c.a * uOpacity * lit;
          gl_FragColor = vec4(vec3(0.72, 0.9, 1.0) * c.rgb, a);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(1.006, 96, 64), this.cloudMaterial);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = 1;
    this.earthGroup.add(this.clouds);

    // Atmosphere shell
    this.atmoUniforms = {
      uColor: { value: new THREE.Color('#4fcdec') },
      uIntensity: { value: 1 },
    };
    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.17, 64, 48),
      new THREE.ShaderMaterial({
        uniforms: this.atmoUniforms,
        vertexShader: ATMOS_VERTEX,
        fragmentShader: ATMOS_FRAGMENT,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.atmosphere.renderOrder = 2;
    this.atmosphere.frustumCulled = false;
    this.scene.add(this.atmosphere);
  }

  buildOrbit() {
    this.orbit = new THREE.Group();
    this.orbit.rotation.set(1.12, 0.0, -0.42);
    this.scene.add(this.orbit);

    const makeCircle = (radius, segments = 180) => {
      const pts = [];
      for (let i = 0; i < segments; i += 1) {
        const a = (i / segments) * TAU;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
      }
      return new THREE.BufferGeometry().setFromPoints(pts);
    };

    const mainGeo = makeCircle(1.42);
    const mainMat = new THREE.LineBasicMaterial({
      color: 0x7ef7e4,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.orbit.add(new THREE.LineLoop(mainGeo, mainMat));

    const outerGeo = makeCircle(1.62);
    const outerMat = new THREE.LineDashedMaterial({
      color: 0x86c9ff,
      transparent: true,
      opacity: 0.18,
      dashSize: 0.02,
      gapSize: 0.055,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outer = new THREE.LineLoop(outerGeo, outerMat);
    outer.computeLineDistances();
    this.orbit.add(outer);

    this.orbitSatellite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color: 0xc8fff6,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.orbitSatellite.scale.setScalar(0.2);
    this.orbit.add(this.orbitSatellite);
  }

  buildArcs() {
    this.arcs = [];
    const colorA = new THREE.Color('#6ff5e2');
    const colorB = new THREE.Color('#ffb86b');

    const makeMaterial = (shared, phase, speed, tail, base, gain) => new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.clockUniform,
        uPhase: { value: phase },
        uSpeed: { value: speed },
        uTail: { value: tail },
        uOpacity: shared.opacity,
        uSelected: shared.selected,
        uBase: { value: base },
        uGain: { value: gain },
        uColor: { value: colorA },
        uHighlight: { value: colorB },
      },
      vertexShader: ARC_VERTEX,
      fragmentShader: ARC_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    LINKS.forEach(([aId, bId], index) => {
      const a = cityById[aId];
      const b = cityById[bId];
      const start = latLngToVector3(a.lat, a.lng, 1).normalize();
      const end = latLngToVector3(b.lat, b.lng, 1).normalize();
      const omega = Math.acos(clamp(start.dot(end), -1, 1));
      const height = 0.06 + omega * 0.175;
      const baseRadius = 1.012;

      const pts = [];
      const N = 96;
      for (let i = 0; i <= N; i += 1) {
        const t = i / N;
        const p = slerpUnit(start, end, t);
        p.multiplyScalar(baseRadius + Math.sin(Math.PI * t) * height);
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);

      const rand = mulberry32(hashString(aId + bId) ^ (index * 2654435761));
      const phase = rand();
      const speed = 0.062 + rand() * 0.05;
      const tail = 0.13 + rand() * 0.06;

      const shared = { opacity: { value: 0.62 }, selected: { value: 0 } };
      const coreMat = makeMaterial(shared, phase, speed, tail, 0.62, 1.7);
      const glowMat = makeMaterial(shared, phase, speed, tail, 0.08, 0.6);

      const core = new THREE.Mesh(new THREE.TubeGeometry(curve, 110, 0.0031, 5, false), coreMat);
      const glow = new THREE.Mesh(new THREE.TubeGeometry(curve, 110, 0.013, 6, false), glowMat);
      core.renderOrder = 3;
      glow.renderOrder = 2;
      core.frustumCulled = false;
      glow.frustumCulled = false;

      const group = new THREE.Group();
      group.add(glow, core);
      this.world.add(group);

      this.arcs.push({
        a: aId,
        b: bId,
        shared,
        opacity: 0.62,
        selected: 0,
        mats: [coreMat, glowMat],
      });
    });
  }

  buildCityBeacons() {
    const tex = makeGlowTexture();
    this.beacons = new Map();
    CITIES.forEach((city) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex,
        color: 0xa9fff3,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }));
      sprite.position.copy(latLngToVector3(city.lat, city.lng, 1.016));
      sprite.scale.setScalar(0.075);
      this.world.add(sprite);
      this.beacons.set(city.id, sprite);
    });
  }

  loadTextures() {
    const loader = new THREE.TextureLoader();
    const load = (url, srgb = true) => new Promise((resolve, reject) => {
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.anisotropy = Math.min(8, this.maxAnisotropy);
          tex.wrapS = THREE.RepeatWrapping;
          resolve(tex);
        },
        undefined,
        () => reject(new Error(`贴图加载失败：${url}`)),
      );
    });

    return Promise.all([
      load('/textures/earth_atmos_2048.jpg', true),
      load('/textures/earth_lights_2048.png', true),
      load('/textures/earth_specular_2048.jpg', false),
      load('/textures/earth_clouds_1024.png', true),
    ]).then(([day, night, spec, clouds]) => {
      this.earthUniforms.uDay.value = day;
      this.earthUniforms.uNight.value = night;
      this.earthUniforms.uSpec.value = spec;
      this.cloudUniforms.uMap.value = clouds;
      this.ready = true;
      this.onStateChange();
      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // Sizing & camera framing
  // ---------------------------------------------------------------------------

  setSize(width, height) {
    this.width = width;
    this.height = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.computeTargets();
    this._snapView = true;
    this.updateCamera(0, true);
  }

  computeTargets() {
    const W = this.width;
    const H = this.height;
    const aspect = W / H;
    const mobile = W <= 980;
    const baseDist = 4.8 * Math.max(1, 0.82 / aspect);
    let offsetX;
    let offsetY;
    let dist = baseDist * this.zoomTarget;

    if (mobile) {
      offsetX = 0;
      if (this.layerOpen) {
        // Shorter phones need the globe pushed a little higher so the focused
        // city and its label stay clear of the bottom sheet.
        offsetY = H < 760 ? 0.21 * H : 0.165 * H;
        dist *= 1.08;
      } else {
        // The project rail is laid out above the globe on phones/tablets and
        // the slogan dock sits below it. Fit the globe into that gap.
        const frame = this.stageFrame;
        const top = clamp(frame ? frame.top : H * 0.42, 70, H * 0.82);
        const bottom = clamp(frame ? frame.bottom : H - 70, top + 110, H - 36);
        const avail = Math.max(110, bottom - top);
        const f = (H / 2) / Math.tan((this.camera.fov * Math.PI / 180) / 2);
        const rpx = clamp(avail * 0.41, 86, 200);
        const centerY = top + avail / 2 + 2;
        offsetY = H / 2 - centerY;
        dist = Math.sqrt(1 + (f / rpx) ** 2) * this.zoomTarget;
      }
    } else {
      const narrow = W < 1300;
      const closedShift = narrow ? (W < 1180 ? 0.15 : 0.115) : 0.055;
      offsetX = this.layerOpen
        ? (narrow ? 0.064 : 0.055) * W
        : -closedShift * W;
      if (this.layerOpen) {
        offsetY = 0;
        dist *= 1.12;
      } else {
        // Fit the globe (plus room for its satellite ring) between the
        // visitor HUD / project card panel and the bottom slogan dock.
        const frame = this.stageFrame || { top: 96, bottom: H * 0.72, left: 0, right: W };
        const top = frame.top;
        const bottom = Math.max(top + 180, frame.bottom);
        const left = frame.left;
        const right = frame.right;
        const f = (H / 2) / Math.tan((this.camera.fov * Math.PI / 180) / 2);
        const centerX = Number.isFinite(frame.centerX) ? frame.centerX : W / 2 - offsetX;
        offsetX = W / 2 - centerX;
        const availV = bottom - top;
        const orbitMarginY = 56;
        const rpx = clamp(Math.min(
          availV / 2 - orbitMarginY - 4,
          centerX - left - 14,
          right - centerX - 14,
          W * 0.42,
        ), 118, 360);
        const centerY = top + availV / 2;
        offsetY = H / 2 - centerY;
        dist = Math.sqrt(1 + (f / rpx) ** 2) * this.zoomTarget;
      }
    }

    // Zooming out is limited, zooming in is allowed up to 1.45×.
    this.view.tx = offsetX;
    this.view.ty = offsetY;
    this.view.tdist = dist;
  }

  updateCamera(dt, snap = false) {
    const v = this.view;
    if (snap) {
      v.x = v.tx;
      v.y = v.ty;
      v.dist = v.tdist;
    } else {
      const k = 1 - Math.exp(-dt * 3.6);
      const kz = 1 - Math.exp(-dt * 6.5);
      v.x += (v.tx - v.x) * k;
      v.y += (v.ty - v.y) * k;
      v.dist += (v.tdist - v.dist) * kz;
    }
    this.camera.position.set(0, 0.22, v.dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.aspect = this.width / this.height;
    this.camera.setViewOffset(this.width, this.height, v.x, v.y, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  // ---------------------------------------------------------------------------
  // Public control API
  // ---------------------------------------------------------------------------

  setAutoOn(on) {
    this.autoOn = on;
    this.emit();
  }

  setLayerOpen(open) {
    if (this.layerOpen === open) return;
    this.layerOpen = open;
    this.computeTargets();
  }

  setProjectHover(hover) {
    if (this.projectHover === hover) return;
    this.projectHover = hover;
    this.emit();
  }

  /**
   * Screen rectangle (CSS px) the globe should fit inside: clear of the
   * project rail on the left, the visitor HUD on the right, and the slogan
   * dock at the bottom. Used on desktop and mobile/tablet.
   */
  setStageFrame(frame) {
    const next = {
      top: Math.max(0, Math.round(frame.top)),
      bottom: Math.max(0, Math.round(frame.bottom)),
      left: Math.max(0, Math.round(frame.left)),
      right: Math.max(0, Math.round(frame.right)),
    };
    if (Number.isFinite(frame.centerX)) next.centerX = frame.centerX;
    const prev = this.stageFrame;
    if (prev && prev.top === next.top && prev.bottom === next.bottom
      && prev.left === next.left && prev.right === next.right
      && prev.centerX === next.centerX) return;
    this.stageFrame = next;
    if (!this.layerOpen) this.computeTargets();
  }

  setHoveredCity(id) {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.markerHover = !!id;
    this.emit();
  }

  setActiveCity(id) {
    this.activeId = id;
  }

  setHoverGlobe(hover) {
    if (this.hoverGlobe === hover) return;
    this.hoverGlobe = hover;
    this.emit();
  }

  zoomBy(factor) {
    this.zoomTarget = clamp(this.zoomTarget * factor, 0.82, 1.45);
    this.computeTargets();
  }

  focusOnCity(city) {
    const targetYaw = -Math.PI / 2 - city.lng * DEG;
    this.focus = {
      yaw: this.yaw + shortestAngle(this.yaw, targetYaw),
      pitch: clamp(city.lat * DEG * 0.85, -0.5, 0.56),
    };
  }

  focusInitial() {
    this.focus = {
      yaw: this.yaw + shortestAngle(this.yaw, this.initialYaw),
      pitch: this.initialPitch,
    };
  }

  resetView() {
    this.zoomTarget = 1;
    this.inertiaY = 0;
    this.inertiaP = 0;
    this.focusInitial();
    this.computeTargets();
  }

  emit() {
    this.onStateChange();
  }

  // ---------------------------------------------------------------------------
  // Pointer interaction
  // ---------------------------------------------------------------------------

  bindEvents() {
    const c = this.canvas;

    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.dragging = true;
      this.activePointer = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastT = performance.now();
      this.inertiaY = 0;
      this.inertiaP = 0;
      this.focus = null;
      try { c.setPointerCapture(e.pointerId); } catch { /* noop */ }
      this.updateHoverAt(e.clientX, e.clientY);
      this.emit();
    });

    c.addEventListener('pointermove', (e) => {
      if (this.dragging && e.pointerId === this.activePointer) {
        const now = performance.now();
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        const dt = Math.max(8, now - this.lastT) / 1000;
        const k = 0.0052;
        this.yaw += dx * k;
        this.pitch = clamp(this.pitch + dy * k, -1.02, 1.02);
        // Track velocity for a short momentum after the pointer leaves the globe.
        const vY = clamp((dx * k) / dt, -3.2, 3.2);
        const vP = clamp((dy * k) / dt, -3.2, 3.2);
        this.inertiaY = this.inertiaY * 0.55 + vY * 0.45;
        this.inertiaP = this.inertiaP * 0.55 + vP * 0.45;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.lastT = now;
        this.updateHoverAt(e.clientX, e.clientY);
        return;
      }
      this.updateHoverAt(e.clientX, e.clientY);
    });

    const endDrag = (e) => {
      if (!this.dragging || (e.pointerId !== undefined && e.pointerId !== this.activePointer)) return;
      // If the pointer rests on the globe at release, honour “hover = stop”.
      if (e.clientX !== undefined) this.updateHoverAt(e.clientX, e.clientY);
      if (this.hoverGlobe) {
        this.inertiaY = 0;
        this.inertiaP = 0;
      }
      this.dragging = false;
      this.activePointer = null;
      try { c.releasePointerCapture(e.pointerId); } catch { /* noop */ }
      this.emit();
    };

    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', endDrag);

    c.addEventListener('pointerleave', () => {
      if (this.dragging) return;
      this.hoverGlobe = false;
      this.inertiaY = 0;
      this.inertiaP = 0;
      this.emit();
    });

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = clamp(e.deltaY, -140, 140);
      this.zoomTarget = clamp(this.zoomTarget * Math.exp(delta * 0.0011), 0.82, 1.45);
      this.computeTargets();
    }, { passive: false });

    c.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('blur', () => {
      if (this.dragging) {
        this.dragging = false;
        this.activePointer = null;
        this.inertiaY = 0;
        this.inertiaP = 0;
        this.emit();
      }
      if (this.hoverGlobe) {
        this.hoverGlobe = false;
        this.emit();
      }
    });

    window.addEventListener('resize', () => {
      this.setSize(window.innerWidth, window.innerHeight);
    });

    this._onVisibility = () => {
      this._last = performance.now();
    };
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  updateHoverAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.hitSphere, false);
    this.setHoverGlobe(hits.length > 0);
  }

  // ---------------------------------------------------------------------------
  // Per-frame update + projection
  // ---------------------------------------------------------------------------

  update(dt) {
    this.time += dt;
    this.clockUniform.value = this.time;

    const pointerPaused = this.hoverGlobe || this.markerHover || this.projectHover;

    if (!this.dragging) {
      if (this.focus) {
        this.inertiaY = 0;
        this.inertiaP = 0;
        const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 2.8);
        const dy = this.focus.yaw - this.yaw;
        const dp = this.focus.pitch - this.pitch;
        this.yaw += dy * k;
        this.pitch += dp * k;
        if (Math.abs(dy) < 0.0022 && Math.abs(dp) < 0.0022) {
          this.yaw = this.focus.yaw;
          this.pitch = this.focus.pitch;
          this.focus = null;
        }
      } else if (pointerPaused) {
        // Hovering the globe or a city label freezes rotation immediately.
        this.inertiaY = 0;
        this.inertiaP = 0;
      } else if (Math.abs(this.inertiaY) + Math.abs(this.inertiaP) > 0.015) {
        this.yaw += this.inertiaY * dt;
        this.pitch = clamp(this.pitch + this.inertiaP * dt, -1.02, 1.02);
        const decay = Math.exp(-dt * 2.6);
        this.inertiaY *= decay;
        this.inertiaP *= decay;
        if (Math.abs(this.inertiaY) + Math.abs(this.inertiaP) <= 0.015) {
          this.inertiaY = 0;
          this.inertiaP = 0;
        }
      } else if (this.autoOn && !this.activeId) {
        this.yaw += this.autoSpeed * dt;
      }
    }

    this.world.rotation.y = this.yaw;
    this.world.rotation.x = this.pitch;

    // Hover feedback for atmosphere & beacons
    const glowTarget = this.hoverGlobe || this.markerHover || this.projectHover ? 1 : 0;
    this._glowBoost += (glowTarget - this._glowBoost) * (1 - Math.exp(-dt * 5));
    this.earthUniforms.uAtmosphere.value = 0.5 + this._glowBoost * 0.45;
    this.atmoUniforms.uIntensity.value = 1 + this._glowBoost * 0.35;

    // Clouds drift very slowly relative to the surface.
    this.clouds.rotation.y += dt * 0.0045;

    // Stars & orbit satellite
    this.stars.rotation.y += dt * 0.0016;
    this.orbitSatelliteAngle = (this.orbitSatelliteAngle || 0.8) + dt * 0.12;
    this.orbitSatellite.position.set(
      Math.cos(this.orbitSatelliteAngle) * 1.42,
      0,
      Math.sin(this.orbitSatelliteAngle) * 1.42,
    );

    // Arc glow / selection
    this.updateArcs(dt);

    // Incoming visitor light beam
    if (this.visitorBeam) {
      const beam = this.visitorBeam;
      const age = this.time - beam.startedAt;
      const peak = 3.6;
      const duration = 5.8;
      let target = 0;
      if (age < peak) target = 1;
      else if (age < duration) target = 1 - (age - peak) / (duration - peak);
      const k = 1 - Math.exp(-dt * (target > beam.shared.opacity.value ? 7 : 3.2));
      beam.shared.opacity.value += (target - beam.shared.opacity.value) * k;
      beam.beaconMat.opacity = Math.min(1, beam.shared.opacity.value * 1.15);
      if (age > duration + 1.2) this.clearVisitorBeam();
    }

    // Beacon emphasis
    const pulse = 1 + Math.sin(this.time * 3.1) * 0.08;
    for (const [id, sprite] of this.beacons) {
      const isActive = id === this.activeId;
      const isHover = id === this.hoverId;
      const isLinked = this.activeId && this.arcs.some((arc) => (
        (arc.a === this.activeId && arc.b === id) || (arc.b === this.activeId && arc.a === id)
      ));
      let target = 0.075;
      let opacity = 0.72;
      if (this.activeId) {
        if (isActive) { target = 0.095 * pulse; opacity = 1; }
        else if (isLinked) { target = 0.075 * pulse; opacity = 0.95; }
        else { target = 0.06; opacity = 0.34; }
      } else if (isHover) {
        target = 0.1 * pulse; opacity = 1;
      }
      const s = sprite.scale.x + (target - sprite.scale.x) * (1 - Math.exp(-dt * 8));
      sprite.scale.setScalar(s);
      sprite.material.opacity += (opacity - sprite.material.opacity) * (1 - Math.exp(-dt * 6));
      sprite.material.color.set(isActive ? 0xffd5a3 : 0xa9fff3);
    }

    this.updateCamera(dt);
    this.world.updateMatrixWorld(true);
  }

  updateArcs(dt) {
    const k = 1 - Math.exp(-dt * 5.5);
    for (const arc of this.arcs) {
      const active = this.activeId;
      const hover = this.hoverId;
      const connectedActive = active && (arc.a === active || arc.b === active);
      const connectedHover = hover && (arc.a === hover || arc.b === hover);

      let targetOpacity;
      let targetSelected;
      if (active) {
        targetOpacity = connectedActive ? 1 : (connectedHover ? 0.34 : 0.11);
        targetSelected = connectedActive ? 1 : 0;
      } else if (hover) {
        targetOpacity = connectedHover ? 1 : 0.2;
        targetSelected = 0;
      } else {
        targetOpacity = 0.62;
        targetSelected = 0;
      }
      arc.opacity += (targetOpacity - arc.opacity) * k;
      arc.selected += (targetSelected - arc.selected) * k;
      arc.shared.opacity.value = arc.opacity;
      arc.shared.selected.value = arc.selected;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /** Screen-space circle of the Earth sphere (CSS pixels). */
  getGlobeCircle() {
    this.camera.updateMatrixWorld();
    const c = new THREE.Vector3(0, 0, 0).project(this.camera);
    const cx = (c.x * 0.5 + 0.5) * this.width;
    const cy = (-c.y * 0.5 + 0.5) * this.height;
    const f = (this.height / 2) / Math.tan((this.camera.fov * Math.PI / 180) / 2);
    const r = f / Math.sqrt(Math.max(0.01, this.view.dist * this.view.dist - 1));
    return { x: cx, y: cy, r };
  }

  clearVisitorBeam() {
    if (!this.visitorBeam) return;
    const beam = this.visitorBeam;
    this.world.remove(beam.group);
    for (const geo of beam.geometries) geo.dispose();
    for (const mat of beam.mats) mat.dispose();
    beam.beaconMat.map?.dispose();
    beam.beaconMat.dispose();
    this.visitorBeam = null;
  }

  /**
   * Fire a warm light beam from the visitor's region into the globe.
   * If the region is on the far hemisphere, the beam lands on the limb in the
   * same direction (we never yank the camera away from the current view).
   */
  triggerVisitorBeam(region) {
    if (!region || !Number.isFinite(region.lat) || !Number.isFinite(region.lng)) return false;
    this.world.updateMatrixWorld(true);
    this.camera.updateMatrixWorld();
    const localDir = latLngToVector3(region.lat, region.lng, 1).normalize();
    const worldP = localDir.clone().applyMatrix4(this.world.matrixWorld);
    const camPos = this.camera.position;
    const facing = worldP.clone().normalize().dot(camPos.clone().sub(worldP).normalize());
    let targetWorld = worldP.clone();
    if (facing < 0.1) {
      const viewDir = new THREE.Vector3();
      this.camera.getWorldDirection(viewDir);
      const dir = worldP.clone().normalize();
      const perp = dir.clone().addScaledVector(viewDir, -dir.dot(viewDir));
      if (perp.lengthSq() < 1e-6) perp.set(0, 1, 0);
      perp.normalize();
      targetWorld = perp.addScaledVector(viewDir, -0.1).normalize();
    }
    const invWorld = this.world.matrixWorld.clone().invert();
    const targetLocal = targetWorld.clone().applyMatrix4(invWorld).normalize();

    this.clearVisitorBeam();

    const axis = targetLocal.clone();
    let tangent = new THREE.Vector3(0, 1, 0).cross(axis);
    if (tangent.lengthSq() < 1e-4) tangent = new THREE.Vector3(1, 0, 0).cross(axis);
    tangent.normalize();

    const pts = [];
    const N = 44;
    for (let i = 0; i <= N; i += 1) {
      const t = i / N;
      const ease = t * t * (3 - 2 * t);
      const radius = 1.86 - (1.86 - 1.014) * ease;
      const swirl = Math.sin(Math.PI * t) * 0.12 * (1 - t * 0.55);
      pts.push(axis.clone().multiplyScalar(radius).addScaledVector(tangent, swirl));
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const shared = { opacity: { value: 0 }, selected: { value: 0 } };
    const makeMaterial = (base, gain) => new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.clockUniform,
        uPhase: { value: 0.12 },
        uSpeed: { value: 0.42 },
        uTail: { value: 0.42 },
        uOpacity: shared.opacity,
        uSelected: shared.selected,
        uBase: { value: base },
        uGain: { value: gain },
        uColor: { value: new THREE.Color('#ffb86b') },
        uHighlight: { value: new THREE.Color('#ffe1c2') },
      },
      vertexShader: ARC_VERTEX,
      fragmentShader: ARC_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const coreMat = makeMaterial(0.3, 2.3);
    const glowMat = makeMaterial(0.06, 0.9);
    const coreGeo = new THREE.TubeGeometry(curve, 72, 0.0038, 5, false);
    const glowGeo = new THREE.TubeGeometry(curve, 72, 0.017, 6, false);
    const core = new THREE.Mesh(coreGeo, coreMat);
    const glow = new THREE.Mesh(glowGeo, glowMat);
    core.frustumCulled = false;
    glow.frustumCulled = false;
    core.renderOrder = 4;
    glow.renderOrder = 3;

    const beaconMat = new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color: 0xffc27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beacon = new THREE.Sprite(beaconMat);
    beacon.position.copy(targetLocal.clone().multiplyScalar(1.016));
    beacon.scale.setScalar(0.21);

    const group = new THREE.Group();
    group.add(glow, core, beacon);
    this.world.add(group);

    this.visitorBeam = {
      group, shared, targetLocal, beacon,
      startedAt: this.time,
      mats: [coreMat, glowMat],
      geometries: [coreGeo, glowGeo],
      beaconMat,
    };
    return true;
  }

  /** Screen-space anchor of the active visitor beam (for the DOM chip). */
  getVisitorBeacon() {
    if (!this.visitorBeam) return null;
    const beam = this.visitorBeam;
    const p = beam.targetLocal.clone().multiplyScalar(1.03).applyMatrix4(this.world.matrixWorld);
    const proj = p.project(this.camera);
    return {
      x: (proj.x * 0.5 + 0.5) * this.width,
      y: (-proj.y * 0.5 + 0.5) * this.height,
      age: this.time - beam.startedAt,
      opacity: beam.shared.opacity.value,
    };
  }

  /**
   * Project all city anchors into CSS pixels and report which hemisphere they
   * face. Called after update() / render() each frame.
   */
  projectCities() {
    this.camera.updateMatrixWorld();
    const out = [];
    const w = this.width;
    const h = this.height;
    for (const cs of this.cityStates) {
      const v = this._v.copy(cs.pos).applyMatrix4(this.world.matrixWorld);
      const toCam = this._v2.copy(this.camera.position).sub(v).normalize();
      const facing = this._v3.copy(v).normalize().dot(toCam);
      const proj = this._proj.copy(v).project(this.camera);
      out.push({
        id: cs.id,
        x: (proj.x * 0.5 + 0.5) * w,
        y: (-proj.y * 0.5 + 0.5) * h,
        facing,
        visible: facing > 0.055,
      });
    }
    return out;
  }
}
