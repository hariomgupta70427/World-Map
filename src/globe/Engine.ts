import * as THREE from 'three';
import type { Topology } from 'topojson-specification';
import type { CountryProps, RegionProps } from '../lib/types';
import { boundsOf, frameOf, meshSegments, rasterize, shapeAt, shapeSegments, shapesFromTopology, WORLD_BOX, type GeoBox, type Shape } from './geo';
import { clamp, DEG, easeInOut, K_MIN, lerp, normalAt, RAD, subsolarPoint, wrapLon, type ViewState } from './math';
import { drawArcs, drawLabels, drawMarkers, type Arc, type Camera2D, type Label, type Marker } from './overlay';
import { Governor, isLiteDevice } from './quality';
import * as S from './shaders';

export interface Hit {
  lon: number;
  lat: number;
  country: Shape<CountryProps> | null;
  region: Shape<RegionProps> | null;
  marker: Marker | null;
}

interface EngineEvents {
  hover(hit: Hit | null, x: number, y: number): void;
  select(hit: Hit | null): void;
  /** A keyboard move has settled; `hit` is what sits in the middle of the free area. */
  centre(hit: Hit | null, x: number, y: number): void;
}

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const FOV = 35;
const HALF_TAN = Math.tan((FOV * DEG) / 2);
const MIN_ALT = 0.09;

interface Flight {
  start: number;
  duration: number;
  from: ViewState;
  to: ViewState;
  hop: number;
}

type Lines = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

/** Camera height below which the detailed coastlines are worth their cost. */
const NEAR_ALT = 0.9;

/** Ease `value` towards `goal`, landing exactly so that an idle map can stop redrawing. */
const towards = (value: number, goal: number, amount: number) => (Math.abs(goal - value) < 0.0015 ? goal : lerp(value, goal, amount));

export class Engine {
  private renderer: THREE.WebGLRenderer;
  private overlay: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 200);
  private events: EngineEvents;

  private view: ViewState = { lon: 60, lat: 18, alt: 9, pitch: 0, morph: 0 };
  private goal: ViewState = { lon: 78, lat: 20, alt: 2.6, pitch: 0, morph: 0 };
  private flight: Flight | null = null;
  private velocity = { lon: 0, lat: 0 };

  private width = 1;
  private height = 1;
  private dpr = 1;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private insetGoal: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  private uniforms;
  private earth!: THREE.Mesh;
  private clouds: THREE.Mesh | null = null;
  private atmosphere!: THREE.Mesh;
  private stars!: THREE.Points;
  private borders: Lines | null = null;
  private bordersFar: Lines | null = null;
  private regionBorders: Lines | null = null;
  private outline: Lines | null = null;
  private hoverOutline: Lines | null = null;
  private regionOutline: Lines | null = null;
  private coarseGrid: THREE.PlaneGeometry | null = null;
  private fineGrid: THREE.PlaneGeometry | null = null;

  private readonly lite = isLiteDevice();
  private governor = new Governor();
  /** Something changed that the WebGL canvas has not shown yet. */
  private dirty = true;
  /** The same for the 2D layer. */
  private overlayDirty = true;
  private drewAt = 0;
  private overlayAt = 0;
  private drewLastFrame = false;
  private drewMovingFrame = false;
  /** How far the cloud layer has slid, in turns. */
  private drift = 0;
  private topoWanted = false;

  countries: Shape<CountryProps>[] = [];
  private countryById = new Map<string, Shape<CountryProps>>();
  private regions: Shape<RegionProps>[] = [];
  private hoverCountry: Shape<CountryProps> | null = null;
  private hoverRegion: Shape<RegionProps> | null = null;
  private selected: Shape<CountryProps> | null = null;

  private labels: Label[] = [];
  private regionLabels: Label[] = [];
  private cityLabels: Label[] = [];
  private markers: Marker[] = [];
  private markerHits: { x: number; y: number; r: number; marker: Marker }[] = [];
  private arcs: Arc[] = [];

  private paletteData = new Uint8Array(512 * 4);
  private paletteGoal = new Uint8Array(512 * 4);
  private paletteTexture: THREE.DataTexture;
  private lensOn = false;
  private sunOverride: Date | null = null;
  private atlasGoal = 0;
  private cloudsWanted = true;
  private namesShown = true;

  private pointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; moved: boolean } | null = null;
  private pinch = 0;
  private pointer: { x: number; y: number } | null = null;
  private pickDirty = false;
  private lastInteraction = -1e9;
  private still: boolean;
  private motion = true;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private reportAt = 0;
  private raf = 0;
  private last = 0;
  private time = 0;
  private disposed = false;
  private cleanup: (() => void)[] = [];
  private eye = new THREE.Vector3();
  private vec = new THREE.Vector3();

  constructor(container: HTMLElement, events: EngineEvents) {
    this.events = events;
    this.still = this.reduced.matches;
    const onReduced = () => this.setMotion(this.motion);
    this.reduced.addEventListener('change', onReduced);
    this.cleanup.push(() => this.reduced.removeEventListener('change', onReduced));
    // Multisampling is costly and barely visible once the screen has dense pixels.
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lite && window.devicePixelRatio < 1.2, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x030817, 1);
    const canvas = this.renderer.domElement;
    canvas.className = 'globe-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute(
      'aria-label',
      'Interactive globe. Arrow keys turn it, plus and minus zoom, Enter opens the place at the centre. Press slash to search by name.',
    );
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'globe-overlay';
    this.overlay.setAttribute('aria-hidden', 'true');
    container.append(canvas, this.overlay);
    this.ctx = this.overlay.getContext('2d')!;

    const blank = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat);
    blank.needsUpdate = true;
    this.paletteTexture = new THREE.DataTexture(this.paletteData, 512, 1, THREE.RGBAFormat);
    this.paletteTexture.needsUpdate = true;

    this.uniforms = {
      uK: { value: 1 },
      uCenter: { value: new THREE.Vector2() },
      uDay: { value: null as THREE.Texture | null },
      uNight: { value: null as THREE.Texture | null },
      uWater: { value: null as THREE.Texture | null },
      uTopo: { value: null as THREE.Texture | null },
      uClouds: { value: null as THREE.Texture | null },
      uIdMap: { value: blank as THREE.Texture },
      uPalette: { value: this.paletteTexture },
      uRegionMap: { value: blank as THREE.Texture },
      uRegionBox: { value: new THREE.Vector4(-180, -90, 360, 180) },
      uRegionMix: { value: 0 },
      uRegionHover: { value: 0 },
      uRegionSelected: { value: 0 },
      uHover: { value: 0 },
      uSelected: { value: 0 },
      uHoverMix: { value: 0 },
      uFocus: { value: 0 },
      uFocusMap: { value: blank as THREE.Texture },
      uFocusBox: { value: new THREE.Vector4(-180, -90, 360, 180) },
      uLens: { value: 0 },
      uExtrude: { value: 0.11 },
      uAtlas: { value: 0 },
      uSun: { value: new THREE.Vector3(1, 0, 0) },
      uSunView: { value: new THREE.Vector3(0, 0, 1) },
      uAccent: { value: new THREE.Color('#ffb547') },
      uDrift: { value: 0 },
      uDpr: { value: 1 },
      uResolution: { value: new THREE.Vector2(1, 1) },
    };

    this.buildSky();
    this.bindInput(canvas);
    const onFonts = () => (this.overlayDirty = true);
    document.fonts?.addEventListener('loadingdone', onFonts);
    this.cleanup.push(() => document.fonts?.removeEventListener('loadingdone', onFonts));
    const observer = new ResizeObserver(() => this.resize(container));
    observer.observe(container);
    this.cleanup.push(() => observer.disconnect());
    this.resize(container);
  }

  /* ------------------------------------------------------------------ setup */

  private buildSky() {
    const count = this.lite ? 1100 : 2200;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      pos.set([r * Math.cos(a) * 60, u * 60, r * Math.sin(a) * 60], i * 3);
      size[i] = Math.pow(Math.random(), 4) * 2.6 + 0.8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.stars = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: S.starVertex,
        fragmentShader: S.starFragment,
        uniforms: { uDpr: this.uniforms.uDpr, uOpacity: { value: 0.9 } },
        transparent: true,
        depthWrite: false,
      }),
    );
    this.stars.renderOrder = -2;
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 64, 40),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: S.atmosphereVertex,
        fragmentShader: S.atmosphereFragment,
        uniforms: { uSunView: this.uniforms.uSunView, uOpacity: { value: 1 } },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.BackSide,
      }),
    );
    this.atmosphere.renderOrder = 4;
    this.scene.add(this.atmosphere);
  }

  private grid(segX: number, segY: number) {
    const geo = new THREE.PlaneGeometry(Math.PI * 2, Math.PI, segX, segY);
    geo.deleteAttribute('uv');
    geo.deleteAttribute('normal');
    return geo;
  }

  /** Decoded off the main thread, so arriving images do not stall the animation. */
  private async texture(name: string) {
    const loader = new THREE.ImageBitmapLoader();
    loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const bitmap = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/${this.lite ? 'sm/' : ''}${name}.webp`);
    const t = new THREE.Texture(bitmap);
    t.flipY = false;
    t.wrapS = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = Math.min(this.lite ? 2 : 4, this.renderer.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    return t;
  }

  /** Load textures and world shapes. `onProgress` receives 0..1. */
  async load(onProgress: (p: number) => void) {
    let done = 0;
    const step = <T>(value: T) => {
      onProgress(++done / 4);
      return value;
    };
    const [day, night, water, world] = await Promise.all([
      this.texture('earth-blue-marble').then(step),
      this.texture('earth-night').then(step),
      this.texture('earth-water').then(step),
      fetch(`${import.meta.env.BASE_URL}data/world.topo.json`).then((r) => {
        if (!r.ok) throw new Error(`Map data failed to load (${r.status})`);
        return step(r.json() as Promise<Topology>);
      }),
    ]);
    if (this.disposed) return;
    this.uniforms.uDay.value = day;
    this.uniforms.uNight.value = night;
    this.uniforms.uWater.value = water;

    this.countries = shapesFromTopology<CountryProps>(world, 'countries');
    for (const c of this.countries) this.countryById.set(c.props.id, c);
    const size = Math.min(this.lite ? 2048 : 4096, this.renderer.capabilities.maxTextureSize);
    this.uniforms.uIdMap.value = this.idTexture(rasterize(this.countries, size, size / 2, WORLD_BOX), size, size / 2);

    this.coarseGrid = this.grid(this.lite ? 180 : 256, this.lite ? 90 : 128);
    this.earth = new THREE.Mesh(
      this.coarseGrid,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: S.earthVertex,
        fragmentShader: S.earthFragment,
        uniforms: this.uniforms,
        side: THREE.DoubleSide,
      }),
    );
    this.earth.frustumCulled = false;
    this.scene.add(this.earth);

    this.borders = this.lines(meshSegments(world, 'countries'), '#e6efff', 0.42, 1.3, 0.0011, 1);
    this.bordersFar = this.lines(meshSegments(world, 'countries', 0.12), '#e6efff', 0.42, 1.3, 0.0011, 1);
    this.labels = this.countries.map((c) => ({ lon: c.props.lon, lat: c.props.lat, text: c.props.name, size: 0, kind: 'country' as const }));
    this.sizeLabels();

    this.start();

    // Clouds arrive after first paint.
    void this.texture('clouds')
      .then((t) => {
        if (this.disposed) return;
        this.uniforms.uClouds.value = t;
        this.clouds = new THREE.Mesh(
          this.grid(128, 64),
          new THREE.ShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: S.cloudVertex,
            fragmentShader: S.cloudFragment,
            uniforms: { ...this.uniforms, uOpacity: { value: 0 } },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        this.clouds.frustumCulled = false;
        this.clouds.renderOrder = 3;
        this.scene.add(this.clouds);
        this.dirty = true;
      })
      .catch(() => undefined);
    onProgress(1);
  }

  /** Label sizes from bounding boxes, so large places are named first. */
  private sizeLabels() {
    for (let i = 0; i < this.countries.length; i++) {
      const c = this.countries[i];
      const main = c.boxes.reduce((best, b) => Math.max(best, (b[2] - b[0]) * Math.cos(((b[1] + b[3]) / 2) * DEG) * (b[3] - b[1])), 0);
      const size = Math.sqrt(main) * DEG * 0.85;
      this.labels[i].size = size;
    }
    this.labels = [...this.labels].sort((a, b) => b.size - a.size);
  }

  private idTexture(data: Uint8Array, width: number, height: number) {
    const t = new THREE.DataTexture(data, width, height, THREE.RGFormat, THREE.UnsignedByteType);
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }

  /** An id texture covering just these shapes. */
  private maskOf(shapes: Shape<{ lon: number; lat: number }>[]) {
    const box = boundsOf(shapes);
    const long = Math.min(this.lite ? 1024 : 2048, this.renderer.capabilities.maxTextureSize);
    const aspect = box[2] / box[3];
    const w = Math.round(aspect >= 1 ? long : Math.max(64, long * aspect));
    const h = Math.round(aspect >= 1 ? Math.max(64, long / aspect) : long);
    return { box, texture: this.idTexture(rasterize(shapes, w, h, box), w, h) };
  }

  private lines(segments: Float32Array, color: string, opacity: number, width: number, height: number, order: number): Lines {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aSeg', new THREE.InstancedBufferAttribute(segments, 4));
    geo.instanceCount = segments.length / 4;
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: S.lineVertex,
      fragmentShader: S.lineFragment,
      uniforms: {
        uK: this.uniforms.uK,
        uCenter: this.uniforms.uCenter,
        uResolution: this.uniforms.uResolution,
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity },
        uWidth: { value: width * this.renderer.getPixelRatio() },
        uHeight: { value: height },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.userData = { width, opacity };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.scene.add(mesh);
    this.dirty = true;
    return mesh;
  }

  private drop(mesh: Lines | null) {
    if (!mesh) return null;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    this.dirty = true;
    return null;
  }

  private redraw() {
    this.dirty = this.overlayDirty = true;
  }

  /* ------------------------------------------------------------------ public controls */

  setInsets(insets: Partial<Insets>) {
    this.insetGoal = { top: 0, right: 0, bottom: 0, left: 0, ...insets };
    this.redraw();
  }

  setMorph(morph: 0 | 1) {
    if (this.goal.morph === morph) return;
    const to = { ...this.goal, morph, pitch: this.lensOn ? (morph ? 0.6 : 0.32) : 0 };
    const wasWide = this.goal.alt > this.fitAlt(this.goal.morph) * 0.72;
    if (wasWide) {
      to.alt = this.fitAlt(morph);
      if (morph === 1) to.lat = 8;
    }
    if (morph === 1) to.lat = this.clampLat(to.lat, to.alt, 1);
    this.fly(to, this.still ? 1 : 1900, 0);
  }

  zoomBy(factor: number) {
    this.touch();
    this.flight = null;
    this.goal.alt = clamp(this.goal.alt * factor, MIN_ALT, this.fitAlt(this.goal.morph) * 1.35);
  }

  panBy(dx: number, dy: number) {
    this.touch();
    this.flight = null;
    const step = 2 * this.goal.alt * HALF_TAN * RAD * 0.12;
    this.goal.lon = wrapLon(this.goal.lon + dx * step);
    this.goal.lat = this.clampLat(this.goal.lat + dy * step, this.goal.alt, this.goal.morph);
  }

  home() {
    this.touch();
    this.fly({ lon: this.view.lon, lat: 18, alt: this.fitAlt(this.goal.morph), pitch: 0, morph: this.goal.morph }, 1400, 0);
  }

  /** Frame a geographic box inside the part of the screen the panels leave free. */
  frame(box: GeoBox, maxZoom = 0.16) {
    const f = frameOf(box);
    const { freeW, freeH } = this.freeArea(this.insetGoal);
    const needY = (f.spanLat * DEG) / (2 * HALF_TAN * (freeH / this.height) * 0.72);
    const needX = (f.spanLon * DEG) / (2 * HALF_TAN * this.camera.aspect * (freeW / this.width) * 0.78);
    const alt = clamp(Math.max(needX, needY), maxZoom, this.fitAlt(this.goal.morph));
    this.fly({ lon: f.lon, lat: f.lat, alt, pitch: this.lensOn ? this.goal.pitch : 0, morph: this.goal.morph }, 1600, 1);
  }

  lookAt(lon: number, lat: number, alt?: number) {
    this.fly({ ...this.goal, lon, lat, alt: alt ?? this.goal.alt }, 1500, 1);
  }

  private fly(to: ViewState, duration: number, hop: number) {
    this.touch();
    this.velocity.lon = this.velocity.lat = 0;
    const from = { ...this.view };
    const travel = Math.hypot(wrapLon(to.lon - from.lon), to.lat - from.lat) * DEG;
    this.goal = { ...to };
    this.redraw();
    this.flight = {
      start: performance.now(),
      duration: this.still ? 1 : duration,
      from,
      to: { ...to },
      hop: hop * clamp(travel - Math.max(from.alt, to.alt) * 0.5, 0, 1.4),
    };
  }

  countryShape(id: string) {
    return this.countryById.get(id) ?? null;
  }

  /** Spotlight one country (or none) and outline it. */
  selectCountry(id: string | null) {
    const shape = id ? this.countryShape(id) : null;
    if (shape === this.selected) return;
    this.selected = shape;
    this.outline = this.drop(this.outline);
    if (shape) {
      this.uniforms.uSelected.value = shape.index;
      const { texture, box } = this.maskOf([shape]);
      const old = this.uniforms.uFocusMap.value;
      this.uniforms.uFocusMap.value = texture;
      this.uniforms.uFocusBox.value.set(...box);
      old.dispose();
      this.outline = this.lines(shapeSegments(shape), '#ffc766', 0.95, 2.6, 0.0016, 2);
    }
  }

  /** Frame the main landmass of a country using the box from countries.json. */
  frameBounds(bbox: [number, number, number, number]) {
    const [w, s, e, n] = bbox;
    this.frame([w, s, e >= w ? e - w : e + 360 - w, n - s]);
  }

  setRegions(topology: Topology | null) {
    this.regionBorders = this.drop(this.regionBorders);
    this.regionOutline = this.drop(this.regionOutline);
    this.hoverRegion = null;
    this.uniforms.uRegionHover.value = 0;
    this.uniforms.uRegionSelected.value = 0;
    if (!topology) {
      this.regions = [];
      this.regionLabels = [];
      return;
    }
    this.regions = shapesFromTopology<RegionProps>(topology, 'regions');
    const { box, texture } = this.maskOf(this.regions);
    const old = this.uniforms.uRegionMap.value;
    this.uniforms.uRegionMap.value = texture;
    old.dispose();
    this.uniforms.uRegionBox.value.set(...box);
    this.uniforms.uRegionMix.value = 0;
    this.regionBorders = this.lines(meshSegments(topology, 'regions'), '#ffffff', 0.72, 1.3, 0.0014, 1);
    this.regionLabels = this.regions
      .map((r) => {
        const main = r.boxes.reduce((best, b) => Math.max(best, (b[2] - b[0]) * Math.cos(((b[1] + b[3]) / 2) * DEG) * (b[3] - b[1])), 0);
        return { lon: r.props.lon, lat: r.props.lat, text: r.props.name, size: Math.sqrt(main) * DEG, kind: 'region' as const };
      })
      .sort((a, b) => b.size - a.size);
  }

  regionShape(id: string) {
    return this.regions.find((r) => r.props.id === id) ?? null;
  }

  selectRegion(id: string | null) {
    this.redraw();
    const shape = id ? this.regionShape(id) : null;
    this.uniforms.uRegionSelected.value = shape?.index ?? 0;
    this.regionOutline = this.drop(this.regionOutline);
    if (shape) this.regionOutline = this.lines(shapeSegments(shape), '#fff0cc', 1, 3, 0.0019, 2);
    return shape;
  }

  frameRegion(id: string) {
    const shape = this.regionShape(id);
    if (shape) this.frame(boundsOf([shape]), 0.1);
  }

  setCities(labels: Label[]) {
    this.cityLabels = labels;
    this.overlayDirty = true;
  }

  setMarkers(markers: Marker[]) {
    this.markers = markers;
    this.overlayDirty = true;
  }

  setArcs(arcs: Arc[]) {
    this.arcs = arcs;
    this.overlayDirty = true;
  }

  setStyle(style: 'satellite' | 'atlas') {
    this.atlasGoal = style === 'atlas' ? 1 : 0;
    this.redraw();
    // The relief image is only used by the political style, so it is fetched on first use.
    if (this.atlasGoal && !this.topoWanted) {
      this.topoWanted = true;
      void this.texture('earth-topology').then(
        (t) => {
          this.uniforms.uTopo.value = t;
          this.dirty = true;
        },
        () => (this.topoWanted = false),
      );
    }
  }

  setNames(on: boolean) {
    this.namesShown = on;
    this.overlayDirty = true;
  }

  /** false stops the idle spin, pulses and marching lines. */
  setMotion(on: boolean) {
    this.motion = on;
    this.still = this.reduced.matches || !on;
    this.redraw();
  }

  setClouds(on: boolean) {
    this.cloudsWanted = on;
    this.redraw();
  }

  /** null = follow the real sun. */
  setSunTime(date: Date | null) {
    this.sunOverride = date;
    this.dirty = true;
  }

  /** Paint and raise countries by value. null turns the lens off. */
  setLens(entries: Map<string, { color: [number, number, number]; height: number }> | null) {
    this.redraw();
    if (!entries) {
      this.lensOn = false;
      if (this.goal.pitch) this.fly({ ...this.goal, pitch: 0 }, 900, 0);
      return;
    }
    const turningOn = !this.lensOn;
    this.lensOn = true;
    for (const c of this.countries) {
      const e = entries.get(c.props.id);
      this.paletteGoal.set(e ? [e.color[0], e.color[1], e.color[2], Math.round(clamp(e.height, 0, 1) * 255)] : [62, 72, 94, 0], c.index * 4);
    }
    if (turningOn) {
      this.paletteData.set(this.paletteGoal.map((v, i) => (i % 4 === 3 ? 0 : v)));
      this.paletteTexture.needsUpdate = true;
      this.fly({ ...this.goal, pitch: this.goal.morph ? 0.6 : 0.32 }, 1200, 0);
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanup) fn();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.coarseGrid?.dispose();
    this.fineGrid?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.overlay.remove();
  }

  /* ------------------------------------------------------------------ geometry of the view */

  private freeArea(insets: Insets) {
    return {
      freeW: Math.max(120, this.width - insets.left - insets.right),
      freeH: Math.max(120, this.height - insets.top - insets.bottom),
    };
  }

  /** Camera height that shows the whole planet in the free area. */
  private fitAlt(morph: number) {
    const { freeW, freeH } = this.freeArea(this.insetGoal);
    const fy = freeH / this.height;
    const fx = (this.camera.aspect * freeW) / this.width;
    const half = Math.atan(HALF_TAN * Math.min(fy, fx));
    const globe = 1 / Math.sin(half * 0.88) - 1;
    const byWidth = Math.PI / (HALF_TAN * fx);
    const byHeight = Math.PI / 2 / (HALF_TAN * fy);
    const flat = Math.min(Math.max(byWidth, byHeight) * 1.02, byHeight * 1.5);
    return lerp(globe, flat, morph);
  }

  private clampLat(lat: number, alt: number, morph: number) {
    if (morph < 0.5) return clamp(lat, -84, 84);
    const half = alt * HALF_TAN * RAD;
    const limit = Math.max(12, 90 - half * 0.8);
    return clamp(lat, -limit, limit);
  }

  private resize(container: HTMLElement) {
    this.width = Math.max(1, container.clientWidth);
    this.height = Math.max(1, container.clientHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlay.width = Math.round(this.width * this.dpr);
    this.overlay.height = Math.round(this.height * this.dpr);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.applyResolution();
    this.redraw();
  }

  /** The WebGL canvas may render below screen density; the 2D text layer always stays sharp. */
  private applyResolution() {
    // Very large windows are capped by pixel count, which is what the graphics card pays for.
    const budget = this.lite ? 1.4e6 : 2.8e6;
    const best = Math.min(this.dpr, Math.sqrt(budget / (this.width * this.height)));
    const ratio = Math.max(0.6, best * this.governor.scale);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height);
    this.uniforms.uResolution.value.set(this.width * ratio, this.height * ratio);
    this.uniforms.uDpr.value = ratio;
    for (const m of [this.borders, this.bordersFar, this.regionBorders, this.outline, this.hoverOutline, this.regionOutline]) {
      if (m) m.material.uniforms.uWidth.value = m.material.userData.width * ratio;
    }
    this.dirty = true;
  }

  private updateCamera() {
    const { alt, pitch, morph } = this.view;
    // Tilting orbits the planet's centre on the globe and the point underfoot on the flat map,
    // so the thing being looked at stays in the middle of the screen.
    const reach = 1 + alt - morph;
    this.camera.position.set(0, -Math.sin(pitch) * reach, morph + Math.cos(pitch) * reach);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, morph);
    const x = (this.insets.right - this.insets.left) / 2;
    const y = (this.insets.bottom - this.insets.top) / 2;
    this.camera.setViewOffset(this.width, this.height, x, y, this.width, this.height);
    this.camera.near = Math.max(0.005, alt * 0.2);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.eye.copy(this.camera.position);
  }

  private cam2d(): Camera2D {
    return {
      view: this.view,
      eye: this.eye,
      width: this.width,
      height: this.height,
      pxPerRadian: this.height / (2 * this.view.alt * HALF_TAN),
      toScreen: (x, y, z, out) => {
        this.vec.set(x, y, z).project(this.camera);
        if (this.vec.z > 1) return false;
        out[0] = (this.vec.x * 0.5 + 0.5) * this.width;
        out[1] = (-this.vec.y * 0.5 + 0.5) * this.height;
        return true;
      },
    };
  }

  /** The country whose raised column the ray meets first, stepping down from the tallest height. */
  private pickRaised(x: number, y: number) {
    const top = this.uniforms.uExtrude.value;
    for (let i = 0; i <= 24; i++) {
      const h = top * (1 - i / 24);
      const geo = this.unprojectAt(x, y, h);
      if (!geo) continue;
      const country = shapeAt(this.countries, geo[0], geo[1]);
      if (country && (this.paletteData[country.index * 4 + 3] / 255) * top >= h - 0.002) return { geo, country };
    }
    return null;
  }

  /** Geographic point under a screen position at height `h` (globe or flat map; not mid-unroll). */
  private unprojectAt(x: number, y: number, h = 0): [number, number] | null {
    const morph = this.view.morph;
    if (morph > 0.02 && morph < 0.98) return null;
    this.vec.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1, 0.5).unproject(this.camera);
    const o = this.camera.position;
    const dir = this.vec.sub(o).normalize();
    if (morph >= 0.98) {
      const t = (1 + h - o.z) / dir.z;
      if (!(t > 0)) return null;
      const dlon = (o.x + dir.x * t) * RAD;
      const lat = this.view.lat + (o.y + dir.y * t) * RAD;
      if (Math.abs(dlon) > 180 || Math.abs(lat) > 90) return null;
      return [wrapLon(this.view.lon + dlon), lat];
    }
    const b = o.dot(dir);
    const radius = 1 + h;
    const disc = b * b - (o.lengthSq() - radius * radius);
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    const qx = o.x + dir.x * t;
    const qy = o.y + dir.y * t;
    const qz = o.z + dir.z * t;
    const phi = this.view.lat * DEG;
    const py = qy * Math.cos(phi) + qz * Math.sin(phi);
    const pz = -qy * Math.sin(phi) + qz * Math.cos(phi);
    return [wrapLon(this.view.lon + Math.atan2(qx, pz) * RAD), Math.asin(clamp(py / radius, -1, 1)) * RAD];
  }

  private pick(x: number, y: number): Hit | null {
    for (let i = this.markerHits.length - 1; i >= 0; i--) {
      const h = this.markerHits[i];
      if (Math.hypot(h.x - x, h.y - y) <= h.r + 3) {
        return { lon: h.marker.lon, lat: h.marker.lat, country: null, region: null, marker: h.marker };
      }
    }
    if (this.lensOn) {
      const raised = this.pickRaised(x, y);
      if (raised) return { lon: raised.geo[0], lat: raised.geo[1], country: raised.country, region: null, marker: null };
    }
    const geo = this.unprojectAt(x, y);
    if (!geo) return null;
    const country = shapeAt(this.countries, geo[0], geo[1]);
    const region = this.regions.length ? shapeAt(this.regions, geo[0], geo[1]) : null;
    return { lon: geo[0], lat: geo[1], country, region, marker: null };
  }

  private setHover(hit: Hit | null) {
    const country = hit?.region ? null : (hit?.country ?? null);
    const region = hit?.region ?? null;
    if (region !== this.hoverRegion) {
      this.dirty = true;
      this.hoverRegion = region;
      this.uniforms.uRegionHover.value = region?.index ?? 0;
    }
    if (country !== this.hoverCountry) {
      this.dirty = true;
      this.hoverCountry = country;
      this.hoverOutline = this.drop(this.hoverOutline);
      if (country) {
        this.uniforms.uHover.value = country.index;
        this.uniforms.uHoverMix.value = 0;
        if (country !== this.selected) this.hoverOutline = this.lines(shapeSegments(country), '#ffffff', 0.95, 2.1, 0.0015, 2);
      }
    }
  }

  clearHover() {
    this.setHover(null);
    this.events.hover(null, 0, 0);
  }

  private centre() {
    return {
      x: (this.width + this.insets.left - this.insets.right) / 2,
      y: (this.height + this.insets.top - this.insets.bottom) / 2,
    };
  }

  /** What sits in the middle of the free area, for keyboard "open". */
  openCentre() {
    const { x, y } = this.centre();
    this.events.select(this.pick(x, y));
  }

  /* ------------------------------------------------------------------ input */

  private touch() {
    this.lastInteraction = performance.now();
  }

  private bindInput(canvas: HTMLCanvasElement) {
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, fn, options);
      this.cleanup.push(() => canvas.removeEventListener(type, fn, options));
    };
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    on('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      this.pointers.set(e.pointerId, p);
      this.velocity.lon = this.velocity.lat = 0;
      this.flight = null;
      this.goal = { ...this.view, morph: this.goal.morph, pitch: this.goal.pitch };
      this.touch();
      this.dragStart = { ...p, moved: this.pointers.size > 1 };
      this.pinch = 0;
    });

    on('pointermove', (e) => {
      const p = local(e);
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.pointer = p;
        this.pickDirty = true;
        return;
      }
      this.pointers.set(e.pointerId, p);
      this.touch();
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0 && gap > 0) this.zoomBy(this.pinch / gap);
        this.pinch = gap;
        if (this.dragStart) this.dragStart.moved = true;
        return;
      }
      if (!this.dragStart) return;
      if (!this.dragStart.moved && Math.hypot(p.x - this.dragStart.x, p.y - this.dragStart.y) < 6) return;
      if (!this.dragStart.moved) {
        this.dragStart.moved = true;
        this.clearHover();
        canvas.classList.add('dragging');
      }
      const perPx = (2 * this.goal.alt * HALF_TAN * RAD) / this.height;
      const squeeze = this.goal.morph < 0.5 ? Math.max(0.35, Math.cos(this.goal.lat * DEG)) : 1;
      const dLon = (-(p.x - prev.x) * perPx) / squeeze;
      const dLat = (p.y - prev.y) * perPx;
      this.goal.lon = wrapLon(this.goal.lon + dLon);
      this.goal.lat = this.clampLat(this.goal.lat + dLat, this.goal.alt, this.goal.morph);
      this.velocity = { lon: dLon, lat: dLat };
    });

    const release = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      canvas.classList.remove('dragging');
      const start = this.dragStart;
      if (this.pointers.size) return;
      this.dragStart = null;
      if (!start || start.moved) {
        if (this.still) this.velocity.lon = this.velocity.lat = 0;
        return;
      }
      this.velocity.lon = this.velocity.lat = 0;
      if (e.type === 'pointerup') {
        const p = local(e);
        this.events.select(this.pick(p.x, p.y));
      }
    };
    on('pointerup', release);
    on('pointercancel', release);
    on('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !this.pointers.size) {
        this.pointer = null;
        this.clearHover();
      }
    });

    on(
      'wheel',
      (e) => {
        e.preventDefault();
        this.touch();
        this.flight = null;
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
        const before = this.goal.alt;
        const alt = clamp(before * Math.exp(delta * 0.0012), MIN_ALT, this.fitAlt(this.goal.morph) * 1.35);
        const p = local(e);
        const under = this.unprojectAt(p.x, p.y);
        if (under && alt < before) {
          const pull = (1 - alt / before) * 0.75;
          this.goal.lon = wrapLon(this.goal.lon + wrapLon(under[0] - this.goal.lon) * pull);
          this.goal.lat = this.clampLat(this.goal.lat + (under[1] - this.goal.lat) * pull, alt, this.goal.morph);
        }
        this.goal.alt = alt;
        this.pointer = p;
        this.pickDirty = true;
      },
      { passive: false },
    );

    // The reticle follows keyboard focus.
    on('focus', () => (this.overlayDirty = true));
    on('blur', () => (this.overlayDirty = true));

    on('dblclick', (e) => {
      const p = local(e);
      const geo = this.unprojectAt(p.x, p.y);
      if (geo) this.lookAt(geo[0], geo[1], clamp(this.view.alt * 0.55, MIN_ALT, 10));
    });

    on('keydown', (e) => {
      const moves: Record<string, () => void> = {
        ArrowLeft: () => this.panBy(-1, 0),
        ArrowRight: () => this.panBy(1, 0),
        ArrowUp: () => this.panBy(0, 1),
        ArrowDown: () => this.panBy(0, -1),
        '+': () => this.zoomBy(0.75),
        '=': () => this.zoomBy(0.75),
        '-': () => this.zoomBy(1.33),
        Enter: () => this.openCentre(),
      };
      if (moves[e.key]) {
        e.preventDefault();
        moves[e.key]();
        if (e.key !== 'Enter') this.reportAt = performance.now() + 600;
      }
    });
  }

  /* ------------------------------------------------------------------ frame loop */

  private start() {
    this.last = performance.now();
    // Opening move: the planet swings in from far away.
    this.goal.alt = this.fitAlt(0);
    this.fly(this.goal, 2600, 0);
    this.lastInteraction = -1e9;
    const tick = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(tick);
      const gap = now - this.last;
      const dt = Math.min(0.05, gap / 1000);
      this.last = now;
      this.time += dt;
      this.frameTick(now, dt, gap);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Advance the animation, then redraw only the layers that changed. */
  private frameTick(now: number, dt: number, gap: number) {
    // The gap just measured belongs to whatever the previous frame did.
    if (!this.drewLastFrame) this.governor.idle(gap);
    const { moving, idleSpin } = this.step(now, dt);
    this.pickUnderPointer();

    // Clouds slide only on frames that animate anyway: redrawn once a second they would visibly hop.
    if (!this.still && (moving || idleSpin)) this.drift = (this.drift + dt * 0.0011) % 1;
    // The sun creeps even when nothing else does; once a second is plenty for it.
    const creep = now - this.drewAt > 1000;
    // The idle spin is slow enough to look the same at half rate, at half the battery.
    const webgl = this.dirty || moving || creep || (idleSpin && now - this.drewAt > 30);
    if (webgl) {
      if (moving && this.drewMovingFrame && this.governor.sample(gap)) this.applyResolution();
      this.render();
      this.drewAt = now;
      this.dirty = false;
    }
    this.drewLastFrame = webgl;
    this.drewMovingFrame = webgl && moving;

    const animated = !this.still && (this.arcs.length > 0 || this.markers.some((m) => m.kind === 'capital' || m.kind === 'quake'));
    if (this.overlayDirty || moving || (webgl && idleSpin) || (animated && now - this.overlayAt > 32)) {
      this.drawOverlay();
      this.overlayAt = now;
      this.overlayDirty = false;
    }
    this.reportCentre();
  }

  private step(now: number, dt: number) {
    const ease = 1 - Math.exp(-dt * 12);
    const slow = 1 - Math.exp(-dt * 5);
    let moving = false;
    let idleSpin = false;
    const view = this.view;
    const before = [view.lon, view.lat, view.alt, view.pitch, view.morph];

    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const gap = this.insetGoal[side] - this.insets[side];
      if (!gap) continue;
      this.insets[side] = this.still || Math.abs(gap) < 0.5 ? this.insetGoal[side] : this.insets[side] + gap * slow;
      moving = true;
    }

    if (this.flight) {
      const f = this.flight;
      const t = clamp((now - f.start) / f.duration, 0, 1);
      const e = easeInOut(t);
      view.lon = wrapLon(f.from.lon + wrapLon(f.to.lon - f.from.lon) * e);
      view.lat = lerp(f.from.lat, f.to.lat, e);
      view.alt = Math.exp(lerp(Math.log(f.from.alt), Math.log(f.to.alt), e)) + Math.sin(Math.PI * t) * f.hop;
      view.pitch = lerp(f.from.pitch, f.to.pitch, e);
      view.morph = lerp(f.from.morph, f.to.morph, e);
      if (t >= 1) this.flight = null;
      moving = true;
    } else {
      if (!this.dragStart && (Math.abs(this.velocity.lon) > 0.002 || Math.abs(this.velocity.lat) > 0.002)) {
        this.goal.lon = wrapLon(this.goal.lon + this.velocity.lon);
        this.goal.lat = this.clampLat(this.goal.lat + this.velocity.lat, this.goal.alt, this.goal.morph);
        const decay = Math.exp(-dt * 4.5);
        this.velocity.lon *= decay;
        this.velocity.lat *= decay;
      }
      idleSpin =
        now - this.lastInteraction > 9000 &&
        document.activeElement !== this.renderer.domElement &&
        this.namesShown &&
        !this.still &&
        !this.selected &&
        !this.lensOn &&
        this.goal.morph === 0 &&
        this.goal.alt > 1.2 &&
        !this.hoverCountry;
      if (idleSpin) this.goal.lon = wrapLon(this.goal.lon + dt * 2.2);
      const turn = wrapLon(this.goal.lon - view.lon);
      view.lon = Math.abs(turn) < 0.002 ? this.goal.lon : wrapLon(view.lon + turn * ease);
      view.lat = towards(view.lat, this.goal.lat, ease);
      view.alt = Math.abs(this.goal.alt - view.alt) < view.alt * 0.0005 ? this.goal.alt : lerp(view.alt, this.goal.alt, ease);
      view.pitch = towards(view.pitch, this.goal.pitch, ease);
      view.morph = towards(view.morph, this.goal.morph, slow);
    }
    const after = [view.lon, view.lat, view.alt, view.pitch, view.morph];
    if (!idleSpin && after.some((v, i) => v !== before[i])) moving = true;

    const u = this.uniforms;
    const fade = (uniform: { value: number }, goal: number, amount: number) => {
      if (uniform.value === goal) return;
      uniform.value = towards(uniform.value, goal, amount);
      moving = true;
    };
    fade(u.uHoverMix, this.hoverCountry ? 1 : 0, ease);
    fade(u.uFocus, this.selected ? (this.regions.length ? 0.66 : 0.8) : 0, slow);
    if (!this.selected && u.uFocus.value < 0.01) u.uSelected.value = 0;
    fade(u.uRegionMix, this.regions.length ? 1 : 0, slow);
    fade(u.uLens, this.lensOn ? 1 : 0, this.still ? 1 : slow);
    fade(u.uAtlas, this.atlasGoal, slow);
    if (this.clouds) {
      const wanted = this.cloudsWanted && !this.governor.struggling && !this.selected && !this.lensOn && view.morph < 0.5;
      fade((this.clouds.material as THREE.ShaderMaterial).uniforms.uOpacity, wanted ? clamp((view.alt - 0.7) / 1.4, 0, 1) * 0.85 : 0, slow);
    }
    if (this.lensOn || u.uLens.value > 0.01) {
      let changed = false;
      for (let i = 0; i < this.paletteData.length; i++) {
        const d = this.paletteGoal[i] - this.paletteData[i];
        if (d === 0) continue;
        const move = Math.round(d * slow * 1.5) || Math.sign(d);
        this.paletteData[i] += move;
        changed = true;
      }
      if (changed) {
        this.paletteTexture.needsUpdate = true;
        moving = true;
      }
    }
    return { moving, idleSpin };
  }

  private pickUnderPointer() {
    if (!this.pickDirty || !this.pointer || this.dragStart) return;
    this.pickDirty = false;
    this.updateCamera();
    const hit = this.pick(this.pointer.x, this.pointer.y);
    this.setHover(hit);
    this.renderer.domElement.classList.toggle('pointing', !!(hit && (hit.country || hit.marker)));
    this.events.hover(hit && (hit.country || hit.marker || hit.region) ? hit : null, this.pointer.x, this.pointer.y);
  }

  /** Raised countries need a dense grid; everything else looks the same on a light one. */
  private chooseDetail() {
    const raised = this.lensOn || this.uniforms.uLens.value > 0;
    if (raised) this.fineGrid ??= this.grid(this.lite ? 360 : 640, this.lite ? 180 : 320);
    const wanted = (raised ? this.fineGrid : this.coarseGrid)!;
    if (this.earth.geometry !== wanted) this.earth.geometry = wanted;
  }

  private render() {
    const view = this.view;
    const u = this.uniforms;
    u.uK.value = Math.max(1 - view.morph, K_MIN);
    u.uCenter.value.set(view.lon * DEG, view.lat * DEG);
    u.uDrift.value = this.drift;

    const sun = subsolarPoint(this.sunOverride ?? new Date());
    u.uSun.value.set(
      Math.cos(sun.lat * DEG) * Math.cos(sun.lon * DEG),
      Math.sin(sun.lat * DEG),
      Math.cos(sun.lat * DEG) * Math.sin(sun.lon * DEG),
    );
    const n: [number, number, number] = [0, 0, 0];
    normalAt(sun.lon, sun.lat, view, n);
    u.uSunView.value.set(...n);

    this.updateCamera();
    this.chooseDetail();

    const globe = Math.max(0, 1 - view.morph * 2.4);
    (this.atmosphere.material as THREE.ShaderMaterial).uniforms.uOpacity.value = globe * (1 - u.uLens.value * 0.7);
    this.atmosphere.visible = globe > 0.01;
    if (this.clouds) this.clouds.visible = (this.clouds.material as THREE.ShaderMaterial).uniforms.uOpacity.value > 0.01;
    const near = view.alt < NEAR_ALT;
    for (const [mesh, shown] of [[this.borders, near], [this.bordersFar, !near]] as const) {
      if (!mesh) continue;
      mesh.material.uniforms.uOpacity.value = mesh.material.userData.opacity * (1 - u.uLens.value) * (this.regions.length ? 0.6 : 1);
      mesh.visible = shown && u.uLens.value < 0.99;
    }
    if (this.outline) this.outline.visible = u.uLens.value < 0.5;
    if (this.hoverOutline) this.hoverOutline.visible = u.uLens.value < 0.5;
    this.stars.rotation.set(view.lat * DEG * 0.25, -view.lon * DEG * 0.25, 0);

    this.renderer.render(this.scene, this.camera);
  }

  /** Once a keyboard move has settled, say what is under the reticle. */
  private reportCentre() {
    if (!this.reportAt || performance.now() < this.reportAt) return;
    if (Math.abs(wrapLon(this.goal.lon - this.view.lon)) > 0.4 || Math.abs(this.goal.lat - this.view.lat) > 0.4) return;
    this.reportAt = 0;
    const { x, y } = this.centre();
    this.events.centre(this.pick(x, y), x, y);
  }

  private drawOverlay() {
    this.updateCamera();
    const view = this.view;
    const u = this.uniforms;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const cam = this.cam2d();
    const shaped = view.morph < 0.05 || view.morph > 0.95 ? 1 : 0;
    drawArcs(ctx, cam, this.arcs, this.time, this.still);
    if (this.namesShown && u.uLens.value < 0.5 && view.pitch < 0.3) {
      const wide = this.fitAlt(view.morph) * 1.05;
      if (this.regions.length) {
        drawLabels(ctx, cam, this.regionLabels, shaped, this.dpr);
      } else if (view.alt < wide) {
        drawLabels(ctx, cam, this.labels, shaped * clamp((wide - view.alt) * 2, 0, 1), this.dpr);
      }
      if (view.alt < 0.75) drawLabels(ctx, cam, this.cityLabels, shaped, this.dpr);
    }
    drawMarkers(ctx, cam, this.markers, this.time, this.still, this.markerHits);
    if (this.renderer.domElement.matches(':focus-visible')) {
      // A reticle, so keyboard users can see what Enter will open.
      const { x, y } = this.centre();
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(x + dx * 9, y + dy * 9);
        ctx.lineTo(x + dx * 21, y + dy * 21);
      }
      ctx.strokeStyle = 'rgba(4,12,30,0.85)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#ffb547';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}
