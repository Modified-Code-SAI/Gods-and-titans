// Game audio bridge (DESIGN 9, 10.1): turns view-state events into positional SFX, drives the
// world ambience layers from camera land/time/weather/battle heat, triggers ambient worker work
// sounds near the camera, and speaks AI taunts in each pantheon's voice. Extracted from game.js.
import { sfx } from '../audio/sfx.js';
import { impactSound, deathSound } from '../audio/sfx-impacts.js';
import { ambience, ambienceMix, sampleLand } from '../audio/ambience.js';
import { UNITS, BUILDINGS } from '../data/index.js';
import { TauntVoice } from './taunt-voice.js';

export const AMBIENT_MS = 800; // worker chop / mine / build sounds near the camera
export const AMBIENT_REACH = 16; // tiles from the camera target at the default zoom
export const SPELL_SOUNDS = { lightning: 'lightning', fire: 'fire', sun: 'fire' };
export const PROJECTILE_SOUNDS = {
  arrow: 'attack_ranged',
  spear: 'attack_ranged',
  rock: 'attack_ranged',
  feather: 'attack_ranged',
  leaf: 'attack_ranged',
  ice: 'attack_ranged',
  bolt: 'lightning',
  fireball: 'fire',
  sunray: 'fire',
};

/**
 * How much farther sounds carry than at the default zoom: with the camera pulled
 * back, more of the map is on screen, so a fight at the top edge must stay audible
 * (it keeps growing past the old far limit, up to 4.5: sounds carry 135 tiles, across a whole medium map).
 */
export function hearingScale(cam) {
  const base = (cam && cam.opts && cam.opts.defaultDistance) || 25;
  const k = cam && Number.isFinite(cam.distance) ? cam.distance / base : 1;
  return Math.max(0.8, Math.min(4.5, k));
}

/**
 * Sound and volume for a spell effect. Heals, quakes, meteors and storms are told
 * apart by their shape (most abilities would otherwise share the sparkling 'magic'
 * chime); the rest by element. The healing bells are for heals, buffs and shields only.
 */
export function effectSound(ev) {
  switch (ev.shape) {
    case 'heal':
      return ['heal', 1];
    case 'quake':
      return ['lightning', 0.6]; // its low rumble, without the full crack
    case 'meteor':
      return ['fire', 1];
    case 'storm':
      return ['lightning', ev.el === 'lightning' ? 1 : 0.6];
    default:
      break;
  }
  if (ev.el === 'holy') return [ev.shape === 'buff' || ev.shape === 'shield' ? 'heal' : 'magic', 1];
  return [SPELL_SOUNDS[ev.el] || 'magic', 1];
}

/**
 * Play a positional world sound if visible under the fog of war (falls back to audible if viewState has no visibility check).
 * @param {object} game
 */
export function playWorldSound(game, name, x, y, volume = 1) {
  const vs = game.viewState;
  if (vs && typeof vs.isVisibleAt === 'function' && Number.isFinite(x) && Number.isFinite(y) && !vs.isVisibleAt(x, y)) return;
  sfx.play(name, { x, y, volume });
}

/**
 * Play combat-event audio (attack, projectile, hit, death, effect) for a single view-state event.
 * Returns true if the event was handled here.
 */
export function playCombatSound(game, ev) {
  const vs = game.viewState;
  switch (ev.type) {
    case 'death': {
      const [dName, dVol] = deathSound(ev, ev.k === 'b' ? BUILDINGS[ev.t] : UNITS[ev.t]);
      game.worldSound(dName, ev.x, ev.y, dVol);
      return true;
    }
    case 'attack':
      if (!ev.ranged) {
        const p = game.entityPos(ev.src);
        if (p) game.worldSound('attack_melee', p.x, p.y);
      }
      return true;
    case 'projectile': {
      const name = PROJECTILE_SOUNDS[ev.kind] || 'magic';
      game.worldSound(name, ev.fx, ev.fy, name === 'attack_ranged' ? 1 : 0.6);
      return true;
    }
    case 'hit': {
      const p = game.entityPos(ev.dst);
      if (p) {
        const s = ev.src ? vs.entities.get(ev.src) : null;
        const srcDef = s ? (s.k === 'b' ? BUILDINGS[s.t] : UNITS[s.t]) : null;
        const [hName, hVol] = impactSound({ kind: p.e.k, id: p.e.t, def: p.e.k === 'b' ? BUILDINGS[p.e.t] : UNITS[p.e.t] }, srcDef ? { def: srcDef } : null);
        game.worldSound(hName, p.x, p.y, hVol);
        const cam = game.renderer && game.renderer.camera;
        if (cam && cam.target && Math.hypot(p.x - cam.target.x, p.y - cam.target.y) < 20 * hearingScale(cam)) {
          game.battleHeat = (game.battleHeat || 0) + 1;
        }
      }
      return true;
    }
    case 'effect': {
      const [name, volume] = effectSound(ev);
      // A telegraphed effect (a god power's bolts, a delayed blast) sounds when it lands.
      if (ev.delay > 0) setTimeout(() => !game.disposed && game.worldSound(name, ev.x, ev.y, volume), ev.delay * 1000);
      else game.worldSound(name, ev.x, ev.y, volume);
      return true;
    }
    default:
      return false;
  }
}

/**
 * The world's ambience (src/audio/ambience.js): the land around the camera is sampled twice a second,
 * the hour comes from the renderer, and fighting in earshot (hits counted in `battleHeat`) quiets the birds.
 */
export function updateWorldAmbience(game, now, cam) {
  if (!ambience.running) {
    if (!sfx.ready || !sfx.shared) return;
    ambience.start(sfx.shared);
  }
  const last = game.ambienceAt || 0;
  const dt = Math.min(1, Math.max(0, (now - last) / 1000));
  game.ambienceAt = now;
  game.battleHeat = (game.battleHeat || 0) * Math.exp(-dt / 4);
  if (cam && cam.target && (!game.land || now - game.landAt > 500)) {
    const vs = game.viewState;
    const scale = hearingScale(cam);
    game.land = sampleLand(vs.seenTerrain || vs.map.terrain, vs.width, vs.height, cam.target.x, cam.target.y, Math.round(10 * scale));
    game.landAt = now;
  }
  const tod = game.renderer && game.renderer.timeOfDay;
  const weather = game.renderer && game.renderer.weather;
  const land = game.land || { water: 0, forest: 0 };
  ambience.update(ambienceMix({
    hour: tod ? tod.hour : 12,
    water: land.water,
    forest: land.forest,
    zoom: hearingScale(cam),
    battle: Math.min(1, game.battleHeat / 10),
    rain: weather ? weather.rain : 0,
    snow: weather ? weather.snow : 0,
    hidden: typeof document !== 'undefined' && !!document.hidden,
  }));
}

/** Occasional chop / mine / hammer / prayer sounds from own workers working near the camera. */
export function playAmbientWorkerSound(game, now) {
  if (now - game.lastAmbient < AMBIENT_MS || !game.renderer || game.paused) return;
  game.lastAmbient = now;
  const cam = game.renderer.camera;
  if (!cam || !cam.target) return;
  const vs = game.viewState;
  const reach = AMBIENT_REACH * hearingScale(cam);
  const cands = [];
  for (const e of vs.entities.values()) {
    if (e.k !== 'u' || e.o !== vs.myIndex) continue;
    if (e.st !== 'gather' && e.st !== 'build' && e.st !== 'pray') continue;
    // A worker on its way to the tree or mine already has the 'gather' state; it is still
    // moving while the drawn position (ix, iy) trails the newest one.
    if (e.ix !== undefined && Math.abs(e.ix - e.x) + Math.abs(e.iy - e.y) > 0.08) continue;
    const d = Math.hypot(e.x - cam.target.x, e.y - cam.target.y);
    if (d < reach) cands.push(e);
  }
  if (!cands.length) return;
  const e = cands[Math.floor(Math.random() * cands.length)];
  if (e.st === 'pray') {
    if (Math.random() < 0.25) sfx.play('pray', { x: e.x, y: e.y, volume: 0.5 });
  } else if (e.st === 'build') sfx.play('build', { x: e.x, y: e.y, volume: 0.45 });
  else sfx.play(e.tg ? 'mine' : 'chop', { x: e.x, y: e.y, volume: 0.5 });
}

/** Cohesive per-match audio controller owned by Game. */
export class GameAudio {
  constructor(game) {
    this.game = game;
    this.taunts = new TauntVoice();
  }

  preloadTaunts(setup, viewState) {
    this.taunts.preload(
      ((setup && setup.players) || []).map((p, i) => p && p.kind === 'ai' && ((viewState && viewState.players[i]) || p).pantheon),
    );
  }

  sayTaunt(line) {
    sfx.play('taunt');
    const g = this.game;
    const vs = g.viewState;
    const p = Number.isInteger(line.from) ? (vs && vs.players[line.from]) || (g.setup && g.setup.players[line.from]) : null;
    if (p) this.taunts.say(line, p.pantheon);
  }

  updateAmbience(now, cam) {
    updateWorldAmbience(this.game, now, cam);
  }

  ambientSounds(now) {
    playAmbientWorkerSound(this.game, now);
  }

  dispose() {
    this.taunts.stop();
    ambience.stop();
  }
}
