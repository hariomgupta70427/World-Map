/** 2D layer drawn over the WebGL canvas: place names, pins, pulses, arcs, the ISS. */
import { DEG, greatCircle, normalAt, project, type ViewState } from './math';

export interface Label {
  lon: number;
  lat: number;
  text: string;
  /** Approximate angular size in radians; bigger places are named sooner. */
  size: number;
  kind: 'country' | 'region' | 'city' | 'capital';
}

export interface Marker {
  id: string;
  lon: number;
  lat: number;
  kind: 'capital' | 'quake' | 'heritage' | 'event' | 'iss';
  title: string;
  detail?: string;
  url?: string;
  /** Quake magnitude, used for size. */
  weight?: number;
}

export interface Arc {
  from: [number, number];
  to: [number, number];
}

export interface Camera2D {
  view: ViewState;
  /** World position of the camera. */
  eye: { x: number; y: number; z: number };
  toScreen(x: number, y: number, z: number, out: [number, number]): boolean;
  pxPerRadian: number;
  width: number;
  height: number;
}

const p: [number, number, number] = [0, 0, 0];
const nrm: [number, number, number] = [0, 0, 0];
const scr: [number, number] = [0, 0];

/** Screen position of a geographic point, or null when it is behind the globe or off screen. */
function place(cam: Camera2D, lon: number, lat: number, h = 0): [number, number] | null {
  project(lon, lat, h, cam.view, p);
  normalAt(lon, lat, cam.view, nrm);
  const facing = nrm[0] * (cam.eye.x - p[0]) + nrm[1] * (cam.eye.y - p[1]) + nrm[2] * (cam.eye.z - p[2]);
  if (h < 0.02) {
    if (facing <= 0) return null;
  } else if (cam.view.morph < 0.5) {
    // Hidden when the line of sight passes through the globe before reaching the point.
    const dx = p[0] - cam.eye.x;
    const dy = p[1] - cam.eye.y;
    const dz = p[2] - cam.eye.z;
    const t = -(cam.eye.x * dx + cam.eye.y * dy + cam.eye.z * dz) / (dx * dx + dy * dy + dz * dz);
    if (t > 0 && t < 1 && Math.hypot(cam.eye.x + dx * t, cam.eye.y + dy * t, cam.eye.z + dz * t) < 0.995) return null;
  }
  if (!cam.toScreen(p[0], p[1], p[2], scr)) return null;
  if (scr[0] < -60 || scr[1] < -60 || scr[0] > cam.width + 60 || scr[1] > cam.height + 60) return null;
  return [scr[0], scr[1]];
}

const FONT = "'Anek Latin Variable', 'Anek Devanagari Variable', sans-serif";

interface Sprite {
  image: HTMLCanvasElement;
  /** Text width in CSS pixels, without the padding around it. */
  text: number;
  width: number;
  height: number;
}

/** Outlined text is slow to draw, so each name is painted once and then copied. */
const sprites = new Map<string, Sprite>();
// Names painted before the web font arrived would keep the fallback face for good.
if (typeof document !== 'undefined') document.fonts?.addEventListener('loadingdone', () => sprites.clear());

function sprite(text: string, size: number, city: boolean, dpr: number): Sprite {
  const key = `${text}|${size}|${city}|${dpr}`;
  const hit = sprites.get(key);
  if (hit) return hit;
  if (sprites.size > 700) sprites.clear();
  const image = document.createElement('canvas');
  const ctx = image.getContext('2d')!;
  const font = `${city ? 450 : 620} ${size}px ${FONT}`;
  ctx.font = font;
  const measured = ctx.measureText(text).width;
  const width = Math.ceil(measured) + 8;
  const height = Math.ceil(size * 1.5) + 6;
  image.width = Math.ceil(width * dpr);
  image.height = Math.ceil(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4, 12, 30, 0.82)';
  ctx.lineWidth = 3;
  ctx.strokeText(text, width / 2, height / 2);
  ctx.fillStyle = city ? '#d7e3fa' : '#ffffff';
  ctx.fillText(text, width / 2, height / 2);
  const made = { image, text: measured, width, height };
  sprites.set(key, made);
  return made;
}

export function drawLabels(ctx: CanvasRenderingContext2D, cam: Camera2D, labels: Label[], alpha: number, dpr: number) {
  if (alpha <= 0.01) return;
  const taken: number[] = [];
  let drawn = 0;
  ctx.globalAlpha = alpha;
  for (const label of labels) {
    if (drawn > 70) break;
    const apparent = label.size * cam.pxPerRadian;
    const city = label.kind === 'city' || label.kind === 'capital';
    // Countries and regions arrive sorted by size, so the first too-small one ends the list.
    if (!city && apparent < 46) break;
    const at = place(cam, label.lon, label.lat);
    if (!at) continue;
    const size = city ? 12 : label.kind === 'region' ? 13 : Math.round(Math.min(19, Math.max(12, apparent / 14)));
    const art = sprite(label.text, size, city, dpr);
    if (!city && art.text > apparent * 1.25) continue;
    const x = city ? at[0] + art.text / 2 + 8 : at[0];
    const y = at[1];
    const left = x - art.text / 2 - 4;
    const top = y - size / 2 - 3;
    const right = x + art.text / 2 + 4;
    const bottom = y + size / 2 + 3;
    let clash = false;
    for (let i = 0; i < taken.length; i += 4) {
      if (left < taken[i + 2] && right > taken[i] && top < taken[i + 3] && bottom > taken[i + 1]) {
        clash = true;
        break;
      }
    }
    if (clash) continue;
    taken.push(left, top, right, bottom);
    drawn++;
    ctx.drawImage(art.image, x - art.width / 2, y - art.height / 2, art.width, art.height);
    if (city) {
      ctx.beginPath();
      ctx.arc(at[0], at[1], label.kind === 'capital' ? 3.4 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = label.kind === 'capital' ? '#ffd166' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(4, 12, 30, 0.82)';
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

export function drawMarkers(
  ctx: CanvasRenderingContext2D,
  cam: Camera2D,
  markers: Marker[],
  time: number,
  still: boolean,
  hits: { x: number; y: number; r: number; marker: Marker }[],
) {
  hits.length = 0;
  for (const m of markers) {
    const h = m.kind === 'iss' ? 0.065 : 0;
    const at = place(cam, m.lon, m.lat, h);
    if (!at) continue;
    const [x, y] = at;
    let r = 6;
    if (m.kind === 'quake') {
      r = Math.max(3, ((m.weight ?? 4) - 3) * 3.2);
      const phase = still ? 0.4 : (time * 0.55 + (x + y) * 0.003) % 1;
      ctx.beginPath();
      ctx.arc(x, y, r + phase * r * 2.4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 112, 82, ${0.75 * (1 - phase)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 96, 64, 0.75)';
      ctx.fill();
    } else if (m.kind === 'capital') {
      const phase = still ? 0 : (time * 0.7) % 1;
      ctx.beginPath();
      ctx.arc(x, y, 6 + phase * 14, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 209, 102, ${1 - phase})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#08122a';
      ctx.stroke();
    } else if (m.kind === 'heritage') {
      ctx.beginPath();
      ctx.moveTo(x, y - 6.4);
      ctx.lineTo(x + 6.4, y);
      ctx.lineTo(x, y + 6.4);
      ctx.lineTo(x - 6.4, y);
      ctx.closePath();
      ctx.fillStyle = '#7ee8c7';
      ctx.fill();
      ctx.strokeStyle = '#08122a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (m.kind === 'event') {
      r = 5;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y + r * 0.8);
      ctx.lineTo(x - r, y + r * 0.8);
      ctx.closePath();
      ctx.fillStyle = '#ffb020';
      ctx.fill();
      ctx.strokeStyle = '#08122a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // The space station: body and two solar panels.
      r = 11;
      const ground = place(cam, m.lon, m.lat, 0);
      if (ground) {
        ctx.beginPath();
        ctx.moveTo(ground[0], ground[1]);
        ctx.lineTo(x, y);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = '#8fc0ff';
      ctx.fillRect(x - 13, y - 4, 8, 8);
      ctx.fillRect(x + 5, y - 4, 8, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.fillRect(x - 5, y - 0.75, 10, 1.5);
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('ISS', x, y - 12);
    }
    hits.push({ x, y, r: Math.max(r, 9), marker: m });
  }
}

export function drawArcs(ctx: CanvasRenderingContext2D, cam: Camera2D, arcs: Arc[], time: number, still: boolean) {
  if (!arcs.length) return;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.setLineDash([3, 7]);
  ctx.lineDashOffset = still ? 0 : -time * 24;
  ctx.strokeStyle = 'rgba(255, 224, 150, 0.9)';
  for (const arc of arcs) {
    const pts = greatCircle(arc.from, arc.to, 32);
    const lift = Math.min(0.12, Math.acos(Math.cos((arc.to[1] - arc.from[1]) * DEG)) * 0.3 + 0.015);
    ctx.beginPath();
    let pen = false;
    let lastX = 0;
    for (let i = 0; i < pts.length; i++) {
      const h = Math.sin((i / (pts.length - 1)) * Math.PI) * lift;
      const at = place(cam, pts[i][0], pts[i][1], h);
      if (!at || (pen && Math.abs(at[0] - lastX) > cam.width * 0.5)) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(at[0], at[1]);
      else ctx.moveTo(at[0], at[1]);
      pen = true;
      lastX = at[0];
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
