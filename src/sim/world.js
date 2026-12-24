// The authoritative game simulation (DESIGN sections 3, 5 and 6). Runs in
// Node and the browser; deterministic for a given setup and command stream.
import {
  DT, START_RESOURCES, START_WORKERS, POP_MAX, GOD_XP_LEVELS, GOD_MAX_LEVEL, GOD_LEVEL_HP, GOD_LEVEL_DAMAGE,
  GOD_LEVEL_ARMOR, XP_RANGE, UNDER_ATTACK_COOLDOWN, NEUTRAL, PLAYER_COLORS, MINE_SLOTS,
  HANDICAPS, CANCEL_BUILD_REFUND,
} from '../config.js';
import { BUILDINGS, GOLD_MINE, PANTHEONS, PANTHEON_LIST, getUnitType, xpValue } from '../data/index.js';
import { NO_MODS, computeMods, buildingMods, unitMods } from '../data/upgrades.js';
import { boonStartBonus, getBoon, ORACLE_BOONS, ORACLE_BOON_BY_ID, ASCENSION_MUTATOR_BY_ID } from '../data/progression.js';
import { canRank, rankForXp, rankBonus, killXp } from '../data/ranks.js';
import { newStats, costValue } from '../data/score.js';
import { RNG, hashSeed } from './rng.js';
import { generateMap, mapOptions } from './mapgen.js';
import { MapState } from './map-state.js';
import { PathService } from './pathfinding.js';
import { SpatialHash } from './spatial.js';
import { updateMovement } from './movement.js';
import { computeDerived, tickStatuses, updateAuras } from './status.js';
import { dealDamage, updateProjectiles, updateTower } from './combat.js';
import { updateDelayed, updateFields, defaultManualMask, refreshAutocast, applyDashHits } from './abilities.js';
import { computePrayerSpots, mineSpots, nearestMine } from './economy.js';
import { canPlace, placementError, findPlacement, updateConstruction, updateBuildingRepair } from './construction.js';
import { updateProduction } from './production.js';
import { cancelMerge } from './homes.js';
import { awardSpoils, accrueBlessedFaith } from './spoils.js';
import { spawnCreeps } from './creeps.js';
import { setupRelics, updateRelics, onCampMemberKilled, onCarrierKilled } from './relics.js';
import { setOrder, discardOrder, updateUnit, onUnitAttacked } from './orders.js';
import { applyCommand, normalizeCommand, MAX_COMMANDS_PER_TICK } from './commands.js';
import { buildSnapshot } from './snapshot.js';
import { PEACE_ANCHOR, peaceBlocksFootprint, peaceSeconds } from './peace.js';
import { newPowerState, updatePowers, boonPct } from './powers.js';
import { createSurvival, updateSurvival, survivalOn } from './survival.js';
import { isTutorial, tutorialStart } from './tutorial.js';
import { campaignOn, missionOf, campaignStart, createCampaign, updateCampaign, campaignVictory } from './campaign.js';
import { startOf } from '../data/twists.js';
import { createSites, updateSites, accrueSiteFaith, sacredVictoryOn, siteBlocksFootprint } from './sacred.js';
import { hyp, distPointRectSq, round2 } from './common.js';
import { buildingsNear } from './building-grid.js';

const queryBuildingsTmp = [];

const ERRORS_GOLD = 'Not enough gold.';
const ERRORS_WOOD = 'Not enough wood.';
const ERRORS_FAITH = 'Not enough faith.';

export class World {
  /**
   * @param {object} setup GameSetup (DESIGN 6.1)
   * @param {object} mapData MapData (DESIGN 6.7)
   */
  constructor(setup, mapData) {
    this.setup = setup;
    this.mapData = mapData;
    this.map = new MapState(mapData);
    this.rng = new RNG(hashSeed(`${setup.seed}:sim`));
    this.boonRng = new RNG(hashSeed(`${setup.seed}:boons`));
    this.soloHuman = !isTutorial(setup) && setup.players.filter((sp) => (sp.kind || 'human') === 'human').length === 1;
    this.tickCount = 0;
    this.time = 0;
    this.entities = new Map();
    this.unitList = [];
    this.buildingList = [];
    this.mineList = [];
    this.auraHolders = [];
    this.camps = [];
    this.relics = []; // sim/relics.js
    this.nextId = 1;
    this.nextFieldId = 1;
    this.events = [];
    this.felled = [];
    this.felledAll = [];
    this.projectiles = [];
    this.delayed = [];
    this.fields = [];
    this.reveals = [];
    this.cmdQueue = [];
    // Standing team orders (sim/team-orders.js): never in a snapshot, read by the AIs of the sender's team.
    this.teamMarks = [];
    this.markSeq = 0;
    this.onCommand = null; // (tick, player, command) for every command accepted: the replay recorder (src/game/replay.js)
    this.hash = new SpatialHash(this.map.width, this.map.height, 2);
    this.paths = new PathService(this.map);
    // The largest radius among living units (at least 0.5): spatial-hash queries widen by it so they find
    // every unit whose edge is in reach. It shrinks again when the last unit that big is gone (dropDead).
    this.maxRadius = 0.5;
    this._bgrid = null; // building-grid.js, rebuilt on demand (not saved)
    this._defeatCounts = null; // scratch counts for checkDefeats (not saved)
    this._dropOffs = null; // per-player drop-off cache (not saved)
    this._tmpQuery = [];
    this._tmpTarget = [];
    this._tmpSteer = [];
    this._tmpSurround = [];
    this.gameOver = null;
    this.winningTeam = null;
    // Decade of Peace: until peaceEnd (game seconds) players cannot harm each other (see canHarm).
    this.peaceEnd = peaceSeconds(setup);
    this.peace = this.peaceEnd > 0;
    // Trial of the Titans: every player on one team against waves of monsters (survival.js); null in other games.
    this.survival = createSurvival(this);
    // A campaign mission (5.16): its scripted events and objectives (campaign.js); null in other games.
    this.campaign = createCampaign(this);
    // Sacred Sites (5.11): the map's holy ground, and the Sacred Victory countdown ({ team, end } while a team holds them all).
    this.sites = createSites(mapData.sacred);
    this.sacredVictory = sacredVictoryOn(setup) && this.sites.length > 0;
    this.sacred = null;
    this.perf = { lastTickMs: 0, commandErrors: 0, lastCommandError: '' };

    const pickRng = this.rng.fork('pantheons');
    // The daily challenge's twist (data/twists.js) may change everyone's start.
    this.start = startOf(setup, START_RESOURCES, START_WORKERS);
    const mut = this.soloHuman && typeof setup.mutator === 'string' ? ASCENSION_MUTATOR_BY_ID[setup.mutator] || null : null;
    this.mutator = mut ? mut.id : null;
    this.players = setup.players.map((sp, i) => {
      let pantheon = sp.pantheon;
      if (typeof pantheon !== 'string' || !Object.hasOwn(PANTHEONS, pantheon)) pantheon = pickRng.pick(PANTHEON_LIST).id;
      const boons = i === 0 && Array.isArray(setup.campaignBoons)
        ? [...new Set(setup.campaignBoons.filter((id) => !!getBoon(id)))]
        : (mut && mut.enemyBoon && i !== 0 && (sp.kind || 'human') === 'ai' ? [mut.enemyBoon] : []);
      const sb = boons.length ? boonStartBonus(boons) : null;
      const pb = i === 0 && mut && mut.playerBonus ? mut.playerBonus : null;
      return {
        index: i,
        name: sp.name || `Player ${i + 1}`,
        team: survivalOn(setup) ? 1 : sp.team ?? i + 1, // the Trial of the Titans is played together
        pantheon,
        color: sp.color || PLAYER_COLORS[i % PLAYER_COLORS.length],
        kind: sp.kind || 'human',
        difficulty: sp.difficulty ?? null,
        handicap: HANDICAPS.includes(sp.handicap) ? sp.handicap / 100 : 1, // share of gathered gold, wood and prayed faith
        gold: this.start.gold + (sb ? sb.gold : 0) + (pb && pb.gold ? pb.gold : 0),
        wood: this.start.wood + (sb ? sb.wood : 0) + (pb && pb.wood ? pb.wood : 0),
        faith: this.start.faith + (sb ? sb.faith : 0) + (pb && pb.faith ? pb.faith : 0),
        faithRate: 0,
        tier: 1,
        popUsed: 0,
        popCap: 0,
        defeated: false,
        fallen: {},
        upgrades: {}, // researched upgrade id -> true
        upList: [], // the same ids in the order they finished (snapshot)
        relics: [], // relic types resting in their Temples (sim/relics.js), folded into mods
        boons, // War Council upgrades, Chapter Relics & in-match Oracle Boons (solo/campaign, folded into mods)
        boonOffer: null, // array of up to 3 ORACLE_BOONS ids awaiting player choice, or null
        boonQueue: [], // queued tier numbers if another trigger arrives while an offer is open
        mods: computeMods([], pantheon, null, boons), // blessings, upgrades, relics & boons combined
        autoRepair: false, // idle worshippers mend nearby damaged buildings
        powers: newPowerState(), // god powers spent and boons running (sim/powers.js)
        lastAlert: -Infinity,
        stats: newStats(),
      };
    });
    this.multiTeam = new Set(this.players.map((p) => p.team)).size >= 2;
    this.cmdCounts = new Array(this.players.length).fill(0); // commands queued this tick, per player

    for (const m of mapData.mines || []) this.createMine(m.tx, m.ty, m.amount);
    const starts = mapData.starts || [];
    this.players.forEach((p, i) => {
      const s = starts[i] || starts[i % Math.max(1, starts.length)] || { x: 4 + i * 8, y: 4 };
      const tc = this.createBuilding(i, 'town_center', Math.floor(s.x), Math.floor(s.y), true, true);
      const mine = this.mineList[i] || null;
      this.placeStartWorkers(i, tc, mine);
    });
    // The guided first match (5.13) has no creep camps, a head start for the learner and a guarded enemy camp.
    if (isTutorial(setup)) tutorialStart(this);
    else if (campaignOn(setup)) {
      if (missionOf(setup).creeps !== false) spawnCreeps(this, mapData.camps || []);
      campaignStart(this);
    } else spawnCreeps(this, mapData.camps || []);
    setupRelics(this);
    this.recomputePop();
    for (let i = 0; i < this.players.length; i++) this.recomputeTier(i, true);
    this.hash.rebuild(this.unitList);
    if (mut && mut.openingBoon && this.players[0] && this.players[0].kind === 'human') {
      this.offerOracleBoon(0, 1);
    }
  }

  // ---------------------------------------------------------------- setup

  placeStartWorkers(player, tc, mine) {
    const map = this.map;
    const tx = mine ? mine.x : tc.x;
    const ty = mine ? mine.y : tc.y + 4;
    const spots = [];
    for (let y = tc.ty - 1; y <= tc.ty + tc.size; y++) {
      for (let x = tc.tx - 1; x <= tc.tx + tc.size; x++) {
        if (x >= tc.tx && x < tc.tx + tc.size && y >= tc.ty && y < tc.ty + tc.size) continue;
        if (map.isPassable(x, y)) spots.push({ x: x + 0.5, y: y + 0.5, d: hyp(x + 0.5 - tx, y + 0.5 - ty) });
      }
    }
    spots.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    for (let k = 0; k < this.start.workers; k++) {
      const s = spots[k] || spots[k % Math.max(1, spots.length)] || { x: tc.x, y: tc.ty + tc.size + 0.5 };
      this.spawnUnit(player, 'worshipper', s.x, s.y, { facing: Math.atan2(ty - s.y, tx - s.x), silent: true });
    }
  }

  createMine(tx, ty, amount) {
    const id = this.nextId++;
    const m = {
      id, kind: 'mine', type: GOLD_MINE.id, owner: NEUTRAL, def: GOLD_MINE,
      tx, ty, size: GOLD_MINE.size, x: tx + GOLD_MINE.size / 2, y: ty + GOLD_MINE.size / 2, radius: GOLD_MINE.size / 2,
      hp: GOLD_MINE.hp, maxHp: GOLD_MINE.hp, armor: 0, amount, initialAmount: amount,
      state: 'idle', order: null, target: 0, facing: 0, dead: false, constructed: true, buildProgress: 1, queue: [],
      carry: 0, level: 0, xp: 0, cooldowns: {},
      // Mining: MINE_SLOTS workers mine at once, the rest wait in FIFO order at their own spot on the edge.
      miners: new Array(MINE_SLOTS).fill(0), waiting: [], spots: mineSpots(tx, ty, GOLD_MINE.size), spotHolders: null,
    };
    m.spotHolders = new Array(m.spots.length).fill(0);
    this.entities.set(id, m);
    this.mineList.push(m);
    this.map.setOccupied(tx, ty, m.size, id);
    return m;
  }

  /** Create a building entity (construction site unless constructed). */
  createBuilding(owner, typeId, tx, ty, constructed, silent = false) {
    const def = BUILDINGS[typeId];
    const id = this.nextId++;
    const p = this.players && this.players[owner];
    const m = buildingMods(p ? p.mods : NO_MODS, typeId);
    const maxHp = def.hp + m.hp;
    const b = {
      id, kind: 'building', type: typeId, owner, def,
      tx, ty, size: def.size, x: tx + def.size / 2, y: ty + def.size / 2, radius: def.size / 2,
      hp: constructed ? maxHp : maxHp * 0.1, maxHp, armor: def.armor + m.armor,
      constructed: !!constructed, buildProgress: constructed ? 1 : 0, builders: 0,
      repairers: 0, repairBlocked: false, rangeBonus: m.range,
      queue: [], rally: null, repeat: null, tier: typeId === 'town_center' ? 1 : 0,
      prayers: def.prayerSlots > 0 ? new Array(def.prayerSlots).fill(0) : [], praySpots: null, prayingCount: 0,
      attackCd: 0, target: 0, state: 'idle', order: null, facing: Math.PI / 2, dead: false,
      baseDamage: def.attack ? def.attack.damage : 0, dmgMult: 1 + m.damage, atkSpeedMult: 1,
      carry: 0, level: 0, xp: 0, cooldowns: {}, amount: 0, claimers: null,
    };
    this.entities.set(id, b);
    this.buildingList.push(b);
    this.map.setOccupied(tx, ty, def.size, id);
    if (!silent) this.emit({ type: 'construction', id, t: typeId, o: owner });
    if (constructed && !def.wall) {
      if (def.prayerSlots > 0) computePrayerSpots(this, b);
      this.recomputePopCap(owner);
    }
    return b;
  }

  /**
   * Spawn a unit. opts: { summoned, expire, level, xp, facing, silent }.
   * Ground units are placed on the nearest passable tile.
   */
  spawnUnit(owner, typeId, x, y, opts = {}) {
    const def = getUnitType(typeId);
    if (!def) return null;
    const map = this.map;
    x = Math.max(def.radius, Math.min(map.width - def.radius, x));
    y = Math.max(def.radius, Math.min(map.height - def.radius, y));
    if (!def.air && !map.isPassable(Math.floor(x), Math.floor(y))) {
      const p = map.nearestPassable(x, y, 20, false);
      if (p) {
        x = p.tx + 0.5;
        y = p.ty + 0.5;
      }
    }
    const id = this.nextId++;
    const passives = def.passives || [];
    let evasion = 0;
    let thorns = 0;
    let lifesteal = 0;
    let regen = def.class === 'god' ? 1 : 0;
    let hasAura = false;
    for (const p of passives) {
      if (p.type === 'evasion') evasion = Math.max(evasion, p.pct || 0);
      else if (p.type === 'thorns') thorns += p.pct || 0;
      else if (p.type === 'lifesteal') lifesteal += p.pct || 0;
      else if (p.type === 'regen') regen += p.hps || 0;
      else if (p.type === 'aura') hasAura = true;
    }
    const u = {
      id, kind: 'unit', type: typeId, owner, def,
      x, y, facing: opts.facing ?? Math.PI / 2, vx: 0, vy: 0,
      radius: def.radius, terrainR: Math.min(def.radius, 0.45), mass: Math.max(0.3, (def.radius / 0.35) ** 2),
      big: def.radius >= 0.75 && !def.air, air: !!def.air,
      level: def.class === 'god' ? Math.max(1, opts.level || 1) : 1, xp: def.class === 'god' ? opts.xp || 0 : 0,
      rank: 0, // soldiers: 0..RANK_MAX from xp (data/ranks.js)
      hp: def.hp, maxHp: def.hp, baseArmor: def.armor, baseDamage: def.attack ? def.attack.damage : 0,
      baseSpeed: def.speed, baseRegen: regen, regen0: regen, passiveLifesteal: lifesteal, evasion, thorns,
      state: 'idle', order: null, orders: [], target: 0, carry: 0, carryAmount: 0,
      cooldowns: {}, statuses: [], aura: null, attackCd: 0,
      mv: null, forced: null, moving: false, ghost: false, arrivedGroup: null,
      summoned: !!opts.summoned, expire: opts.expire || 0,
      autocast: null, manualMask: defaultManualMask(def, owner),
      dmgMult: 1, armorNow: def.armor, speedNow: def.speed, atkSpeedMult: 1, lifesteal, regen, shield: 0,
      stunned: false, invuln: false, slowPct: 0,
      dead: false, constructed: true, buildProgress: 1, queue: null, size: 0, amount: 0,
      lastGather: null, camp: null, jamT: 0, jams: 0, // jamT: tick until which the unit squeezes through allies; jams: stuck checks pressed against allies (movement.js)
      boost: opts.boost || null, // Trial of the Titans: a wave monster's { hp, dmg } multipliers
      // Engagement bookkeeping (combat.js / surround.js): current target id, ticks approaching it,
      // ticks blocked, last progress check, the melee attack spot, and attackers claiming spots on us.
      engId: 0, engT: 0, blockedT: 0, engD: 0, engCk: 0, atk: null, claimers: null,
    };
    refreshAutocast(u);
    this.applyUnitStats(u, true);
    computeDerived(u);
    this.entities.set(id, u);
    this.unitList.push(u);
    if (hasAura) this.auraHolders.push(u);
    if (u.radius > this.maxRadius) this.maxRadius = u.radius;
    if (!u.summoned && owner >= 0 && this.players[owner]) this.players[owner].popUsed += def.pop;
    if (!opts.silent) this.emit({ type: 'spawn', id, t: typeId, o: owner });
    return u;
  }

  /**
   * Max hp, damage, armor and regen from the unit type, god level and the
   * owner's upgrades. full: a new unit starts at full health; otherwise the
   * hp gained or lost with the max is added to the current hp.
   */
  applyUnitStats(u, full = false) {
    const def = u.def;
    const p = u.owner >= 0 ? this.players[u.owner] : null;
    const m = unitMods(p ? p.mods : NO_MODS, def);
    const lv = def.class === 'god' ? u.level - 1 : 0;
    const rk = rankBonus(u.rank);
    const boost = u.boost;
    const hpMult = (1 + GOD_LEVEL_HP * lv) * (1 + m.hp) * (1 + rk.hp) * (boost ? boost.hp : 1);
    const newMax = hpMult === 1 ? def.hp : Math.max(1, Math.round(def.hp * hpMult));
    if (full) u.hp = newMax;
    else u.hp = Math.max(1, Math.min(newMax, u.hp + (newMax - u.maxHp)));
    u.maxHp = newMax;
    u.baseDamage = def.attack ? def.attack.damage * (1 + GOD_LEVEL_DAMAGE * lv) * (1 + m.damage) * (1 + rk.damage) * (boost ? boost.dmg : 1) : 0;
    u.baseArmor = def.armor + GOD_LEVEL_ARMOR * lv + m.armor + rk.armor;
    u.baseRegen = u.regen0 + m.regen;
    u.baseSpeed = def.speed * (1 + m.speed);
  }

  /** Max hp, armor, damage and range of a building from its type and the owner's upgrades. */
  applyBuildingStats(b) {
    const p = this.players[b.owner];
    const m = buildingMods(p ? p.mods : NO_MODS, b.type);
    const newMax = b.def.hp + m.hp;
    const delta = newMax - b.maxHp;
    const add = b.constructed ? delta : delta * (0.1 + 0.9 * b.buildProgress);
    b.hp = Math.max(1, Math.min(newMax, b.hp + add));
    b.maxHp = newMax;
    b.armor = b.def.armor + m.armor;
    b.dmgMult = 1 + m.damage;
    b.rangeBonus = m.range;
  }

  /** A building upgrade finished: remember it and apply it to everything the player owns. */
  completeResearch(i, upId) {
    const p = this.players[i];
    if (!p || p.upgrades[upId]) return;
    p.upgrades[upId] = true;
    p.upList.push(upId);
    this.refreshMods(i);
    this.emit({ type: 'researched', player: i, up: upId });
  }

  /** Recombine player i's blessings, upgrades, relics and boons and apply them to everything the player owns. */
  refreshMods(i) {
    const p = this.players[i];
    if (!p) return;
    p.mods = computeMods(p.upList, p.pantheon, p.relics, p.boons);
    for (const u of this.unitList) if (!u.dead && u.owner === i) this.applyUnitStats(u);
    for (const b of this.buildingList) if (!b.dead && b.owner === i) this.applyBuildingStats(b);
    this.recomputePopCap(i);
  }

  gainXp(u, amount) {
    if (u.dead || u.def.class !== 'god' || !(amount > 0)) return;
    u.xp += amount;
    while (u.level < GOD_MAX_LEVEL && u.xp >= GOD_XP_LEVELS[u.level]) {
      u.level++;
      this.applyUnitStats(u);
      this.emit({ type: 'levelUp', id: u.id, level: u.level });
    }
  }

  /** Experience for a mortal soldier (data/ranks.js canRank); crossing a threshold raises its rank and stats. */
  gainRankXp(u, amount) {
    if (u.dead || !(amount > 0) || !canRank(u.def)) return;
    u.xp += amount;
    const rank = rankForXp(u.xp);
    if (rank <= u.rank) return;
    u.rank = rank;
    this.applyUnitStats(u);
    this.emit({ type: 'rankUp', id: u.id, rank });
  }

  // -------------------------------------------------------------- read API

  getEntity(id) {
    return this.entities.get(id) || null;
  }

  unitsOf(i) {
    return this.unitList.filter((u) => !u.dead && u.owner === i);
  }

  buildingsOf(i) {
    return this.buildingList.filter((b) => !b.dead && b.owner === i);
  }

  teamOf(owner) {
    if (owner < 0) return -1;
    const p = this.players[owner];
    return p ? p.team : -1;
  }

  /** Owner indices hostile to each other (neutral creeps are hostile to every player). */
  areEnemies(a, b) {
    if (a === b) return false;
    if (a < 0 || b < 0) return true;
    const pa = this.players[a];
    const pb = this.players[b];
    if (!pa || !pb) return false;
    return pa.team !== pb.team;
  }

  /**
   * May owner a hurt owner b? Enemies may (neutral creatures always), except that
   * players are safe from each other while the Decade of Peace lasts.
   */
  canHarm(a, b) {
    return this.areEnemies(a, b) && !(this.peace && a >= 0 && b >= 0);
  }

  /** Is the peace what keeps enemy players a and b from hurting each other right now? */
  peaceBlocks(a, b) {
    return this.peace && a >= 0 && b >= 0 && this.areEnemies(a, b);
  }

  /** Seconds of the Decade of Peace left (0 once it is over, and in a normal game). */
  peaceLeft() {
    return this.peace ? Math.max(0, this.peaceEnd - this.time) : 0;
  }

  /**
   * Does the footprint lie in ground that an enemy Town Center of player i keeps clear right now?
   * While the Decade of Peace lasts nobody may build within PEACE_BUILD_GAP tiles of an enemy Town
   * Center (finished or a site; teammates' do not count). Always false once the peace is over.
   */
  peaceBuildBlocks(i, tx, ty, size) {
    if (!this.peace) return false;
    const centers = [];
    for (const b of this.buildingList) {
      if (!b.dead && b.type === PEACE_ANCHOR && b.owner >= 0 && this.areEnemies(i, b.owner)) centers.push(b);
    }
    return peaceBlocksFootprint(centers, tx, ty, size);
  }

  /** Is a footprint too close to a sacred site's center (5.11)? */
  siteBlocks(tx, ty, size) {
    return siteBlocksFootprint(this.sites, tx, ty, size);
  }

  /**
   * Entities touching a circle: units by edge distance, buildings and mines by footprint distance.
   * @param {function} [filter] (entity) => boolean
   * @param {{ unitsOnly?: boolean, noMines?: boolean }} [opts]
   */
  queryRadius(x, y, r, filter, opts) {
    const out = [];
    const hash = this.hash;
    const cs = hash.cell;
    const qr = r + this.maxRadius;
    if (qr >= 0) {
      let cx0 = Math.floor((x - qr) / cs);
      let cy0 = Math.floor((y - qr) / cs);
      let cx1 = Math.floor((x + qr) / cs);
      let cy1 = Math.floor((y + qr) / cs);
      if (cx0 < 0) cx0 = 0;
      if (cy0 < 0) cy0 = 0;
      if (cx1 >= hash.cols) cx1 = hash.cols - 1;
      if (cy1 >= hash.rows) cy1 = hash.rows - 1;
      const start = hash.start;
      const items = hash.items;
      const cols = hash.cols;
      for (let cy = cy0; cy <= cy1; cy++) {
        const row = cy * cols;
        for (let cx = cx0; cx <= cx1; cx++) {
          const c = row + cx;
          for (let i = start[c], e = start[c + 1]; i < e; i++) {
            const u = items[i];
            if (u.dead) continue;
            const lim = r + u.radius;
            if (lim < 0) continue;
            const dx = u.x - x;
            const dy = u.y - y;
            if (dx * dx + dy * dy > lim * lim) continue;
            if (!filter || filter(u)) out.push(u);
          }
        }
      }
    }
    if (opts && opts.unitsOnly) return out;
    if (r < 0) return out;
    const r2 = r * r;
    const near = queryBuildingsTmp;
    near.length = 0;
    buildingsNear(this, x, y, r, near);
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (b.dead) continue;
      if (distPointRectSq(x, y, b.tx, b.ty, b.tx + b.size, b.ty + b.size) > r2) continue;
      if (!filter || filter(b)) out.push(b);
    }
    near.length = 0;
    if (opts && opts.noMines) return out;
    const mines = this.mineList;
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (m.dead) continue;
      if (distPointRectSq(x, y, m.tx, m.ty, m.tx + m.size, m.ty + m.size) > r2) continue;
      if (!filter || filter(m)) out.push(m);
    }
    return out;
  }

  canPlaceBuilding(i, typeId, tx, ty) {
    return canPlace(this, i, typeId, tx, ty);
  }

  /** Why player i cannot place typeId at (tx, ty): null when it can, else the error text (DESIGN 6.2). */
  placementError(i, typeId, tx, ty) {
    return placementError(this, i, typeId, tx, ty);
  }

  findPlacement(i, typeId, nearX, nearY, maxR = 20) {
    return findPlacement(this, i, typeId, nearX, nearY, maxR);
  }

  affordError(i, cost) {
    const p = this.players[i];
    if (!p || !cost) return null;
    const eps = 1e-6;
    if (p.gold + eps < (cost.gold || 0)) return ERRORS_GOLD;
    if (p.wood + eps < (cost.wood || 0)) return ERRORS_WOOD;
    if (p.faith + eps < (cost.faith || 0)) return ERRORS_FAITH;
    return null;
  }

  canAfford(i, cost) {
    return this.affordError(i, cost) === null;
  }

  pay(i, cost) {
    const p = this.players[i];
    p.gold -= cost.gold || 0;
    p.wood -= cost.wood || 0;
    p.faith -= cost.faith || 0;
    if (p.gold < 0 && p.gold > -1e-6) p.gold = 0;
    if (p.wood < 0 && p.wood > -1e-6) p.wood = 0;
    if (p.faith < 0 && p.faith > -1e-6) p.faith = 0;
  }

  hasBuilding(i, typeId, completedOnly = true) {
    for (const b of this.buildingList) {
      if (!b.dead && b.owner === i && b.type === typeId && (!completedOnly || b.constructed)) return true;
    }
    return false;
  }

  isGameOver() {
    return !!this.gameOver;
  }

  // ------------------------------------------------------------- commands

  /**
   * Queue a command for the next tick. Untrusted input: anything that is not a
   * well-formed command is dropped (never throws); see normalizeCommand.
   */
  issueCommand(playerIndex, cmd) {
    if (!Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex >= this.players.length) return;
    if (this.cmdCounts[playerIndex] >= MAX_COMMANDS_PER_TICK) return;
    const clean = normalizeCommand(cmd, this.map);
    if (!clean) return;
    this.cmdCounts[playerIndex]++;
    this.cmdQueue.push([playerIndex, clean]);
    if (this.onCommand) this.onCommand(this.tickCount, playerIndex, clean);
  }

  setOrder(u, o, queue = false) {
    setOrder(this, u, o, queue);
  }

  emit(evt) {
    this.events.push(evt);
  }

  error(player, message) {
    if (player >= 0) this.emit({ type: 'error', player, message });
  }

  // ------------------------------------------------------------ lifecycle

  onDamaged(t, src, amount) {
    if (t.owner >= 0 && src && this.areEnemies(src.owner, t.owner)) {
      const p = this.players[t.owner];
      if (p && this.time - p.lastAlert >= UNDER_ATTACK_COOLDOWN) {
        p.lastAlert = this.time;
        this.emit({ type: 'underAttack', player: t.owner, x: round2(t.x), y: round2(t.y), id: t.id });
      }
    }
    if (t.kind === 'unit' && src && amount > 0) onUnitAttacked(this, t, src);
  }

  /**
   * Kill a unit or destroy a building; src is the killer (may be null).
   * expired: a summoned minion ran out of time, which is not a loss.
   */
  killEntity(e, src, expired = false) {
    if (e.dead) return;
    e.dead = true;
    e.hp = 0;
    const killer = src ? src.owner : undefined;
    if (e.kind === 'unit') {
      this.emit({ type: 'death', id: e.id, t: e.type, o: e.owner, x: round2(e.x), y: round2(e.y), k: 'u' });
      discardOrder(this, e, e.order);
      for (const q of e.orders) discardOrder(this, e, q);
      e.order = null;
      e.orders.length = 0;
      e.mv = null;
      e.forced = null;
      onCarrierKilled(this, e);
      const p = this.players[e.owner];
      if (p) {
        if (!expired) {
          p.stats.losses++;
          if (!e.summoned) p.stats.lostValue += costValue(e.def);
        }
        if (!e.summoned) p.popUsed = Math.max(0, p.popUsed - e.def.pop);
        if (e.def.class === 'god' && !e.summoned) p.fallen[e.type] = { level: e.level, xp: e.xp };
      }
      if (killer !== undefined && killer >= 0 && this.areEnemies(killer, e.owner)) {
        const kp = this.players[killer];
        if (kp) {
          kp.stats.kills++;
          if (!e.summoned) kp.stats.killValue += costValue(e.def);
        }
        this.grantXp(e, killer);
        if (src.kind === 'unit') this.gainRankXp(src, killXp(e));
        if (e.owner === NEUTRAL && kp) {
          const amount = 10 + 10 * (e.def.tier || 1);
          kp.gold += amount;
          this.emit({ type: 'bounty', player: killer, amount, x: round2(e.x), y: round2(e.y) });
        }
      }
      if (e.camp) onCampMemberKilled(this, e, killer);
    } else if (e.kind === 'building') {
      this.emit({ type: 'death', id: e.id, t: e.type, o: e.owner, x: round2(e.x), y: round2(e.y), k: 'b' });
      this.releaseBuilding(e, true);
      if (e.constructed && !e.def.wall) {
        // A loss whoever (or whatever) brought it down, as for units: creatures, a surrender.
        const p = this.players[e.owner];
        if (p) p.stats.lostValue += costValue(e.def);
        const kp = killer !== undefined && killer >= 0 && this.areEnemies(killer, e.owner) ? this.players[killer] : null;
        if (kp) {
          kp.stats.razed++;
          kp.stats.killValue += costValue(e.def);
        }
      }
      if (killer !== undefined && killer >= 0 && src.kind === 'unit' && this.areEnemies(killer, e.owner)) this.gainRankXp(src, killXp(e));
    }
    if (killer !== undefined && killer >= 0 && !expired && this.areEnemies(killer, e.owner)) awardSpoils(this, e, killer);
  }

  grantXp(dead, killerOwner) {
    const team = this.teamOf(killerOwner);
    const gods = [];
    for (const u of this.unitList) {
      if (u.dead || u.def.class !== 'god' || u.owner < 0) continue;
      if (this.teamOf(u.owner) !== team) continue;
      if (hyp(u.x - dead.x, u.y - dead.y) > XP_RANGE) continue;
      gods.push(u);
    }
    if (!gods.length) return;
    const total = xpValue(dead.def, dead.level || 1);
    const share = Math.max(1, Math.round(total / gods.length));
    for (const g of gods) this.gainXp(g, share);
  }

  releaseBuilding(b, refundQueue = false) {
    this.map.setOccupied(b.tx, b.ty, b.size, 0);
    const p = this.players[b.owner];
    if (p) {
      b.queue.forEach((q, idx) => {
        if (q.group) {
          cancelMerge(this, q.group); // a House of four being combined fell: the others stand, the price comes back
          return;
        }
        if (refundQueue && q.cost) {
          const mult = idx === 0 ? CANCEL_BUILD_REFUND : 1;
          p.gold += Math.round((q.cost.gold || 0) * mult);
          p.wood += Math.round((q.cost.wood || 0) * mult);
          p.faith += Math.round((q.cost.faith || 0) * mult);
        }
        if (q.revive) p.fallen[q.u] = { level: q.revive.level, xp: q.revive.xp };
        p.popUsed = Math.max(0, p.popUsed - q.pop);
      });
    }
    b.queue = [];
    if (b.prayers) b.prayers.fill(0);
    if (b.constructed && !b.def.wall) {
      this.recomputePopCap(b.owner);
      this.recomputeTier(b.owner);
    }
  }

  /** Remove a building without a death (cancelled construction). */
  removeBuilding(b) {
    if (b.dead) return;
    b.dead = true;
    this.releaseBuilding(b, false);
  }

  completeBuilding(b) {
    b.constructed = true;
    b.buildProgress = 1;
    b.hp = Math.min(b.maxHp, b.hp);
    if (b.def.wall) return; // wall segments come by the dozen: no stats, no message, no population
    const p = this.players[b.owner];
    if (p) p.stats.buildings++;
    if (b.def.prayerSlots > 0) computePrayerSpots(this, b);
    this.emit({ type: 'buildingComplete', id: b.id, t: b.type, o: b.owner });
    this.recomputePopCap(b.owner);
    if (b.type === 'town_center') this.recomputeTier(b.owner);
  }

  /**
   * A building becomes another type in place (a wooden wall upgraded to stone): same entity,
   * same tile, new definition. Health keeps its missing part; armor follows the new type.
   */
  changeBuildingType(b, typeId) {
    const def = BUILDINGS[typeId];
    if (!def || b.dead || def.size !== b.size) return;
    b.type = typeId;
    b.def = def;
    this.applyBuildingStats(b);
  }

  depleteMine(m) {
    if (m.dead) return;
    m.dead = true;
    m.amount = 0;
    this.map.setOccupied(m.tx, m.ty, m.size, 0);
    this.emit({ type: 'resourceDepleted', id: m.id });
    // Rally flags planted on the mine move on to the nearest one, as gatherers do.
    const next = nearestMine(this, m.x, m.y, 16);
    if (!next) return;
    for (const b of this.buildingList) {
      if (!b.dead && b.rally && b.rally.target === m.id) b.rally = { x: next.x, y: next.y, target: next.id, tree: null };
    }
  }

  onTreeFelled(tx, ty) {
    this.emit({ type: 'treeFelled', tx, ty });
    this.felled.push([tx, ty]);
    this.felledAll.push([tx, ty]);
  }

  recomputePopCap(i) {
    const p = this.players[i];
    if (!p) return;
    let cap = 0;
    for (const b of this.buildingList) {
      if (!b.dead && b.owner === i && b.constructed && b.def.popProvided) cap += b.def.popProvided + buildingMods(p.mods, b.type).pop;
    }
    p.popCap = Math.min(POP_MAX, cap);
  }

  recomputeTier(i, silent = false) {
    const p = this.players[i];
    if (!p) return;
    let tier = 1;
    for (const b of this.buildingList) {
      if (!b.dead && b.owner === i && b.type === 'town_center' && b.constructed && b.tier > tier) tier = b.tier;
    }
    const prev = p.tier;
    p.tier = tier;
    if (tier > prev && !silent) {
      this.emit({ type: 'tierUp', player: i, tier });
      if (this.soloHuman && p.kind === 'human') this.offerOracleBoon(i, tier >= 3 ? 2 : 1);
    }
  }

  /** Offer up to 3 deterministic in-match Oracle Boons to player i (or queue if one is already open). */
  offerOracleBoon(i, tier = 1) {
    const p = this.players[i];
    if (!p || p.defeated || this.gameOver) return false;
    if (Array.isArray(p.boonOffer) && p.boonOffer.length) {
      if (!Array.isArray(p.boonQueue)) p.boonQueue = [];
      if (p.boonQueue.length < 4) p.boonQueue.push(tier >= 2 ? 2 : 1);
      return true;
    }
    const owned = new Set(p.boons || []);
    const prefer = ORACLE_BOONS.filter((b) => !owned.has(b.id) && (tier >= 2 ? true : b.tier <= 1));
    const pool = prefer.length >= 3 ? prefer : ORACLE_BOONS.filter((b) => !owned.has(b.id));
    if (!pool.length) return false;
    // Prefer higher-tier boons first when tier >= 2 while keeping variety across tags.
    const sorted = pool.slice();
    if (tier >= 2) {
      const high = this.boonRng.shuffle(sorted.filter((b) => b.tier >= 2));
      const low = this.boonRng.shuffle(sorted.filter((b) => b.tier < 2));
      p.boonOffer = [...high, ...low].slice(0, 3).map((b) => b.id);
    } else {
      p.boonOffer = this.boonRng.shuffle(sorted).slice(0, 3).map((b) => b.id);
    }
    this.emit({ type: 'boonOffer', player: i, choices: p.boonOffer.slice() });
    return true;
  }

  /** Apply a player's chosen Oracle Boon from their active boonOffer. */
  applyOracleBoon(i, boonId) {
    const p = this.players[i];
    if (!p || p.defeated || this.gameOver) return false;
    if (!Array.isArray(p.boonOffer) || !p.boonOffer.includes(boonId)) return false;
    const def = ORACLE_BOON_BY_ID[boonId];
    if (!def) return false;
    if (!Array.isArray(p.boons)) p.boons = [];
    if (!p.boons.includes(boonId)) p.boons.push(boonId);
    if (def.instant) {
      if (def.instant.gold > 0) p.gold += def.instant.gold;
      if (def.instant.wood > 0) p.wood += def.instant.wood;
      if (def.instant.faith > 0) p.faith += def.instant.faith;
    }
    p.boonOffer = null;
    this.refreshMods(i);
    this.emit({ type: 'boonChosen', player: i, boon: boonId });
    if (Array.isArray(p.boonQueue) && p.boonQueue.length) {
      const nextTier = p.boonQueue.shift();
      this.offerOracleBoon(i, nextTier);
    }
    return true;
  }

  recomputePop() {
    for (const p of this.players) p.popUsed = 0;
    for (const u of this.unitList) {
      if (u.dead || u.summoned || u.owner < 0) continue;
      const p = this.players[u.owner];
      if (p) p.popUsed += u.def.pop;
    }
    for (const b of this.buildingList) {
      if (b.dead || b.owner < 0) continue;
      const p = this.players[b.owner];
      if (p) for (const q of b.queue) p.popUsed += q.pop;
    }
  }

  /**
   * Defeat a player: their units die (and on surrender their buildings fall too).
   * deferVictory leaves the victory check to the caller (several players can fall on one tick).
   */
  defeatPlayer(i, surrender = false, deferVictory = false) {
    const p = this.players[i];
    if (!p || p.defeated) return;
    p.defeated = true;
    if (surrender) p.surrendered = true; // the career does not count a win handed over this way early (DESIGN 9.1)
    for (const u of this.unitList) if (!u.dead && u.owner === i) this.killEntity(u, null);
    // A surrendering player's buildings fall with them. Otherwise only wall segments can be left (they
    // do not keep a player in the game): they come down too, or no teammate could ever open them.
    for (const b of this.buildingList) if (!b.dead && b.owner === i && (surrender || b.def.wall)) this.killEntity(b, null);
    this.emit({ type: 'playerDefeated', player: i });
    if (!deferVictory) this.checkVictory();
  }

  /** Sacred Victory (5.11): `team` held every sacred site for SACRED_HOLD seconds. */
  winSacred(team) {
    if (this.gameOver) return;
    this.sacred = null;
    this.winningTeam = team;
    this.gameOver = { winningTeam: team, how: 'sacred' };
    this.emit({ type: 'gameOver', winningTeam: team, how: 'sacred' });
  }

  checkVictory() {
    if (this.gameOver) return;
    if (this.campaign) return campaignVictory(this); // a mission ends by its objectives, or when either side is beaten
    if (this.survival) {
      // Trial of the Titans: nobody wins; the trial ends when the last player falls, and the score is the wave reached.
      if (this.players.some((p) => !p.defeated)) return;
      this.winningTeam = null;
      this.gameOver = { winningTeam: null, wave: this.survival.wave };
      this.emit({ type: 'gameOver', winningTeam: null });
      return;
    }
    if (!this.multiTeam) return;
    const teams = new Set();
    for (const p of this.players) if (!p.defeated) teams.add(p.team);
    if (teams.size > 1) return;
    const winningTeam = teams.size === 1 ? [...teams][0] : null;
    this.winningTeam = winningTeam;
    this.gameOver = { winningTeam };
    this.emit({ type: 'gameOver', winningTeam });
  }

  // ----------------------------------------------------------------- tick

  /** Advance the simulation by one tick (DT seconds). */
  tick() {
    if (this.peace && this.time >= this.peaceEnd - 1e-9) {
      this.peace = false;
      this.emit({ type: 'peaceEnd' });
    }
    const cmds = this.cmdQueue;
    this.cmdQueue = [];
    this.cmdCounts.fill(0);
    for (const [p, cmd] of cmds) {
      try {
        applyCommand(this, p, cmd);
      } catch (err) {
        // A command must never take the game down; count it so tests notice.
        this.perf.commandErrors++;
        this.perf.lastCommandError = String((err && err.message) || err);
      }
    }

    if (this.survival) updateSurvival(this);
    if (this.campaign) updateCampaign(this);
    if (this.tickCount % 10 === 0) updateAuras(this);
    const units = this.unitList;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.dead) continue;
      const abs = u.def.abilities;
      if (abs && abs.length) {
        const cd = u.cooldowns;
        for (const k in cd) {
          const v = cd[k] - DT;
          if (v <= 1e-9) delete cd[k];
          else cd[k] = v;
        }
      }
      if (u.attackCd > 0) u.attackCd -= DT;
      if (u.statuses.length) tickStatuses(this, u, dealDamage);
      if (u.dead) continue;
      computeDerived(u);
      if (u.regen !== 0 && u.hp < u.maxHp) u.hp = Math.max(1, Math.min(u.maxHp, u.hp + u.regen * DT));
    }

    const n = units.length;
    for (let i = 0; i < n; i++) {
      const u = units[i];
      if (!u.dead) updateUnit(this, u);
    }

    this.paths.process();
    updateMovement(this, applyDashHits);

    const bl = this.buildingList;
    for (let i = 0; i < bl.length; i++) {
      const b = bl[i];
      if (b.dead) continue;
      if (!b.constructed) updateConstruction(this, b);
      else {
        updateBuildingRepair(this, b);
        updateProduction(this, b);
        if (b.def.attack) updateTower(this, b);
      }
    }

    updateProjectiles(this);
    updateDelayed(this);
    updateFields(this);
    updatePowers(this);

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.dead || !u.summoned || !(u.expire > 0)) continue;
      u.expire -= DT;
      if (u.expire <= 1e-9) this.killEntity(u, null, true);
    }

    updateRelics(this);
    updateSites(this);
    this.accrueFaith();
    this.cleanup();
    this.checkDefeats();
    this.tickCount++;
    this.time = this.tickCount * DT;
  }

  accrueFaith() {
    for (const p of this.players) p.faithRate = 0;
    for (const b of this.buildingList) {
      if (b.dead || !b.constructed || !(b.def.prayerSlots > 0)) continue;
      let n = 0;
      for (const id of b.prayers) {
        if (!id) continue;
        const u = this.entities.get(id);
        if (u && !u.dead && u.order && u.order.type === 'pray' && u.order.building === b.id && u.order.kneel) n++;
      }
      b.prayingCount = n;
      const p = this.players[b.owner];
      if (p && n > 0) {
        const rate = n * b.def.faithRate * (1 + buildingMods(p.mods, b.type).faith) * (1 + boonPct(p, 'faith')) * (p.handicap ?? 1); // a save from before handicaps has none
        p.faithRate += rate;
        p.faith += rate * DT;
        p.stats.faith += rate * DT;
      }
    }
    accrueBlessedFaith(this);
    accrueSiteFaith(this);
  }

  cleanup() {
    let removed = false;
    let bigGone = false;
    for (const e of this.unitList) {
      if (!e.dead) continue;
      this.entities.delete(e.id);
      removed = true;
      if (e.radius >= this.maxRadius) bigGone = true;
    }
    if (removed) {
      this.unitList = this.unitList.filter((u) => !u.dead);
      this.auraHolders = this.auraHolders.filter((u) => !u.dead);
      if (bigGone) this.recomputeMaxRadius();
    }
    const bl = this.buildingList;
    let deadB = false;
    for (let i = 0; i < bl.length; i++) {
      const b = bl[i];
      if (!b.dead) continue;
      this.entities.delete(b.id);
      deadB = true;
    }
    if (deadB) {
      this.buildingList = bl.filter((b) => !b.dead);
      this._dropOffs = null;
    }
    const ml = this.mineList;
    let deadM = false;
    for (let i = 0; i < ml.length; i++) {
      const m = ml[i];
      if (!m.dead) continue;
      this.entities.delete(m.id);
      deadM = true;
    }
    if (deadM) this.mineList = ml.filter((m) => !m.dead);
    if (removed || deadB || deadM) {
      this._tmpQuery.length = 0;
      this._tmpTarget.length = 0;
      this._tmpSteer.length = 0;
      this._tmpSurround.length = 0;
      queryBuildingsTmp.length = 0;
    }
    if (this.tickCount % 20 === 0) this.recomputePop();
  }

  checkDefeats() {
    if (this.gameOver) return;
    let counts = this._defeatCounts;
    if (!counts || counts.length !== this.players.length) counts = this._defeatCounts = new Int32Array(this.players.length);
    else counts.fill(0);
    // (Wall segments do not keep a player in the game.)
    const bl = this.buildingList;
    for (let i = 0; i < bl.length; i++) {
      const b = bl[i];
      if (!b.dead && b.owner >= 0 && !b.def.wall) counts[b.owner]++;
    }
    // Everyone left without a building falls on this tick, then the winner is
    // decided once: a mutual wipe-out is a draw, not a win for the higher index.
    let fell = false;
    for (let i = 0; i < this.players.length; i++) {
      if (!this.players[i].defeated && counts[i] === 0) {
        this.defeatPlayer(i, false, true);
        fell = true;
      }
    }
    if (fell) {
      this.checkVictory();
      this.cleanup();
    }
  }

  /** maxRadius from the units still in unitList (after the largest one died). */
  recomputeMaxRadius() {
    let r = 0.5;
    for (const u of this.unitList) if (!u.dead && u.radius > r) r = u.radius;
    this.maxRadius = r;
  }

  /** ViewSnapshot (DESIGN 6.3); includes and clears pending events and felled trees. */
  getSnapshot() {
    const snap = buildSnapshot(this);
    this.events = [];
    this.felled = [];
    return snap;
  }
}

/**
 * Generate the map for a setup and build the world.
 * @param {object} setup GameSetup
 * @returns {World}
 */
export function createWorld(setup) {
  const mapData = generateMap(mapOptions(setup));
  return new World(setup, mapData);
}
