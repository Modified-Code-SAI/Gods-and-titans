// Minimap (DESIGN 9): a 2D canvas with the pre-rendered terrain (repainted when
// trees fall), gold mines, team-coloured units and buildings that the local
// player can see (or remembers), the fog of war, the camera's view quad, alert
// pings and the team's pings and markers. Left click / drag moves the camera,
// right click issues a smart order, Alt+click or a middle click pings the team;
// the input controller receives them all through `onPointer`.
import { drawIcon } from './icons.js';
import { TERRAIN, NEUTRAL_COLOR } from '../config.js';
import { BUILDINGS, UNITS } from '../data/index.js';
import { MARKS, MARK_PRIORITY } from '../data/marks.js';
import { safeColor } from './hud-dom.js';
import { displayColor, teamPalette } from '../team-colors.js';

const DRAW_INTERVAL_MS = 100; // entities + fog layer (10 Hz); the camera quad redraws every frame
const TERRAIN_REPAINT_MS = 700;
const PING_MS = 3200;

export const TERRAIN_RGB = {
  [TERRAIN.GRASS]: [86, 132, 62],
  [TERRAIN.DIRT]: [138, 110, 70],
  [TERRAIN.WATER]: [38, 86, 138],
  [TERRAIN.FOREST]: [30, 72, 38],
  [TERRAIN.ROCK]: [118, 112, 104],
  [TERRAIN.SAND]: [196, 176, 120],
};
const BASE = TERRAIN_RGB;

function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Trace a pointed star path centred at (cx, cy) with its top point facing north. */
export function drawStar(ctx, cx, cy, outerR, innerR, points = 5) {
  const n = Math.max(3, points);
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export class Minimap {
  /**
   * @param {object} o
   * @param {HTMLCanvasElement} o.canvas
   * @param {object} o.viewState
   * @param {() => object|null} o.getCamera returns the renderer's camera (getViewQuad)
   * @param {(info: {button: number, phase: 'down'|'drag'|'up', x: number, y: number, shift: boolean, ctrl: boolean, alt: boolean}) => void} [o.onPointer]
   * @param {object} [o.marks] TeamMarks: the pings and markers to draw
   */
  constructor({ canvas, viewState, getCamera, onPointer, marks }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.vs = viewState;
    this.getCamera = getCamera || (() => null);
    this.onPointer = onPointer || null;
    this.marks = marks || null;
    this.marksShown = false;
    this.W = viewState.width;
    this.H = viewState.height;
    this.pings = [];
    this.titanBeacons = [];
    this.relicBeacons = [];
    this.siteBeacons = [];
    this.objectiveBeacon = null;
    this.beaconsShown = false;
    this.lastDraw = -Infinity;
    this.lastTerrain = -Infinity;
    this.terrainVersion = -1;
    this.fogSnap = -1;
    this.fogReveal = null;
    this.pxPerTile = 0;
    this.dragging = 0; // mouse button held on the minimap + 1
    this.touchId = null; // identifier of the active touch dragging the minimap
    this.colorCache = new Map();
    this.viewQuad = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]; // refilled by camera.getViewQuad every draw

    // Layers: terrain (1 px per tile), fog (1 px per tile), entities (canvas size).
    this.terrain = document.createElement('canvas');
    this.terrain.width = this.W;
    this.terrain.height = this.H;
    this.fog = document.createElement('canvas');
    this.fog.width = this.W;
    this.fog.height = this.H;
    this.fogData = this.fog.getContext('2d').createImageData(this.W, this.H);
    this.layer = document.createElement('canvas');
    this.paintTerrain();

    this.handlers = [];
    const on = (el, type, fn, opts) => {
      el.addEventListener(type, fn, opts);
      this.handlers.push(() => el.removeEventListener(type, fn, opts));
    };
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(canvas, 'mousedown', (e) => {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      e.preventDefault();
      e.stopPropagation();
      // A ping (Alt+click, or the middle button) is one press: nothing is dragged after it.
      const ping = e.button === 1 || (e.button === 0 && e.altKey);
      this.dragging = ping ? 0 : e.button + 1;
      this.emit(e, 'down');
    });
    on(window, 'mousemove', (e) => {
      if (this.dragging === 1) this.emit(e, 'drag', 0);
    });
    on(window, 'mouseup', (e) => {
      if (!this.dragging) return;
      const b = this.dragging - 1;
      this.dragging = 0;
      if (e.button === b) this.emit(e, 'up', b);
    });
    // Touch (DESIGN 9 "Touch"): a finger on the minimap is the left button, so a tap jumps the camera there and a
    // drag sweeps it along; the page never scrolls under it.
    const findTouch = (list, id) => {
      if (!list) return null;
      if (id === null || id === undefined) return list[0] || null;
      for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
      return null;
    };
    const touchPoint = (t) => (t ? { clientX: t.clientX, clientY: t.clientY, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false } : null);
    const touchOpts = { passive: false };
    on(canvas, 'touchstart', (e) => {
      if (e.cancelable) e.preventDefault();
      if (this.touchId !== null || (e.touches && e.touches.length > 1)) return;
      const t = findTouch(e.changedTouches, null);
      if (!t) return;
      this.touchId = t.identifier ?? 0;
      this.dragging = 1;
      this.emit(touchPoint(t), 'down', 0);
    }, touchOpts);
    on(canvas, 'touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
      if (this.dragging !== 1 || this.touchId === null) return;
      const t = findTouch(e.changedTouches, this.touchId);
      if (t) this.emit(touchPoint(t), 'drag', 0);
    }, touchOpts);
    const touchEnd = (e) => {
      if (e.cancelable) e.preventDefault();
      if (this.dragging !== 1 || this.touchId === null) return;
      const t = findTouch(e.changedTouches, this.touchId);
      if (!t) return;
      this.dragging = 0;
      this.touchId = null;
      this.emit(touchPoint(t), 'up', 0);
    };
    on(canvas, 'touchend', touchEnd, touchOpts);
    on(canvas, 'touchcancel', touchEnd, touchOpts);
    if (canvas.style) canvas.style.touchAction = 'none';
    // Re-measure only when the element or the window changes size (reading
    // layout every frame would force a reflow after each HUD update).
    this.needsFit = true;
    on(window, 'resize', () => (this.needsFit = true));
    if (typeof ResizeObserver === 'function') {
      this.resizeObs = new ResizeObserver(() => (this.needsFit = true));
      this.resizeObs.observe(canvas);
    }
  }

  /** World (tile) coordinates of a client point, clamped to the map. */
  worldAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / Math.max(1, r.width)) * this.W;
    const y = ((clientY - r.top) / Math.max(1, r.height)) * this.H;
    return { x: Math.max(0, Math.min(this.W - 0.01, x)), y: Math.max(0, Math.min(this.H - 0.01, y)) };
  }

  emit(e, phase, button = e.button) {
    if (!this.onPointer) return;
    const p = this.worldAt(e.clientX, e.clientY);
    this.onPointer({ button, phase, x: p.x, y: p.y, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: !!e.altKey });
  }

  /** Flash an alert ring at a world position. */
  ping(x, y, color = '#ff4a3a') {
    this.pings.push({ x, y, color, t0: performance.now() });
    if (this.pings.length > 8) this.pings.shift();
  }

  /** Paint the terrain layer as I have seen it (felled trees are grass once seen). */
  paintTerrain() {
    const { W, H } = this;
    const map = this.vs.map;
    const terrain = this.vs.seenTerrain || map.terrain;
    const heights = map.heights;
    const ctx = this.terrain.getContext('2d');
    const img = ctx.createImageData(W, H);
    const d = img.data;
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const i = ty * W + tx;
        const t = terrain[i];
        const base = BASE[t] || BASE[TERRAIN.GRASS];
        let shade = 1;
        if (heights && heights.length === (W + 1) * (H + 1)) {
          const h0 = heights[ty * (W + 1) + tx];
          const h1 = heights[(ty + 1) * (W + 1) + tx + 1];
          shade = t === TERRAIN.WATER ? 0.85 + Math.max(-0.6, h0) * 0.35 : 0.9 + h0 * 0.25 + (h0 - h1) * 0.6;
        }
        shade *= 0.94 + hash2(tx, ty) * 0.12;
        let r = base[0] * shade;
        let g = base[1] * shade;
        let b = base[2] * shade;
        // Subtle coastal shallows tint where water meets land so islands & rivers read crisply on the chart.
        if (t === TERRAIN.WATER) {
          const shore = (tx > 0 && terrain[i - 1] !== TERRAIN.WATER)
            || (tx + 1 < W && terrain[i + 1] !== TERRAIN.WATER)
            || (ty > 0 && terrain[i - W] !== TERRAIN.WATER)
            || (ty + 1 < H && terrain[i + W] !== TERRAIN.WATER);
          if (shore) {
            r += 20;
            g += 34;
            b += 30;
          }
        }
        d[i * 4] = Math.min(255, r);
        d[i * 4 + 1] = Math.min(255, g);
        d[i * 4 + 2] = Math.min(255, b);
        d[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.terrainVersion = this.vs.seenVersion;
  }

  /** Fog image: unexplored dark, explored-but-unseen dimmed, visible clear. */
  paintFog() {
    const vs = this.vs;
    const snap = vs.snapshotCount;
    const all = !!vs.revealAll;
    if (snap !== undefined && snap === this.fogSnap && all === this.fogReveal) return;
    this.fogSnap = snap;
    this.fogReveal = all;
    const d = this.fogData.data;
    const n = this.W * this.H;
    for (let i = 0; i < n; i++) {
      const a = all || vs.visible[i] ? 0 : vs.explored[i] ? 120 : 228;
      d[i * 4 + 3] = a;
    }
    this.fog.getContext('2d').putImageData(this.fogData, 0, 0);
  }

  colorOf(owner) {
    if (this.colorPalette !== teamPalette()) {
      this.colorPalette = teamPalette(); // the team palette changed (team-colors.js)
      this.colorCache.clear();
    }
    let c = this.colorCache.get(owner);
    if (!c) {
      const p = this.vs.players[owner] || (this.vs.setup && this.vs.setup.players[owner]);
      c = owner < 0 ? '#d8c890' : displayColor(safeColor(p && p.color, NEUTRAL_COLOR));
      this.colorCache.set(owner, c);
    }
    return c;
  }

  /** Resize the backing store to the element's CSS size × devicePixelRatio. */
  fit() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(32, Math.round(r.width * dpr));
    const h = Math.max(32, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.layer.width = w;
      this.layer.height = h;
      this.lastDraw = -Infinity;
    }
    this.pxPerTile = w / this.W;
  }

  drawLayer() {
    const vs = this.vs;
    const ctx = this.layer.getContext('2d');
    const w = this.layer.width;
    const h = this.layer.height;
    const k = w / this.W;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.terrain, 0, 0, w, h);

    // Buildings and mines (under units).
    const drawRect = (tx, ty, size, fill, stroke) => {
      const x = tx * k;
      const y = ty * k;
      const s = Math.max(3, size * k);
      ctx.fillStyle = stroke;
      ctx.fillRect(x - 1, y - 1, s + 2, s + 2);
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, s, s);
    };
    // A wall segment is a thin line of its owner's colour, not a boxed block (a wall is dozens of them).
    const drawBuilding = (typeId, tx, ty, owner) => {
      const def = BUILDINGS[typeId];
      if (def && def.wall) {
        const s = Math.max(1.6, k);
        ctx.fillStyle = this.colorOf(owner);
        ctx.fillRect(tx * k, ty * k, s, s);
      } else if (typeId === 'town_center') {
        const x = tx * k;
        const y = ty * k;
        const s = Math.max(4, ((def && def.size) || 4) * k);
        ctx.fillStyle = 'rgba(0,0,0,0.92)';
        ctx.fillRect(x - 2, y - 2, s + 4, s + 4);
        ctx.fillStyle = '#f0c860';
        ctx.fillRect(x - 1, y - 1, s + 2, s + 2);
        ctx.fillStyle = this.colorOf(owner);
        ctx.fillRect(x, y, s, s);
      } else drawRect(tx, ty, (def && def.size) || 2, this.colorOf(owner), 'rgba(0,0,0,0.85)');
    };
    for (const e of vs.entities.values()) {
      if (e.k === 'm') {
        const seen = vs.isEntityVisible(e) || vs.revealAll || (typeof vs.isExplored === 'function' && vs.isExplored(Math.floor(e.x), Math.floor(e.y)));
        if (seen) drawRect(e.tx, e.ty, 3, '#ffd34a', '#3a2a00');
        continue;
      }
      if (e.k !== 'b') continue;
      if (!vs.isAlly(e.o) && !vs.isEntityVisible(e)) continue;
      drawBuilding(e.t, e.tx, e.ty, e.o);
    }
    // Remembered enemy buildings under fog.
    if (vs.lastSeen) {
      for (const [id, ls] of vs.lastSeen) {
        const cur = vs.entities.get(id);
        if (cur && vs.isEntityVisible(cur)) continue;
        drawBuilding(ls.t, ls.tx, ls.ty, ls.o);
      }
    }
    // Fog over terrain and remembered things, under live units.
    ctx.drawImage(this.fog, 0, 0, w, h);
    // Sacred sites (DESIGN 5.11): public knowledge, so drawn over the fog: a diamond in the holder's colour, pale gold when nobody holds it.
    this.siteBeacons.length = 0;
    const r = Math.max(3.2, k * 1.9);
    for (const site of vs.sites || []) {
      const x = site.x * k;
      const y = site.y * k;
      const contested = !!(site.cn || site.c === true);
      if ((site.p > 0 && site.p < 1) || contested) this.siteBeacons.push({ x: site.x, y: site.y, contested });
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fillStyle = site.o >= 0 ? this.colorOf(site.o) : '#fff0c4';
      ctx.fill();
      ctx.lineWidth = Math.max(1, k * 0.45);
      ctx.strokeStyle = site.p > 0 ? '#ffffff' : 'rgba(0,0,0,0.9)';
      ctx.stroke();
    }
    // Units (mortal forces first, then hero Gods & Titans on top as gold-rimmed star insignias).
    const dot = Math.max(2.2, k * 1.15);
    const heroes = [];
    for (const e of vs.entities.values()) {
      if (e.k !== 'u') continue;
      if (!vs.isAlly(e.o) && !vs.isEntityVisible(e)) continue;
      const ud = UNITS[e.t];
      if (ud && (ud.class === 'titan' || ud.class === 'god')) {
        heroes.push({ e, titan: ud.class === 'titan' });
        continue;
      }
      const x = (e.ix ?? e.x) * k;
      const y = (e.iy ?? e.y) * k;
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(x - dot / 2 - 0.75, y - dot / 2 - 0.75, dot + 1.5, dot + 1.5);
      ctx.fillStyle = this.colorOf(e.o);
      ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
    }
    this.titanBeacons.length = 0;
    this.relicBeacons.length = 0;
    for (const { e, titan } of heroes) {
      const x = (e.ix ?? e.x) * k;
      const y = (e.iy ?? e.y) * k;
      if (titan) this.titanBeacons.push({ x: e.ix ?? e.x, y: e.iy ?? e.y, o: e.o });
      const outer = Math.max(titan ? 5.6 : 4.2, dot * (titan ? 1.95 : 1.5));
      const inner = outer * 0.48;
      // Soft golden presence halo behind God & Titan stars so hero locations read instantly amid dense armies
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, outer * 1.48, 0, Math.PI * 2);
      ctx.fillStyle = titan ? 'rgba(255, 236, 150, 0.24)' : 'rgba(240, 200, 96, 0.18)';
      ctx.fill();
      ctx.restore();
      // dark outline star under the gilded insignia so it reads over snow, sand, and grass
      drawStar(ctx, x, y, outer + 1.1, inner + 0.6, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.fill();
      drawStar(ctx, x, y, outer, inner, 5);
      ctx.fillStyle = this.colorOf(e.o);
      ctx.fill();
      ctx.lineWidth = Math.max(1, k * 0.42);
      ctx.strokeStyle = titan ? '#fff0a8' : '#f0c860';
      ctx.stroke();
    }
    // Relics on the ground or still guarded (DESIGN 5.15): a gold diamond, brighter once free.
    const rs = Math.max(3, k * 1.6);
    for (const r of vs.relics || []) {
      if ((r.s !== 'g' && r.s !== 'k') || !vs.relicKnown(r)) continue;
      if (r.s === 'g') this.relicBeacons.push({ x: r.x, y: r.y });
      const x = r.x * k;
      const y = r.y * k;
      ctx.beginPath();
      ctx.moveTo(x, y - rs);
      ctx.lineTo(x + rs, y);
      ctx.lineTo(x, y + rs);
      ctx.lineTo(x - rs, y);
      ctx.closePath();
      ctx.fillStyle = r.s === 'g' ? '#fff3b0' : '#e0a93a';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(40,20,0,0.9)';
      ctx.stroke();
    }
    // Active campaign mission objective spot (visible over fog so players always know where the next target lies).
    const cp = typeof vs.campaign === 'function' ? vs.campaign() : null;
    this.objectiveBeacon = cp && cp.at && Number.isFinite(cp.at.x) && Number.isFinite(cp.at.y)
      ? { x: cp.at.x, y: cp.at.y }
      : null;
  }

  /**
   * Redraw. The fog and entity layer refresh at 10 Hz; the camera quad and
   * pings every call.
   * @param {number} [now] performance.now()
   */
  update(now = performance.now()) {
    if (!this.canvas.isConnected) return;
    if (this.needsFit) {
      this.needsFit = false;
      this.fit();
    }
    if (this.vs.seenVersion !== this.terrainVersion && now - this.lastTerrain > TERRAIN_REPAINT_MS) {
      this.lastTerrain = now;
      this.paintTerrain();
      this.lastDraw = -Infinity;
    }
    let dirty = false;
    if (now - this.lastDraw >= DRAW_INTERVAL_MS) {
      this.lastDraw = now;
      this.paintFog();
      this.drawLayer();
      dirty = true;
    }
    const cam = this.getCamera();
    const quad = cam && typeof cam.getViewQuad === 'function' ? cam.getViewQuad(this.viewQuad) : null;
    const quadSig = quad ? quad.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ') : '';
    if (quadSig !== this.quadSig) {
      this.quadSig = quadSig;
      dirty = true;
    }
    // Nothing moved: keep the last frame (pings, marks and live hero/relic beacons animate).
    const marks = this.marks ? this.marks.active(now) : null;
    const marked = !!marks && marks.length > 0;
    const hasBeacons = this.titanBeacons.length > 0 || this.relicBeacons.length > 0 || this.siteBeacons.length > 0 || !!this.objectiveBeacon;
    if (!dirty && !this.pings.length && !this.pingsShown && !marked && !this.marksShown && !hasBeacons && !this.beaconsShown) return;
    this.pingsShown = this.pings.length > 0;
    this.marksShown = marked;
    this.beaconsShown = hasBeacons;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const k = w / this.W;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.layer, 0, 0);

    // Live pulsing beacons for colossal Titans and unclaimed ground Relics so strategic threats/prizes pop immediately.
    if (hasBeacons) {
      const unit = w / 200;
      const tSafe = Number.isFinite(now) ? now : 0;
      ctx.save();
      for (const tb of this.titanBeacons) {
        const pulse = 0.5 + 0.5 * Math.sin(tSafe * 0.0055);
        const rad = Math.max(1, (6.2 + pulse * 3.8) * unit);
        ctx.beginPath();
        ctx.arc(tb.x * k, tb.y * k, rad, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.3, 1.8 * unit);
        ctx.strokeStyle = '#fff0a8';
        ctx.globalAlpha = 0.34 + 0.52 * (1 - pulse);
        ctx.stroke();
      }
      for (const rb of this.relicBeacons) {
        const pulse = 0.5 + 0.5 * Math.sin(tSafe * 0.0045 + 1.2);
        const rad = Math.max(1, (4.2 + pulse * 3.0) * unit);
        ctx.beginPath();
        ctx.arc(rb.x * k, rb.y * k, rad, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.1, 1.4 * unit);
        ctx.strokeStyle = '#ffe998';
        ctx.globalAlpha = 0.3 + 0.48 * (1 - pulse);
        ctx.stroke();
      }
      for (const sb of this.siteBeacons) {
        const pulse = 0.5 + 0.5 * Math.sin(tSafe * (sb.contested ? 0.009 : 0.0055));
        const rad = Math.max(1, (4.8 + pulse * 3.6) * unit);
        ctx.beginPath();
        ctx.arc(sb.x * k, sb.y * k, rad, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.2, 1.6 * unit);
        ctx.strokeStyle = sb.contested ? '#ff8a6a' : '#fff6cf';
        ctx.globalAlpha = 0.36 + 0.52 * (1 - pulse);
        ctx.stroke();
      }
      if (this.objectiveBeacon) {
        const ob = this.objectiveBeacon;
        const ox = ob.x * k;
        const oy = ob.y * k;
        const pulse = (tSafe * 0.00075) % 1;
        const rad = Math.max(1, (4.5 + pulse * 8.5) * unit);
        ctx.beginPath();
        ctx.arc(ox, oy, rad, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.4, 2.0 * unit);
        ctx.strokeStyle = '#ffd966';
        ctx.globalAlpha = (1 - pulse) * 0.88;
        ctx.stroke();
        // Crisp gilded mission star reticle at the objective center
        ctx.globalAlpha = 0.96;
        const sR = Math.max(3.6, 4.4 * unit);
        drawStar(ctx, ox, oy, sR + 1, sR * 0.45 + 0.5, 4);
        ctx.fillStyle = 'rgba(0,0,0,0.9)';
        ctx.fill();
        drawStar(ctx, ox, oy, sR, sR * 0.45, 4);
        ctx.fillStyle = '#ffe680';
        ctx.fill();
      }
      ctx.restore();
    }

    // Camera view quad: subtle interior tint, high-contrast shadow + gilded ivory rim, and crisp golden corner pins.
    if (quad && quad.length === 4) {
      const pts = quad.map((p) => [Math.max(-1, Math.min(w + 1, p.x * k)), Math.max(-1, Math.min(h + 1, p.y * k))]);
      ctx.save();
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 236, 170, 0.06)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.8, w / 120);
      ctx.strokeStyle = 'rgba(0,0,0,0.68)';
      ctx.stroke();
      ctx.lineWidth = Math.max(0.95, w / 230);
      ctx.strokeStyle = 'rgba(255,248,224,0.95)';
      ctx.stroke();
      // Subtle golden corner pins so the frustum stays razor-sharp across bright snow, desert, and dark lava
      const pin = Math.max(1.4, w / 145);
      ctx.fillStyle = '#ffe39a';
      for (const [x, y] of pts) ctx.fillRect(x - pin * 0.5, y - pin * 0.5, pin, pin);
      ctx.restore();
    }

    // Alert pings: expanding rings.
    if (this.pings.length) {
      this.pings = this.pings.filter((p) => now - p.t0 < PING_MS);
      for (const p of this.pings) {
        // (A ping raised during this frame can be newer than the frame's timestamp: never a negative radius.)
        const t = Math.max(0, (now - p.t0) / PING_MS);
        for (let r = 0; r < 2; r++) {
          const tt = (t * 3 + r * 0.5) % 1;
          ctx.beginPath();
          ctx.arc(p.x * k, p.y * k, (2 + tt * 14) * (w / 200), 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1.5, w / 140);
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = (1 - tt) * (1 - t * 0.6);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
    if (marked) this.drawMarks(ctx, marks, w, h, now);
  }

  /**
   * The team's pings and markers: two rings spreading in the sender's colour, and a badge with the
   * kind's icon on the spot (kept inside the map when the spot is at its edge). A mark fades out
   * over its last moments.
   */
  drawMarks(ctx, marks, w, h, now) {
    const ordered = marks.length > 1 ? [...marks].sort((a, b) => (MARK_PRIORITY[a.kind] || 0) - (MARK_PRIORITY[b.kind] || 0)) : marks;
    const k = w / this.W;
    const unit = w / 200;
    const r = Math.max(6, w * 0.036);
    ctx.save();
    ctx.lineWidth = Math.max(1.5, w / 120);
    for (const m of ordered) {
      const fade = Math.min(1, Math.max(0, (m.t1 - now) / 800));
      const t = Math.max(0, (now - m.t0) / 1000);
      ctx.strokeStyle = this.colorOf(m.from);
      for (let i = 0; i < 2; i++) {
        const tt = (t * 0.8 + i * 0.5) % 1;
        ctx.beginPath();
        ctx.arc(m.x * k, m.y * k, r * 0.8 + tt * 13 * unit, 0, Math.PI * 2);
        ctx.globalAlpha = (1 - tt) * 0.9 * fade;
        ctx.stroke();
      }
    }
    ctx.font = `${Math.round(r * 1.25)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const m of ordered) {
      const def = MARKS[m.kind];
      if (!def) continue;
      const x = Math.min(w - r - 1, Math.max(r + 1, m.x * k));
      const y = Math.min(h - r - 1, Math.max(r + 1, m.y * k));
      ctx.globalAlpha = Math.min(1, Math.max(0, (m.t1 - now) / 800));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 10, 16, 0.88)';
      ctx.fill();
      ctx.strokeStyle = this.colorOf(m.from);
      ctx.stroke();
      if (!drawIcon(ctx, def.icon, x, y, r * 1.35)) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(def.icon, x, y + 0.5);
      }
    }
    ctx.restore();
  }

  dispose() {
    for (const off of this.handlers.splice(0)) off();
    if (this.resizeObs) this.resizeObs.disconnect();
    this.onPointer = null;
  }
}
