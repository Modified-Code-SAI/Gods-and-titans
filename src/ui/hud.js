// In-game HUD (DESIGN 9): a Warcraft III–style HTML overlay in #hud-root.
//   top bar      gold, wood, faith (+rate), population, tier, clock, peace countdown, sacred sites, ping, menu, market
//   market       team trade panel under the top bar (only with a living teammate)
//   top-left     god portraits (F1–F3), and beside them the player list (hud-roster.js)
//   bottom-left  idle worshipper button and the worshipper task counts
//   bottom       god power buttons + minimap + team marker buttons | selection panel | 4×3 command card (+ tooltip)
//   groups       the control groups' chips over the selection panel (hud-groups.js)
//   team marks   pins over the battlefield (and arrows at its edge) for the pings and markers of my team
//   messages     errors (centre), alerts / info / chat (left), banners (top)
//   tips         the getting-started checklist and now-and-then gameplay tips (top-right); in the guided
//                first match its objective panel instead, a pin at the objective and lit card buttons
//   overlays     waiting, in-game menu (F10), game over, host left
// Only the panels take pointer events; everything else falls through to the canvas.
import { SkyDial } from './hud-sky.js';
import { ArrivalCard, ageSpec, powerSpec } from './hud-arrival.js';
import { MomentumBanner } from './hud-momentum.js';
import { BoonBar } from './hud-boon.js';
import { DialogueBanner } from './hud-dialogue.js';
import {
  getBoon, ORACLE_BOON_BY_ID, CHAPTER_RELIC_BY_ID, PANTHEON_MASTERY_PERK_BY_ID,
  WAR_COUNCIL_BY_ID, ASCENSION_MUTATOR_BY_ID, TRIAL_MILESTONES,
} from '../data/progression.js';
import { getProgression } from '../game/progression.js';
import { hourAt } from '../render/day-clock.js';
import { setIconVar } from './icons.js';
import { playEnding } from './hud-ending.js';
import { UNITS, PANTHEONS } from '../data/index.js';
import { PANTHEON_EMBLEMS, isTouchOnly } from './menu-model.js';
import { getCommandCard, withCardKeys } from './command-card.js';
import { cardKeysOf } from './key-bindings.js';
import { sanitizeName, sanitizeChat } from '../net/protocol.js';
import { el, setText, setStyle, setClass, setHidden, fmt, pct, hpColor, safeColor } from './hud-dom.js';
import { formatClock, tierName, nameOf, leadText, stallText, pauseText, workerTasks, WORKER_TASKS, PEACE_WARNINGS, peaceStartText, peaceWarning, messageIcon, messageDwell, tauntDwell, relicChip, chatTarget, chatCommand, CHAT_HELP, hasAllies, pushHistory, evictIndex } from './hud-data.js';
import { peaceClock } from '../sim/peace.js';
import { SITE_ICON, siteChip, siteChipTitle, sacredStartText, orderedSites, knownRelicTargets } from './hud-sites.js';
import { CardView } from './hud-card.js';
import { InfoView } from './hud-info.js';
import { Overlays } from './hud-overlays.js';
import { Minimap } from './minimap.js';
import { IncomeMeter, rateLabel, rateTitle } from './hud-income.js';
import { TipsView } from './hud-tips.js';
import { TutorialView, GuidePointer, lightCard } from './hud-tutorial.js';
import { CampaignView, missionPointer } from './hud-campaign.js';
import { HintsView, HintScheduler } from './hud-hints.js';
import { hintParts } from './hint-data.js';
import { MarketView, marketPartners } from './hud-market.js';
import { MarksLayer, MarkPalette, teammateCount, aiAllyCount } from './hud-marks.js';
import { PowerBar } from './hud-powers.js';
import { RosterView } from './hud-roster.js';
import { GroupBar } from './hud-groups.js';
import { RitesView } from './hud-rites.js';
import { TeamMarks } from '../game/team-marks.js';
import { getSettings, saveSettings, onSettingsChange } from '../settings.js';
import { sfx } from '../audio/sfx.js';
import { ChatHistory } from './chat-history.js';
import { QUICK_LINES, QUICK_LABELS, expandQuick } from '../data/quick-chat.js';
import { POP_MAX, PEACE_NAME, SURVIVAL_NAME, SURVIVAL_BOSS_EVERY, GOD_XP_LEVELS, GOD_MAX_LEVEL } from '../config.js';
import { displayColor, relationColor, onTeamPaletteChange } from '../team-colors.js';

const CARD_REFRESH_MS = 120;
const IDLE_REFRESH_MS = 250;
const GODS_REFRESH_MS = 100;
const CHAT_MS = 14000;
const MESSAGE_FADE_MS = 600; // a card's fade-out (the CSS transition) before it leaves the page
const ERROR_MS = 2600;
const BANNER_MS = 4200;
const MAX_MESSAGES = 6;
const MAX_MESSAGE_CHARS = 240;

/** Group active match boon IDs and optional Ascension Mutator into ordered sections for the HUD Ledger. */
export function groupActiveBlessings(ids = [], mutatorId = null) {
  const groups = [];
  const mut = typeof mutatorId === 'string' && mutatorId !== 'none' ? ASCENSION_MUTATOR_BY_ID[mutatorId] || null : null;
  if (mut) {
    groups.push({
      id: 'mutator',
      label: 'Ascension Mutator',
      items: [{ id: mut.id, icon: mut.icon || '🔥', name: mut.name, description: mut.desc }],
    });
  }
  const buckets = [
    ['oracle', 'Oracle\'s Blessings', ORACLE_BOON_BY_ID, []],
    ['relic', 'Legendary Chapter Relics', CHAPTER_RELIC_BY_ID, []],
    ['mastery', 'Pantheon Mastery Perks', PANTHEON_MASTERY_PERK_BY_ID, []],
    ['council', 'War Council Forge', WAR_COUNCIL_BY_ID, []],
  ];
  for (const id of ids || []) {
    const hit = buckets.find((b) => Object.hasOwn(b[2], id));
    if (hit) hit[3].push(hit[2][id]);
  }
  for (const [id, label, , items] of buckets) {
    if (items.length) groups.push({ id, label, items });
  }
  return groups;
}

/** Which top-bar count an error is about ('gold', 'wood', 'faith', 'pop'), so that chip can flash; else null. */
export function shortOf(text) {
  const t = String(text || '');
  const m = /^Not enough (gold|wood|faith)\b/i.exec(t);
  if (m) return m[1].toLowerCase();
  if (/^(Not enough population|Population limit reached)/i.test(t)) return 'pop';
  return null;
}
const SURVIVAL_ICON = '🐉'; // the Trial of the Titans' wave chip and messages
const WAVE_WARNING = 10; // seconds before a wave when the HUD says it is coming
const PEACE_ICON = '🕊️'; // the Decade of Peace's card emblem, as on its clock chip
const MARKS_HINT = 'Team ping: Alt+click or middle-click the map or minimap. The buttons beside the minimap mark where to attack, defend, gather or get help.';

export class Hud {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root #hud-root
   * @param {object} o.game the Game (viewState, selection, input, renderer, session, …)
   */
  constructor({ root, game }) {
    this.root = root;
    this.game = game;
    this.vs = game.viewState;
    this.cardSig = '';
    this.lastCard = -Infinity;
    this.lastIdle = -Infinity;
    this.lastGods = -Infinity;
    this.idleIds = [];
    this.godSig = '';
    this.godEls = [];
    this.chatOpen = false;
    this.chatHistory = []; // the last chat and system lines, shown above the chat box while it is open (pushHistory)
    this.card =new Array(12).fill(null);
    this.offs = [];
    this.prevRes = null;
    this.lastDanger = -Infinity;
    this.dangerTimer = 0;
    this.build();
  }

  // ---------------------------------------------------------------- DOM

  build() {
    const root = this.root;
    root.textContent = '';
    root.classList.add('hud');
    const game = this.game;
    // A replay (DESIGN 9.5) is watched: no command card, marker or power buttons, tips or hints.
    root.classList.toggle('is-replay', !!game.replay);

    // Team pings and markers: pins over the battlefield, under every panel (so added first).
    this.teamMarks = game.marks || new TeamMarks();
    this.marksLayer = new MarksLayer({
      root,
      marks: this.teamMarks,
      viewState: this.vs,
      getRenderer: () => game.renderer || null,
      getInsets: () => ({ top: this.top.offsetHeight || 0, bottom: this.bottom.offsetHeight || 0 }),
    });
    // The guided first match (hud-tutorial.js): a pin over the current objective, under the panels too.
    // A campaign mission (hud-campaign.js) points at its current objective the same way.
    const pointerOpts = {
      root,
      viewState: this.vs,
      getRenderer: () => game.renderer || null,
      getInsets: () => ({ top: this.top.offsetHeight || 0, bottom: this.bottom.offsetHeight || 0 }),
    };
    this.guidePointer = game.tutorial ? new GuidePointer({ ...pointerOpts, director: game.tutorial })
      : game.mission ? missionPointer(pointerOpts) : null;

    // Top bar.
    this.menuBtn = el('button', 'hud-menu-btn', el('span', 'hud-menu-ico', '☰'), el('span', null, 'Menu'), el('kbd', null, 'F10'));
    this.menuBtn.type = 'button';
    this.menuBtn.tabIndex = -1;
    this.menuBtn.addEventListener('click', () => this.overlays.toggleMenu());
    this.fsBtn = el('button', 'hud-menu-btn hud-fs-btn', el('span', 'hud-menu-ico', '⤢'));
    this.fsBtn.type = 'button';
    this.fsBtn.tabIndex = -1;
    this.fsBtn.setAttribute('aria-label', 'Toggle fullscreen');
    const canFs = typeof document !== 'undefined' && !!document.fullscreenEnabled && !!document.documentElement && typeof document.documentElement.requestFullscreen === 'function';
    this.fsBtn.hidden = !canFs;
    const syncFs = () => {
      const on = typeof document !== 'undefined' && !!document.fullscreenElement;
      this.fsBtn.classList.toggle('is-on', on);
      this.fsBtn.title = on ? 'Exit fullscreen (F11)' : 'Enter fullscreen (F11)';
    };
    syncFs();
    this.fsBtn.addEventListener('click', () => {
      if (!canFs) return;
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => {});
    });
    if (canFs && typeof document.addEventListener === 'function') {
      document.addEventListener('fullscreenchange', syncFs);
      this.offs.push(() => document.removeEventListener('fullscreenchange', syncFs));
    }
    this.marketBtn = el('button', 'hud-menu-btn hud-market-btn', el('span', 'hud-menu-ico', '⚖️'), el('span', null, 'Market'));
    this.marketBtn.type = 'button';
    this.marketBtn.tabIndex = -1;
    this.marketBtn.title = 'Market — send gold, wood or faith to a teammate';
    this.marketBtn.hidden = true;
    this.marketBtn.addEventListener('click', () => this.toggleMarket());
    // A phone or tablet has no Enter key to open the chat (DESIGN 9 "Touch"): a Chat button does, in online games.
    this.touchOnly = isTouchOnly();
    this.chatBtn = el('button', 'hud-menu-btn hud-chat-btn', el('span', 'hud-menu-ico', '💬'), el('span', null, 'Chat'));
    this.chatBtn.type = 'button';
    this.chatBtn.tabIndex = -1;
    this.chatBtn.title = 'Chat with the other players';
    this.chatBtn.hidden = true;
    // keep the focus in the chat box, so a second tap closes it rather than the box's blur racing the tap
    for (const t of ['pointerdown', 'mousedown']) this.chatBtn.addEventListener(t, (e) => e.preventDefault());
    this.chatBtn.addEventListener('click', () => (this.chatOpen ? this.closeChat() : this.openChat()));
    this.clock = el('span', 'hud-clock');
    // Decade of Peace: counts down to the first moment players may attack each other; gone once it is over.
    this.peaceClock = el('span', 'hud-clock');
    this.peaceChip = el('div', 'hud-time hud-peace', el('i', 'hud-res-i', PEACE_ICON), this.peaceClock);
    this.peaceChip.title = `${PEACE_NAME}: no player can harm another, or build near an enemy Town Center, until this clock runs out. Neutral creatures still fight.`;
    this.peaceChip.hidden = true;
    this.peaceMarks = null; // how many PEACE_WARNINGS the clock had passed when last looked at
    // Trial of the Titans: the wave reached, the monsters still alive and the clock to the next wave.
    this.waveText = el('span', 'hud-clock');
    this.waveChip = el('div', 'hud-time hud-wave', el('i', 'hud-res-i', SURVIVAL_ICON), this.waveText);
    this.waveChip.title = `${SURVIVAL_NAME}: monsters come out of the map's edges on this clock, more and stronger every wave, and a Titan leads every ${SURVIVAL_BOSS_EVERY}th one. Beating a wave pays gold. Hold out as long as you can.`;
    this.waveChip.hidden = true;
    this.waveWarned = null; // the last wave whose "coming in 10 s" message is behind us
    // Sacred sites held by my side (and the Sacred Victory countdown when a side holds them all).
    this.siteText = el('span', 'hud-clock');
    this.siteChip = el('button', 'hud-time hud-sites is-btn', el('i', 'hud-res-i', SITE_ICON), this.siteText);
    this.siteChip.type = 'button';
    this.siteChip.tabIndex = -1;
    this.siteChip.hidden = true;
    this.siteCycle = 0;
    this.siteChip.addEventListener('click', () => this.cycleSite());
    // The daily challenge's twist (DESIGN 9.3), for the whole match: its icon and name, the rule in the tooltip.
    this.twistIcon = el('i', 'hud-res-i', '📅');
    this.twistText = el('span', 'hud-clock');
    this.twistChip = el('div', 'hud-time hud-twist', this.twistIcon, this.twistText);
    this.twistChip.hidden = true;
    // Active Solo Ascension Mutator badge (Blood Moon, Wrath of Titans, Oracle's Crucible, War Council).
    this.mutIcon = el('i', 'hud-res-i', '🌙');
    this.mutText = el('span', 'hud-clock');
    this.mutChip = el('button', 'hud-time hud-mutator', this.mutIcon, this.mutText);
    this.mutChip.type = 'button';
    this.mutChip.tabIndex = -1;
    this.mutChip.hidden = true;
    this.mutChip.addEventListener('click', () => {
      sfx.play('click');
      this.toggleBoonsLedger();
    });
    this.mutChipSig = '';
    this.ping = el('span', 'hud-ping');
    const res = (cls, icon, title) => {
      const v = el('b', 'hud-res-v');
      const n = el('div', `hud-res ${cls}`, el('i', 'hud-res-i', icon), v);
      n.title = title;
      return { n, v };
    };
    this.rGold = res('is-gold', '💰', 'Gold');
    this.rWood = res('is-wood', '🌲', 'Wood');
    this.rFaith = res('is-faith', '✨', 'Faith — earned by Worshippers praying at Shrines and Temples');
    this.rFaithRate = el('small', 'hud-res-rate');
    this.rFaith.n.appendChild(this.rFaithRate);
    // Gold and wood a minute, from what was gathered over the last minute (hud-income.js).
    this.rGoldRate = el('small', 'hud-res-rate');
    this.rGold.n.appendChild(this.rGoldRate);
    this.rWoodRate = el('small', 'hud-res-rate');
    this.rWood.n.appendChild(this.rWoodRate);
    this.income = { gold: new IncomeMeter(), wood: new IncomeMeter(), sig: '' };
    this.rPop = res('is-pop', '👥', `Population — build Houses to raise the limit (up to ${POP_MAX})`);
    const tierVal = el('b', 'hud-res-v');
    const tierBtn = el('button', 'hud-res is-tier is-btn', el('i', 'hud-res-i', '🏛️'), tierVal);
    tierBtn.type = 'button';
    tierBtn.tabIndex = -1;
    tierBtn.title = 'Settlement tier — click to select & focus your Town Center';
    tierBtn.addEventListener('click', () => this.focusTownCenter());
    this.rTier = { n: tierBtn, v: tierVal };
    // Your pantheon: hover for its blessings and elite soldier (filled in by showPantheon).
    this.rPantheon = res('is-pantheon', '✦', 'Your pantheon');
    this.rPantheon.n.hidden = true;
    // Relics (DESIGN 5.15): how many of the map's relics rest in my Temples; click to cycle discovered relics.
    const relicVal = el('b', 'hud-res-v');
    const relicBtn = el('button', 'hud-res is-relic is-btn', el('i', 'hud-res-i', '💎'), relicVal);
    relicBtn.type = 'button';
    relicBtn.tabIndex = -1;
    relicBtn.title = 'Relics — click to jump between discovered Relics';
    relicBtn.hidden = true;
    this.relicCycle = 0;
    relicBtn.addEventListener('click', () => this.cycleRelic());
    this.rRelics = { n: relicBtn, v: relicVal };
    this.relicSig = '';
    // Active Blessings chip: clickable button opening the grouped Active Blessings Ledger popover.
    const boonVal = el('b', 'hud-res-v');
    const boonBtn = el('button', 'hud-res is-boon is-btn', el('i', 'hud-res-i', '🔮'), boonVal);
    boonBtn.type = 'button';
    boonBtn.tabIndex = -1;
    boonBtn.title = 'Active Blessings — click to inspect War Council, Relics, Mastery Perks & Oracle Boons';
    boonBtn.setAttribute('aria-expanded', 'false');
    boonBtn.hidden = true;
    this.rBoons = { n: boonBtn, v: boonVal };
    this.boonChipSig = '';
    this.boonsOpen = false;
    this.boonsLedger = el('aside', 'hud-boons-ledger hud-panel');
    this.boonsLedger.setAttribute('role', 'region');
    this.boonsLedger.setAttribute('aria-label', 'Active Blessings Ledger');
    this.boonsLedger.hidden = true;
    boonBtn.addEventListener('click', () => {
      sfx.play('click');
      this.toggleBoonsLedger();
    });
    this.top = el('div', 'hud-top hud-panel',
      el('div', 'hud-top-left', this.menuBtn, this.fsBtn, this.marketBtn, this.chatBtn, el('div', 'hud-time', el('i', 'hud-res-i', '⏳'), this.clock), this.peaceChip, this.siteChip, this.waveChip, this.twistChip, this.mutChip, this.ping, this.rPantheon.n, this.rRelics.n, this.rBoons.n),
      this.topRight = el('div', 'hud-top-right', this.rGold.n, this.rWood.n, this.rFaith.n, this.rPop.n, this.rTier.n));
    // The sky dial in the banner at the centre of the bar: the hour of the day/night cycle (hud-sky.js).
    this.sky = new SkyDial();
    this.top.appendChild(this.sky.el);

    // God portraits and idle workers.
    this.gods = el('div', 'hud-gods');
    this.idleBtn = el('button', 'hud-idle hud-panel', el('span', 'hud-idle-icon', '🙏'), el('b', 'hud-idle-n'), el('kbd', 'hud-idle-key', '.'));
    this.idleBtn.type = 'button';
    this.idleBtn.tabIndex = -1;
    this.idleBtn.title = 'Idle Worshippers — click or press . to select the next one';
    this.idleBtn.addEventListener('click', (e) => game.input && game.input.cycleIdleWorker(e.shiftKey || e.ctrlKey));
    this.idleN = this.idleBtn.querySelector('.hud-idle-n');
    this.idleBtn.hidden = true;
    // How many worshippers are on each task; click a count to select them.
    this.taskEls = {};
    this.tasks = el('div', 'hud-tasks hud-panel');
    for (const t of WORKER_TASKS) {
      const n = el('b', 'hud-task-n', '0');
      const b = el('button', `hud-task is-${t.id}`, el('span', 'hud-task-i', t.icon), n);
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.task = t.id;
      b.addEventListener('click', (e) => this.selectTask(t.id, e.shiftKey));
      this.taskEls[t.id] = { b, n, label: t.label };
      this.tasks.appendChild(b);
    }
    this.taskIds = workerTasks(this.vs).ids;
    this.workers = el('div', 'hud-workers', this.idleBtn, this.tasks);

    // Messages: the feed of cards at the bottom left (a log for screen readers).
    this.msgs = el('div', 'hud-msgs');
    this.msgs.setAttribute('role', 'log');
    this.msgs.setAttribute('aria-live', 'polite');
    this.errorEl = el('div', 'hud-error');
    this.banner = el('div', 'hud-banner');
    this.banner.hidden = true;
    // My god or Titan arriving: a carved plate under the top bar (hud-arrival.js).
    this.arrival = new ArrivalCard();
    // Combat killstreak & heroic feat callout ribbon (yields when ArrivalCard is visible).
    this.momentum = new MomentumBanner();
    // Non-blocking Oracle Boon Draft bar above the bottom console.
    this.boonBar = new BoonBar({
      onPick: (boonId) => {
        if (!game.replay) game.command({ type: 'chooseBoon', boon: boonId });
      },
    });
    // Painted character portrait dialogue banner for campaign story moments.
    this.dialogue = new DialogueBanner();
    // A computer player's taunt (DESIGN 10.1): one big quote at the top centre, under the banners.
    this.taunt = el('div', 'hud-taunt');
    this.taunt.hidden = true;
    this.taunt.setAttribute('role', 'status');
    this.taunt.setAttribute('aria-live', 'polite');
    this.chatInput = el('input', 'hud-chat-input');
    this.chatInput.type = 'text';
    this.chatInput.maxLength = 200;
    // Who the line goes to (DESIGN 7, "Team chat"): everyone, or the allies only. The switch is a button
    // (Tab flips it too) that only shows when I have a teammate; "/t " or "/team " sends one line to the allies.
    this.chatAllies = false;
    this.chatTo = el('button', 'hud-chat-to', 'To all:');
    this.chatTo.type = 'button';
    this.chatTo.addEventListener('click', () => this.setChatAllies(!this.chatAllies));
    // Quick chat (DESIGN 7): the nine set lines as buttons under the box; typing the number alone sends one too.
    this.chatQuick = el('div', 'hud-chat-quick');
    QUICK_LINES.forEach((line, i) => {
      const b = el('button', 'hud-chat-quick-btn', el('b', null, String(i + 1)), ' ', QUICK_LABELS[i]);
      b.type = 'button';
      b.tabIndex = -1;
      b.title = `Send "${line}" (or type ${i + 1} and press Enter)`;
      // keep the focus in the box, so its blur does not close the chat before the click lands
      for (const t of ['pointerdown', 'mousedown']) b.addEventListener(t, (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        this.chatInput.value = line; // to whoever the switch points at (Shift+click: the allies)
        this.sendChatLine(game, { allies: e.shiftKey || this.chatAllies });
        this.closeChat();
      });
      this.chatQuick.append(b);
    });
    this.muted = new Set(); // players muted from the player list: their chat lines and taunts are dropped
    this.chatSent = new ChatHistory(); // the lines I sent, for Up and Down in the box
    this.chatBox = el('div', 'hud-chat hud-panel', this.chatTo, this.chatInput, this.chatQuick);
    this.chatBox.hidden = true;
    // The chat history (DESIGN 9, "The message feed"): the last lines, newest at the bottom, above the box
    // while it is open, so a line the alerts pushed out of the feed can still be read.
    this.chatLog = el('div', 'hud-chatlog hud-panel');
    this.chatLog.setAttribute('role', 'log');
    this.chatLog.setAttribute('aria-label', 'Chat history');
    this.chatLog.hidden = true;
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.sendChatLine(game, { allies: e.shiftKey || this.chatAllies });
        this.closeChat();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeChat();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        this.setChatAllies(!this.chatAllies);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // Up brings back the lines already sent, Down walks forward to an empty box again.
        const line = this.chatSent.step(e.key === 'ArrowUp' ? -1 : 1);
        if (line === null) return;
        e.preventDefault();
        this.chatInput.value = line;
        this.chatInput.setSelectionRange?.(line.length, line.length);
        this.showChatTarget();
      }
    });
    this.chatInput.addEventListener('input', () => this.showChatTarget());
    // Key-ups are left to reach the input controller: a key held when chat opened (an
    // arrow, Alt, Shift) would otherwise stay "down" there after it was released.
    this.chatInput.addEventListener('blur', () => {
      if (this.chatOpen) setTimeout(() => this.chatOpen && this.closeChat(), 0);
    });
    this.mismatch = el('div', 'hud-mismatch', '⚠ Map mismatch: please reload the page (Ctrl+Shift+R) so both players run the same version.');
    this.mismatch.hidden = true;
    // Shown while the host has gone quiet (clients only; see stallText).
    this.stall = el('div', 'hud-stall');
    this.stall.hidden = true;
    // An online game paused for everyone (DESIGN 7): who paused it, when it goes on, and Resume for any player.
    this.pauseText = el('span', 'hud-pause-text');
    this.pauseBtn = el('button', 'mw-btn mw-btn--primary hud-pause-btn', 'Resume');
    this.pauseBtn.type = 'button';
    this.pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.play('click');
      if ((game.session && game.session.pause) || game.keyPaused) game.togglePause();
    });
    this.pauseBar = el('div', 'hud-pausebar hud-panel', el('span', 'hud-pause-ico', '⏸'), this.pauseText, this.pauseBtn);
    this.pauseBar.hidden = true;
    this.pause = null;

    // Bottom console: minimap | selection | command card.
    this.miniCanvas = el('canvas', 'hud-minimap-canvas');
    const mini = el('div', 'hud-minimap', this.miniCanvas);
    this.infoRoot = el('div', 'hud-info');
    this.cardGrid = el('div', 'hud-card');
    this.tip = el('div', 'hud-tip hud-panel');
    this.tip.hidden = true;
    // The marker buttons stand beside the minimap: pick one, then click the map or the minimap.
    this.markpad = new MarkPalette({ onPick: (kind) => game.input && game.input.armMark(kind) });
    // The god powers stand on its other side: pick a ready one, then click where it should fall.
    this.powerbar = new PowerBar({ onPick: (id) => game.input && game.input.armPower(id) });
    this.bottom = el('div', 'hud-bottom hud-panel',
      el('div', 'hud-bottom-mini', this.powerbar.root, mini, this.markpad.root),
      el('div', 'hud-bottom-info', this.infoRoot),
      el('div', 'hud-bottom-card', this.cardGrid));

    // Control groups: a chip per saved group, over the selection panel (lined up with it in update).
    this.groupBar = new GroupBar({
      selection: game.selection,
      viewState: this.vs,
      onPick: (n) => game.input && !game.replay && game.input.recallGroup(n),
      // a phone has no Ctrl+digit: a "+" chip saves the selection as the next free group
      onSave: (n) => {
        if (!game.replay && game.selection.saveGroup(n)) this.message(`Group ${n} assigned.`, 'info', { icon: '👥' });
      },
      // and no Shift+digit: holding a chip adds the selection to that group
      onAdd: (n) => {
        if (!game.replay && game.selection.addToGroup(n)) this.message(`Added to group ${n}.`, 'info', { icon: '👥' });
      },
      touch: isTouchOnly(),
    });
    this.bottom.appendChild(this.groupBar.root);
    this.bottomInfo = this.infoRoot.parentNode;
    // Destroy the selected own units (DESIGN 9 "Delete key"): a phone or tablet has no Delete key, and a mouse
    // player finds it here too. It asks for a second tap of itself where the key asks for a second press.
    this.deleteBtn = el('button', 'hud-del-btn', '💀');
    this.deleteBtn.type = 'button';
    this.deleteBtn.tabIndex = -1;
    this.deleteBtn.title = 'Destroy the selected units (Delete)';
    this.deleteBtn.setAttribute('aria-label', 'Destroy the selected units');
    this.deleteBtn.hidden = true;
    this.deleteBtn.addEventListener('click', () => {
      if (game.input && !game.replay) game.input.deleteSelected(this.touchOnly ? 'Tap 💀 again' : 'Click 💀 or press Delete again');
    });
    this.bottomInfo.appendChild(this.deleteBtn);
    // Every player of the match with their pantheon, tier and score; folds to its header. Not in the
    // guided first match, which keeps the screen to its objectives. Starts collapsed on narrow screens (<1100px).
    const narrow = typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 1100;
    this.roster = game.tutorial ? null : new RosterView({
      viewState: this.vs,
      open: getSettings().rosterOpen && !narrow,
      onToggle: (open) => saveSettings({ rosterOpen: open }),
      muted: this.muted,
      onMute: (i, on, name) => this.message(on ? `${name} is muted: their chat is hidden for this match.` : `${name} is unmuted.`, 'system', { icon: '💬' }),
      onFocus: (playerIndex) => {
        const cam = game.renderer && game.renderer.camera;
        if (!cam) return;
        let spot = null;
        for (const e of this.vs.entities.values()) {
          if (e.o !== playerIndex) continue;
          if (e.k === 'b' && e.t === 'town_center') { spot = e; break; }
          if (!spot && (e.k === 'b' || e.k === 'u')) spot = e;
        }
        if (spot) {
          sfx.play('click');
          cam.centerOn(spot.ix ?? spot.x, spot.iy ?? spot.y);
        }
      },
    });

    this.market = new MarketView({ viewState: this.vs, onSend: (cmd) => game.command(cmd) });

    // Non-blocking rotate-to-landscape nudge shown only via CSS on upright narrow phones.
    const rotDismiss = el('button', 'hud-rotate-close', '✕');
    rotDismiss.type = 'button';
    rotDismiss.setAttribute('aria-label', 'Dismiss rotate suggestion');
    this.rotateNudge = el('div', 'hud-rotate-nudge', el('span', null, 'Rotate to landscape for a wider battlefield'), rotDismiss);
    rotDismiss.addEventListener('click', () => (this.rotateNudge.hidden = true));

    this.dangerEdge = el('div', 'hud-danger-edge');
    this.dangerEdge.setAttribute('aria-hidden', 'true');
    this.rites = new RitesView(this.vs, (id) => {
      sfx.play('click');
      game.selection.set([id]);
      if (game.input) game.input.centerOnSelection();
    });
    this.overlayRoot = el('div', 'hud-overlays');
    root.append(this.dangerEdge, this.top, this.boonsLedger, this.rotateNudge, this.gods, ...(this.roster ? [this.roster.root] : []), this.market.root, this.mismatch, this.stall, this.pauseBar, this.banner, this.arrival.el, this.momentum.el, this.taunt, this.msgs, this.errorEl, this.chatLog, this.chatBox, this.dialogue.el, this.boonBar.root, this.workers, this.rites.root, this.bottom, this.tip, this.powerbar.tip, this.overlayRoot);

    // Keep the canvas from seeing clicks on panels.
    for (const p of [this.top, this.boonsLedger, this.bottom, this.gods, ...(this.roster ? [this.roster.root] : []), this.idleBtn, this.tasks, this.rites.root, this.chatLog, this.chatBox, this.dialogue.el, this.boonBar.root, this.tip, this.market.root, this.pauseBar]) {
      p.addEventListener('mousedown', (e) => {
        if (e.target !== this.chatInput) e.preventDefault();
      });
      p.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    this.cardView = new CardView(this.cardGrid, this.tip, {
      onActivate: (b, e) => game.input && game.input.activate(b, { shift: e.shiftKey, fromClick: true }),
      onToggle: (b) => game.input && game.input.toggleAutocast(b),
    });
    const sel = game.selection;
    this.infoView = new InfoView(this.infoRoot, {
      selection: sel,
      viewState: this.vs,
      onSelectOnly: (id) => sel.set([id]),
      onSelectIds: (ids) => sel.set(ids),
      onRemove: (id) => sel.remove([id]),
      onSelectType: (type) => sel.selectType(type),
      onCancelQueue: (building, index, count = 1) => game.command(count > 1 ? { type: 'cancelTrain', building, index, count } : { type: 'cancelTrain', building, index }),
      onPortrait: () => game.input && game.input.centerOnSelection(),
      portraitLive: () => !!(game.renderer && game.renderer.portraitLive),
    });
    this.overlays = new Overlays(this.overlayRoot, game);
    this.minimap = new Minimap({
      canvas: this.miniCanvas,
      viewState: this.vs,
      getCamera: () => (game.renderer ? game.renderer.camera : null),
      onPointer: (info) => game.input && game.input.onMinimap(info),
      marks: this.teamMarks,
    });

    // The guided first match shows its objectives where the checklist would be (and no gameplay tips).
    this.tutorial = game.tutorial
      ? new TutorialView(root, {
        director: game.tutorial,
        onFocus: (pt) => {
          const cam = game.renderer && game.renderer.camera;
          if (cam && pt) {
            sfx.play('click');
            cam.centerOn(pt.x, pt.y);
          }
        },
      })
      : null;
    // A campaign mission shows its objectives there too (and no checklist or gameplay tips).
    this.missionView = !game.tutorial && game.mission
      ? new CampaignView(root, {
        viewState: this.vs,
        getBuildingsLost: () => this.game.myBuildingsLost || 0,
        onFocus: (target) => {
          const cam = game.renderer && game.renderer.camera;
          if (!cam) return;
          if (target && target.at && Number.isFinite(target.at.x) && Number.isFinite(target.at.y)) {
            sfx.play('click');
            cam.centerOn(target.at.x, target.at.y);
          } else {
            this.focusTownCenter();
          }
        },
      })
      : null;
    const guided = () => !!(this.tutorial || this.missionView);
    // New players get the "getting started" checklist until they close or finish it.
    this.tips = null;
    if (!getSettings().tipsDismissed && !guided()) this.showTips();
    // Team chat's "[Allies]" tag and allies chat box take the allies colour of the selection rings,
    // so they follow the colour-blind palette (DESIGN 9).
    const allyColor = () => {
      root.style.setProperty('--hud-ally', relationColor('ally'));
      if (this.roster) this.roster.invalidate(); // its colour swatches too
      if (this.market && this.market.invalidate) this.market.invalidate();
      if (game.replayBar && game.replayBar.invalidate) game.replayBar.invalidate();
    };
    allyColor();
    this.offs.push(onTeamPaletteChange(allyColor));
    this._groupLeft = null;
    const markLayoutDirty = () => { this._groupLeft = null; };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', markLayoutDirty);
      this.offs.push(() => window.removeEventListener('resize', markLayoutDirty));
    }
    this._layoutRO = typeof ResizeObserver === 'function' ? new ResizeObserver(markLayoutDirty) : null;
    if (this._layoutRO) {
      for (const n of [this.bottomInfo, this.workers]) {
        if (n && n.nodeType === 1) {
          try { this._layoutRO.observe(n); } catch { /* ignore */ }
        }
      }
    }
    this.offs.push(onSettingsChange((st, changed) => {
      if (changed.includes('uiScale')) markLayoutDirty();
      if (changed.includes('cardKeys') || changed.includes('keyBindings')) this.refreshCard(); // the keys on the card
      if (!changed.includes('tipsDismissed') || guided()) return;
      if (st.tipsDismissed) this.hideTips();
      else this.showTips();
    }));

    // Every couple of minutes one gameplay tip (hud-hints.js), under the checklist while that is up.
    this.hints = new HintsView(root, {
      anchor: () => (this.tips ? this.tips.el : null),
      onTurnOff: () => saveSettings({ hints: false }),
    });
    this.hintTimer = new HintScheduler({
      viewState: this.vs,
      show: (hint) => {
        this.hints.show(hint);
        if (getSettings().alerts === 'all') sfx.play('tip', { volume: 0.6 });
      },
      hide: () => this.hints.hide(),
    }).attach();
  }

  /** Something urgent is going on: no gameplay tip for a while, and the one on screen goes. */
  holdHints(seconds) {
    if (this.hintTimer) this.hintTimer.hold(seconds);
  }

  showTips() {
    if (this.tips) return;
    this.tips = new TipsView(this.root, {
      viewState: this.vs,
      onDismiss: () => {
        this.tips = null;
        if (!getSettings().tipsDismissed) saveSettings({ tipsDismissed: true });
      },
    });
  }

  hideTips() {
    if (!this.tips) return;
    const t = this.tips;
    this.tips = null;
    t.dispose();
  }

  // ---------------------------------------------------------------- per frame

  /** The +N/min beside gold, wood and faith, and their hover text (hud-income.js). */
  updateIncome(me, time) {
    const st = me.stats || {};
    const inc = this.income;
    inc.gold.sample(time, st.gold);
    inc.wood.sample(time, st.wood);
    const gold = inc.gold.perMinute();
    const wood = inc.wood.perMinute();
    const faith = me.faithRate > 0 ? me.faithRate * 60 : 0;
    setText(this.rGoldRate, rateLabel(gold));
    setText(this.rWoodRate, rateLabel(wood));
    setText(this.rFaithRate, rateLabel(faith));
    const sig = `${gold === null ? '-' : Math.round(gold)}|${wood === null ? '-' : Math.round(wood)}|${Math.round(faith)}`;
    if (sig === inc.sig) return;
    inc.sig = sig;
    this.rGold.n.title = rateTitle('Gold', 'mined by Worshippers at gold mines', gold);
    this.rWood.n.title = rateTitle('Wood', 'cut by Worshippers in the forest', wood);
    this.rFaith.n.title = rateTitle('Faith', 'earned by Worshippers praying at Shrines and Temples', faith, 'Your Worshippers earn', 'Nobody is praying right now.');
  }

  /** Refresh the HUD; cheap when nothing changed. */
  update(now = performance.now()) {
    const vs = this.vs;
    const me = vs.me;
    const game = this.game;
    this.syncPanelChat();
    if (me) {
      if (me.pantheon !== this.pantheonId) this.showPantheon(me.pantheon);
      setText(this.rGold.v, fmt(me.gold));
      setText(this.rWood.v, fmt(me.wood));
      setText(this.rFaith.v, fmt(me.faith));
      this.updateIncome(me, vs.time);
      setText(this.rPop.v, `${me.pop}/${me.popCap}`);
      setClass(this.rPop.n, 'is-capped', me.pop >= me.popCap);
      setText(this.rTier.v, tierName(me.tier));
      if (this.prevRes) {
        if (me.gold - this.prevRes.gold >= 25) this.flashGain(this.rGold.n);
        if (me.wood - this.prevRes.wood >= 25) this.flashGain(this.rWood.n);
        if (me.faith - this.prevRes.faith >= 25) this.flashGain(this.rFaith.n);
        if (me.tier > this.prevRes.tier) this.flashGain(this.rTier.n);
      }
      this.prevRes = { gold: me.gold, wood: me.wood, faith: me.faith, tier: me.tier };
    } else if (this.pantheonId) this.showPantheon(null);
    // No player of mine (a replay seen by everyone): no resources to show, so no empty boxes either.
    setHidden(this.topRight, !me);
    setText(this.clock, formatClock(vs.time));
    const atmo = game.renderer && game.renderer.atmo;
    const mutId = (game.renderer && game.renderer.mutatorId) || (vs.setup && vs.setup.mutator && vs.setup.mutator !== 'none' ? vs.setup.mutator : null);
    this.sky.update(atmo ? atmo.hour : hourAt(vs.renderTime || vs.time || 0), game.renderer && game.renderer.weather, game.renderer && game.renderer.weatherLand, mutId);
    if (mutId !== this.mutChipSig) {
      this.mutChipSig = mutId || '';
      const mut = mutId ? ASCENSION_MUTATOR_BY_ID[mutId] : null;
      setHidden(this.mutChip, !mut || mut.id === 'none');
      if (mut && mut.id !== 'none') {
        setText(this.mutIcon, mut.icon || '🌙');
        const bonusPct = Math.round(((mut.mult || 1) - 1) * 100);
        setText(this.mutText, bonusPct > 0 ? `${mut.name} +${bonusPct}%` : mut.name);
        for (const k of ['blood_moon', 'wrath_titans', 'oracle_storm', 'war_council']) setClass(this.mutChip, `is-${k}`, mut.id === k);
        this.mutChip.title = `${mut.name} — ${mut.desc}\nClick to inspect Active Blessings & Mutator rules.`;
      }
    }
    if (!this.taunt.hidden && this.endScreenUp()) this.hideTaunt();
    this.updatePeace();
    this.updateRelics();
    this.updateBoons(me);
    this.updateWaves();
    this.updateSites();
    const s = game.session;
    const stall = stallText(s);
    if (s && !s.isHost) {
      const ms = s.pingMs;
      setText(this.ping, ms === null || ms === undefined ? '📶 …' : `📶 ${ms} ms`);
      setClass(this.ping, 'is-bad', ms > 250 || !!stall);
      setHidden(this.ping, false);
    } else setHidden(this.ping, true);
    setText(this.stall, stall);
    setHidden(this.stall, !stall);
    if (this.pause) setText(this.pauseText, pauseText(this.pause, (i) => (s ? s.playerName(i) : `Player ${i + 1}`)));
    if (!this.leadShown) {
      // The lobby's Random is drawn at Start: name the pantheon once, as the game opens.
      this.leadShown = true;
      const lead = leadText(vs);
      if (lead) this.message(lead, 'good', { icon: PANTHEON_EMBLEMS[this.pantheonId] });
      if (vs.peaceActive()) this.message(peaceStartText(vs.peaceLeft()), 'good', { icon: PEACE_ICON });
      const sv = vs.survival();
      if (sv && sv.wave === 0) this.message(`${SURVIVAL_NAME}: build your defences. The first wave of monsters comes in ${peaceClock(sv.next)}.`, 'good', { icon: SURVIVAL_ICON });
      if (vs.sacredVictoryOn() && vs.time < 60) this.message(sacredStartText(), 'good', { icon: SITE_ICON });
      // Only a match with a teammate has anyone to ping.
      if (teammateCount(vs) > 0) this.message(MARKS_HINT, 'info', { icon: '📍' });
    }

    if (now - this.lastGods >= GODS_REFRESH_MS) {
      this.lastGods = now;
      this.updateGods();
    }
    if (now - this.lastIdle >= IDLE_REFRESH_MS) {
      this.lastIdle = now;
      this.updateIdle();
      this.updateMarket();
      this.updateChatButton();
    }

    this.infoView.update();
    this.updateDeleteButton();
    if (this.roster) this.roster.update(now);
    this.groupBar.update(now);
    this.rites.update(now);
    if (!this.groupBar.root.hidden) setStyle(this.groupBar.root, 'left', `${this.groupBarLeft()}px`);
    const input = game.input;
    const mode = input ? input.cardMode() : 'root';
    const sig = `${game.selection.version}|${mode}`;
    if (sig !== this.cardSig || now - this.lastCard >= CARD_REFRESH_MS) {
      this.cardSig = sig;
      this.lastCard = now;
      this.card = withCardKeys(getCommandCard(game.selection.forCard(), vs, mode), cardKeysOf(getSettings()));
      this.cardView.render(this.card, vs.me);
    }
    if (this.tutorial) {
      this.tutorial.update(now);
      lightCard(this.cardView, this.tutorial.guide());
    }
    if (this.missionView) this.missionView.update(now);
    this.minimap.update(now);
    this.marksLayer.update(now);
    if (this.guidePointer) this.guidePointer.update(now);
    const m = input && input.mode;
    this.markpad.setArmed(m && m.kind === 'target' && m.order === 'mark' ? m.mark : null);
    this.powerbar.update(vs, m && m.kind === 'target' && m.order === 'power' ? m.power : null);
    this.markpad.setTeammates(teammateCount(vs), game.replay ? 0 : aiAllyCount(vs));
    if (this.tips) this.tips.update(now);
    if (!this.tutorial && !this.missionView && !game.replay) this.hintTimer.update();
    this.hints.update();
  }

  /** Where the group bar starts: over the selection panel, or just past the task counts on the same row. */
  groupBarLeft() {
    if (this._groupLeft !== null) return this._groupLeft;
    const w = this.workers;
    const left = this.bottomInfo.offsetLeft || 0;
    const res = w.offsetWidth ? Math.max(left, w.offsetLeft + w.offsetWidth + 8) : left;
    this._groupLeft = res;
    return res;
  }

  /** The top-bar pantheon chip: emblem and name, with the blessings and elite soldier in its tooltip. */
  showPantheon(id) {
    this.pantheonId = id;
    const p = Object.hasOwn(PANTHEONS, id) ? PANTHEONS[id] : null;
    setHidden(this.rPantheon.n, !p);
    if (!p) return;
    setText(this.rPantheon.n.querySelector('.hud-res-i'), PANTHEON_EMBLEMS[id] || '✦');
    setText(this.rPantheon.v, p.name);
    const idn = p.identity;
    const lines = [idn ? `${p.name}: ${idn.tagline}` : p.name];
    if (idn) lines.push(idn.playstyle, '', ...idn.blessings.map((b) => `${b.icon} ${b.name}: ${b.description}`));
    if (p.elite) lines.push('', `${p.elite.icon} ${p.elite.name}, a Barracks soldier from Town: ${p.elite.description.replace(/ Requires Town\.$/, '')}`);
    this.rPantheon.n.title = lines.join('\n');
  }

  /** The relic chip: "2/5" with the bonuses in its tooltip; hidden on a map without relics. */
  updateRelics() {
    const c = relicChip(this.vs);
    setHidden(this.rRelics.n, !c);
    if (!c) return;
    const sig = `${c.count}/${c.total}|${c.title}`;
    if (sig === this.relicSig) return;
    this.relicSig = sig;
    setText(this.rRelics.v, `${c.count}/${c.total}`);
    this.rRelics.n.title = `${c.title}\nClick to jump between discovered Relics.`;
  }

  /** Cycle camera across Sacred Sites (contested/neutral first). */
  cycleSite() {
    const sites = orderedSites(this.vs);
    if (!sites.length) return;
    const s = sites[this.siteCycle % sites.length];
    this.siteCycle = (this.siteCycle + 1) % sites.length;
    sfx.play('click');
    const cam = this.game.renderer && this.game.renderer.camera;
    if (cam && typeof cam.centerOn === 'function') cam.centerOn(s.x, s.y);
  }

  /** Cycle camera across fog-safe known/discovered Relics (free unclaimed first). */
  cycleRelic() {
    const list = knownRelicTargets(this.vs);
    if (!list.length) {
      this.showError('Explore the map to discover Relics.');
      return;
    }
    const r = list[this.relicCycle % list.length];
    this.relicCycle = (this.relicCycle + 1) % list.length;
    sfx.play('click');
    const cam = this.game.renderer && this.game.renderer.camera;
    if (cam && typeof cam.centerOn === 'function') cam.centerOn(r.x, r.y);
  }

  /** Select and focus the player's Town Center from the top-right Age/Tier pill. */
  focusTownCenter() {
    const tc = [...this.vs.entities.values()].find((e) => e.k === 'b' && e.o === this.vs.myIndex && e.t === 'town_center');
    if (!tc) return;
    sfx.play('click');
    if (this.game.selection) this.game.selection.set([tc.id]);
    const cam = this.game.renderer && this.game.renderer.camera;
    if (cam && typeof cam.centerOn === 'function') cam.centerOn(tc.x, tc.y);
  }

  /** Active Blessings chip & non-blocking Oracle Boon Draft Bar. */
  updateBoons(me) {
    const blocked = !!(this.game.replay || this.endScreenUp() || (this.overlays && this.overlays.open));
    this.boonBar.update(me, blocked);
    const openBoon = !!(this.boonBar.showing && !this.boonBar.minimized);
    this.root.classList.toggle('has-boon', openBoon);
    const dlgOpen = !!(this.dialogue && this.dialogue.showing);
    this.root.classList.toggle('has-dialogue', dlgOpen);
    if (dlgOpen) this.dialogue.el.classList.toggle('is-above-boon', openBoon);
    const list = me && Array.isArray(me.bn) ? me.bn : [];
    const mutId = this.vs && this.vs.setup && this.vs.setup.mutator && this.vs.setup.mutator !== 'none' ? this.vs.setup.mutator : null;
    const totalCount = list.length + (mutId ? 1 : 0);
    setHidden(this.rBoons.n, totalCount === 0);
    if (totalCount === 0 || this.endScreenUp()) {
      if (this.boonsOpen) this.toggleBoonsLedger(false);
      if (totalCount === 0) return;
    }
    const sig = `${mutId || ''}|${list.join('|')}`;
    if (sig === this.boonChipSig) return;
    this.boonChipSig = sig;
    setText(this.rBoons.v, String(totalCount));
    const lines = ['Active Blessings (click to inspect)'];
    for (const id of list) {
      const b = getBoon(id);
      if (b) lines.push(`${b.icon || '✨'} ${b.name}: ${b.description}`);
    }
    this.rBoons.n.title = lines.join('\n');
    this.renderBoonsLedger(list, mutId);
  }

  /** Open or close the interactive Active Blessings Ledger popover below the top bar. */
  toggleBoonsLedger(force = undefined) {
    this.boonsOpen = typeof force === 'boolean' ? force : !this.boonsOpen;
    setHidden(this.boonsLedger, !this.boonsOpen);
    setClass(this.rBoons.n, 'is-open', this.boonsOpen);
    this.rBoons.n.setAttribute('aria-expanded', String(this.boonsOpen));
    if (this.boonsOpen && typeof this.rBoons.n.getBoundingClientRect === 'function') {
      const br = this.rBoons.n.getBoundingClientRect();
      const rr = this.roster && this.roster.root && typeof this.roster.root.getBoundingClientRect === 'function'
        ? this.roster.root.getBoundingClientRect()
        : null;
      const minLeft = rr && rr.width > 0 ? rr.right + 12 : 12;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const panelW = this.boonsLedger.offsetWidth || 380;
      const x = Math.max(minLeft, Math.min(br.left, vw - panelW - 12));
      this.boonsLedger.style.left = `${Math.round(x)}px`;
    }
  }

  renderBoonsLedger(list, mutId) {
    const groups = groupActiveBlessings(list, mutId);
    const closeBtn = el('button', 'hud-bl-close', '✕');
    closeBtn.type = 'button';
    closeBtn.tabIndex = -1;
    closeBtn.setAttribute('aria-label', 'Close Active Blessings');
    closeBtn.addEventListener('click', () => this.toggleBoonsLedger(false));
    const sections = groups.map((g) => el('div', `hud-bl-sec is-${g.id}`,
      el('div', 'hud-bl-sec-h', `${g.label} (${g.items.length})`),
      el('div', 'hud-bl-items', ...g.items.map((b) => el('div', 'hud-bl-item',
        el('span', 'hud-bl-ico', b.icon || '✨'),
        el('div', 'hud-bl-txt',
          el('b', null, b.name),
          el('small', null, b.description)))))));
    this.boonsLedger.replaceChildren(
      el('div', 'hud-bl-head',
        el('span', 'hud-bl-title', '🔮 Active Blessings'),
        closeBtn),
      el('div', 'hud-bl-body', ...sections));
  }

  /** Show a combat killstreak or feat ribbon if no ArrivalCard or end screen is covering it. */
  showMomentum(callout) {
    if (this.endScreenUp() || this.arrival.showing) return false;
    return this.momentum.show(callout);
  }

  /** Show a campaign story character dialogue portrait banner. */
  showDialogue(spec) {
    if (this.endScreenUp()) return false;
    const ok = this.dialogue.show(spec);
    if (ok) this.dialogue.el.classList.toggle('is-above-boon', !!(this.boonBar && this.boonBar.showing && !this.boonBar.minimized));
    return ok;
  }

  /** The Decade of Peace chip: the countdown, one reminder at each PEACE_WARNINGS mark, gone when the peace is over. */
  updatePeace() {
    const left = this.vs.peaceLeft();
    setHidden(this.peaceChip, !(left > 0));
    if (!(left > 0)) return;
    setText(this.peaceClock, peaceClock(left));
    setClass(this.peaceChip, 'is-ending', left <= PEACE_WARNINGS[1]);
    // A game seen first part-way through stays quiet about the marks already passed.
    const passed = PEACE_WARNINGS.filter((s) => left <= s).length;
    if (this.peaceMarks !== null && passed > this.peaceMarks) this.message(peaceWarning(PEACE_WARNINGS[passed - 1]), 'alert', { icon: PEACE_ICON });
    this.peaceMarks = passed;
  }

  /** The Trial of the Titans chip: the wave reached and the clock to the next one, and a word 10 s before it comes. */
  updateWaves() {
    const sv = this.vs.survival();
    setHidden(this.waveChip, !sv);
    if (!sv) return;
    const clock = peaceClock(sv.next);
    setText(this.waveText, sv.wave === 0 ? `Wave 1 in ${clock}` : `Wave ${sv.wave} · ${sv.alive} left · next ${clock}`);
    setClass(this.waveChip, 'is-boss', sv.nextBoss);
    setClass(this.waveChip, 'is-ending', sv.next <= WAVE_WARNING);
    const coming = sv.wave + 1;
    const close = sv.next <= WAVE_WARNING;
    // Live tooltip naming the next Trial Milestone Chest & personal best wave
    if (sv.wave !== this.waveTipWave) {
      this.waveTipWave = sv.wave;
      const prog = getProgression();
      const nextChest = TRIAL_MILESTONES.find((tm) => sv.wave < tm.wave) || null;
      const bestWave = Math.max(sv.wave, prog.bestTrialWave || 0);
      this.waveChip.title = [
        `${SURVIVAL_NAME} — Wave ${sv.wave}${bestWave > 0 ? ` (Best: Wave ${bestWave})` : ''}`,
        nextChest ? `Next Milestone Chest: Wave ${nextChest.wave} · ${nextChest.name} (${nextChest.reward})` : 'All 5 Trial Milestone Chests conquered!',
      ].join('\n');
    }
    // Live milestone toast when crossing a Trial Milestone wave (3, 5, 10, 15, 20)
    if (sv.wave > 0 && !this.vs.gameOver) {
      if (this.trialMilestoneSeen === undefined) this.trialMilestoneSeen = sv.wave;
      else if (sv.wave > this.trialMilestoneSeen) {
        for (const tm of TRIAL_MILESTONES) {
          if (tm.wave > this.trialMilestoneSeen && tm.wave <= sv.wave) {
            this.message(`Trial Milestone: ${tm.name} (Wave ${tm.wave} · ${tm.reward})!`, 'good', { icon: tm.icon || '🏆' });
            sfx.play('milestone', { volume: 0.72 });
          }
        }
        this.trialMilestoneSeen = sv.wave;
      }
    }
    // A game first seen inside the last seconds before a wave stays quiet about that one.
    if (this.waveWarned === null) this.waveWarned = close ? coming : coming - 1;
    if (close && this.waveWarned < coming && !this.vs.gameOver) {
      this.waveWarned = coming;
      const secs = Math.ceil(sv.next);
      this.message(sv.nextBoss ? `Wave ${coming} comes in ${secs} s, and a Titan leads it!` : `Wave ${coming} comes in ${secs} s.`, 'alert', { icon: SURVIVAL_ICON });
    }
  }

  /** The daily challenge's twist chip ({ name, icon, desc } from src/data/twists.js); null takes it away. */
  showTwist(twist) {
    setHidden(this.twistChip, !twist);
    if (!twist) return;
    setText(this.twistIcon, twist.icon || '📅');
    setText(this.twistText, twist.name);
    this.twistChip.title = `Daily challenge: ${twist.name}. ${twist.desc}`;
  }

  /** The Sacred Sites chip: sites my side holds, and the Sacred Victory countdown while one side holds them all. */
  updateSites() {
    const c = siteChip(this.vs);
    setHidden(this.siteChip, c.hidden);
    if (c.hidden) return;
    setText(this.siteText, c.text);
    setClass(this.siteChip, 'is-ours', c.cls === 'is-ours');
    setClass(this.siteChip, 'is-theirs', c.cls === 'is-theirs');
    if (!this.siteChip.title) this.siteChip.title = siteChipTitle(this.vs);
  }

  /** Show (pause: session.pause) or hide (null) the bar of an online game paused for everyone. */
  setPause(pause) {
    this.pause = pause || null;
    setHidden(this.pauseBar, !this.pause);
    if (!this.pause) return;
    // Resume is for the players still in the game: the host ignores a fallen player's (Game.togglePause).
    const me = this.vs && this.vs.me;
    setHidden(this.pauseBtn, !!(me && me.defeated));
    const s = this.game.session;
    setText(this.pauseText, pauseText(this.pause, (i) => (s ? s.playerName(i) : `Player ${i + 1}`)));
  }

  /** Current command card (input.js reads it for hotkeys). */
  currentCard() {
    const input = this.game.input;
    const mode = input ? input.cardMode() : 'root';
    const sig = `${this.game.selection.version}|${mode}`;
    if (sig !== this.cardSig) {
      this.cardSig = sig;
      this.lastCard = performance.now();
      this.card = withCardKeys(getCommandCard(this.game.selection.forCard(), this.vs, mode), cardKeysOf(getSettings()));
      this.cardView.render(this.card, this.vs && this.vs.me);
    }
    return this.card;
  }

  /** Re-render the card now (after a mode change). */
  refreshCard() {
    this.cardSig = '';
    this.currentCard();
  }

  flashSlot(slot) {
    this.cardView.flash(slot);
  }

  /** Own living gods (up to 3, oldest first). */
  ownGods() {
    const vs = this.vs;
    const gods = [];
    for (const e of vs.entities.values()) {
      if (e.k !== 'u' || e.o !== vs.myIndex) continue;
      const d = UNITS[e.t];
      if (d && d.class === 'god') gods.push(e);
    }
    gods.sort((a, b) => a.id - b.id);
    return gods.slice(0, 3);
  }

  /** Own living Titan, or null. */
  ownTitan() {
    const vs = this.vs;
    for (const e of vs.entities.values()) {
      if (e.k !== 'u' || e.o !== vs.myIndex) continue;
      const d = UNITS[e.t];
      if (d && d.class === 'titan') return e;
    }
    return null;
  }

  updateGods() {
    const heroes = this.ownGods();
    const titan = this.ownTitan();
    if (titan) heroes.push(titan);
    const sig = heroes.map((g) => g.id).join(',');
    if (sig !== this.godSig) {
      this.godSig = sig;
      this.gods.textContent = '';
      this.godEls = heroes.map((g, i) => {
        const def = UNITS[g.t];
        const isTitan = !!(def && def.class === 'titan');
        const b = el('button', `hud-god hud-panel${isTitan ? ' is-titan' : ''}`);
        b.type = 'button';
        b.tabIndex = -1;
        b.title = isTitan
          ? `${def.name} (Titan) — click to select, double-click to center (F4)`
          : `${def.name} — click to select, double-click to center (F${i + 1})`;
        const lv = el('span', 'hud-god-lv');
        const ult = el('span', 'hud-god-ult', 'R');
        ult.title = 'Ultimate ready (R)';
        ult.hidden = true;
        const ghost = el('i', 'hi-bar-ghost');
        const fill = el('i', 'hi-bar-fill');
        const bar = el('div', 'hud-god-bar', ghost, fill);
        const xpFill = el('i', 'hud-god-xp-fill');
        const xpBar = el('div', 'hud-god-xp', xpFill);
        if (isTitan) {
          lv.hidden = true;
          xpBar.hidden = true;
        }
        b.append(
          el('span', 'hud-god-key', isTitan ? 'F4' : `F${i + 1}`),
          ult,
          el('span', 'hud-god-icon', (def && def.icon) || '⭐'),
          lv,
          bar,
          xpBar,
        );
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', (e) => {
          if (isTitan) {
            if (this.game.input && typeof this.game.input.selectTitan === 'function') {
              this.game.input.selectTitan(e.detail >= 2, e.shiftKey);
            } else if (this.game.selection) {
              if (e.shiftKey) this.game.selection.add([g.id]);
              else this.game.selection.set([g.id]);
              if (e.detail >= 2 && this.game.input) this.game.input.centerOnSelection();
              else if (this.game.input) this.game.input.afterSelect();
            }
          } else if (this.game.input) {
            this.game.input.selectGod(i, e.detail >= 2, e.shiftKey);
          }
        });
        this.gods.appendChild(b);
        return { id: g.id, def, isTitan, b, lv, ult, ghost, fill, xpFill, prevF: -1 };
      });
    }
    const sel = this.game.selection;
    for (const ge of this.godEls) {
      const g = this.vs.entities.get(ge.id);
      if (!g) continue;
      const f = g.mhp > 0 ? Math.max(0, Math.min(1, g.hp / g.mhp)) : 0;
      setStyle(ge.fill, 'width', pct(f));
      setStyle(ge.fill, 'background', hpColor(f));
      if (ge.prevF < 0 || f > ge.prevF) {
        ge.ghost.classList.add('is-instant');
        setStyle(ge.ghost, 'width', pct(f));
        void ge.ghost.offsetWidth;
        ge.ghost.classList.remove('is-instant');
      } else if (f < ge.prevF) {
        setStyle(ge.ghost, 'width', pct(f));
      }
      ge.prevF = f;
      const glv = g.lv || 1;
      if (!ge.isTitan) {
        let xpFrac = 1;
        if (glv < GOD_MAX_LEVEL) {
          const curFloor = GOD_XP_LEVELS[glv - 1] || 0;
          const nextFloor = GOD_XP_LEVELS[glv] || (curFloor + 1);
          xpFrac = Math.max(0, Math.min(1, ((g.xp || 0) - curFloor) / Math.max(1, nextFloor - curFloor)));
        }
        setStyle(ge.xpFill, 'width', pct(xpFrac));
        setText(ge.lv, String(glv));
      }
      const rAb = ge.def && Array.isArray(ge.def.abilities) ? ge.def.abilities.find((a) => a.key === 'R') : null;
      const ultUnlocked = !!rAb && (ge.isTitan || glv >= (rAb.unlockLevel || 4));
      const ultReady = ultUnlocked && !((g.cd && g.cd[rAb.id]) > 0);
      const ultTip = rAb ? `${rAb.name} ready (R)` : 'Ultimate ready (R)';
      if (ge.ultTitle !== ultTip) {
        ge.ultTitle = ultTip;
        ge.ult.title = ultTip;
      }
      setHidden(ge.ult, !ultReady);
      setClass(ge.b, 'is-ult-ready', ultReady);
      setClass(ge.b, 'is-selected', sel.has(ge.id));
      setClass(ge.b, 'is-hurt', f < 0.35);
    }
  }

  /** Own idle worshippers. */
  idleWorkers() {
    const vs = this.vs;
    const out = [];
    for (const e of vs.entities.values()) {
      if (e.k !== 'u' || e.o !== vs.myIndex || e.st !== 'idle' || e.bo) continue;
      const d = UNITS[e.t];
      if (d && d.class === 'worker') out.push(e.id);
    }
    out.sort((a, b) => a - b);
    return out;
  }

  updateIdle() {
    this.idleIds = this.idleWorkers();
    const n = this.idleIds.length;
    setHidden(this.idleBtn, n === 0);
    setText(this.idleN, String(n));
    // A Worshipper who just ran out of work: the button flashes once, so the eye finds it (not at the start of a game).
    if (this.idlePrev !== undefined && n > this.idlePrev) {
      setClass(this.idleBtn, 'is-new', false);
      void this.idleBtn.offsetWidth; // restart the animation
      setClass(this.idleBtn, 'is-new', true);
    }
    this.idlePrev = n;
    const tasks = workerTasks(this.vs);
    this.taskIds = tasks.ids;
    for (const t of WORKER_TASKS) {
      const te = this.taskEls[t.id];
      const c = tasks.counts[t.id];
      setText(te.n, String(c));
      setClass(te.b, 'is-zero', c === 0);
      const title = `${te.label}: ${c} Worshipper${c === 1 ? '' : 's'}${c ? ' (click to select, Shift+click to add)' : ''}`;
      if (te.b.title !== title) te.b.title = title;
    }
    setHidden(this.tasks, tasks.total === 0);
  }

  /** The Market button shows only while there is a living teammate to trade with. */
  updateMarket() {
    const me = this.vs.me;
    const canTrade = !!me && !me.defeated && marketPartners(this.vs).length > 0;
    setHidden(this.marketBtn, !canTrade);
    if (!canTrade && this.market.isOpen) this.market.close();
    setClass(this.marketBtn, 'is-on', this.market.isOpen);
    this.market.update();
  }

  /** The Destroy button: while own units are selected in a game being played (not a replay, not over). */
  updateDeleteButton() {
    const g = this.game;
    const show = !!g && !g.replay && !g.ended && !!g.selection && g.selection.ownUnitIds().length > 0;
    setHidden(this.deleteBtn, !show);
  }

  /** The touch Chat button: on a touch-only device, in an online game that is not over (no chat offline or in a replay). */
  updateChatButton() {
    const g = this.game;
    const show = !!this.touchOnly && !!g && !!g.online && !g.replay && !g.ended;
    setHidden(this.chatBtn, !show);
    setClass(this.chatBtn, 'is-on', show && this.chatOpen);
  }

  toggleMarket() {
    this.market.toggle();
    this.updateMarket();
  }

  /** Select the own worshippers on a task (add to the selection with shift). */
  selectTask(task, add) {
    const ids = (this.taskIds && this.taskIds[task]) || [];
    if (!ids.length) return;
    const sel = this.game.selection;
    if (add) sel.add(ids);
    else sel.set(ids);
    if (this.game.input) this.game.input.afterSelect();
  }

  // ---------------------------------------------------------------- messages

  /**
   * Show a message. kind: 'error' (centre, short), 'info', 'alert', 'good', 'system'. The others become a
   * card in the feed at the bottom left: an emblem chip (`opts.icon`, else the kind's), the words (with a
   * key cap for each [[Key]]) and a colour by kind. The same line again while its card is still up does not
   * stack another: the card takes a count (×2), slides in again at the bottom and stays a full dwell more.
   * @param {string} text
   * @param {string} [kind]
   * `opts.at` ({x, y} in tiles): the card is a link, and a click or tap on it centres the camera there.
   * @param {{ icon?: string, at?: {x: number, y: number} }} [opts]
   * @returns {HTMLElement|null}
   */
  /** Flash the chip of the count an error says is short (a red pulse), restarting it on a second click. */
  flashShort(which) {
    const chip = { gold: this.rGold, wood: this.rWood, faith: this.rFaith, pop: this.rPop }[which];
    if (!chip) return;
    chip.n.classList.remove('is-short');
    void chip.n.offsetWidth;
    chip.n.classList.add('is-short');
  }

  /** Brief gilded pulse on a top-bar chip after a noticeable resource windfall or tier-up. */
  flashGain(node) {
    if (!node) return;
    node.classList.remove('is-gain');
    void node.offsetWidth;
    node.classList.add('is-gain');
  }

  /** Subtle crimson edge pulse when the player's own forces or settlement come under attack. */
  pulseDanger() {
    if (!this.dangerEdge) return;
    const t = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    if (t - this.lastDanger < 1800) return;
    this.lastDanger = t;
    this.dangerEdge.classList.remove('is-on');
    void this.dangerEdge.offsetWidth;
    this.dangerEdge.classList.add('is-on');
    clearTimeout(this.dangerTimer);
    this.dangerTimer = setTimeout(() => {
      if (this.dangerEdge) this.dangerEdge.classList.remove('is-on');
    }, 1100);
  }

  message(text, kind = 'info', opts = null) {
    if (text === null || text === undefined || text === '') return null;
    // Error texts arrive in snapshots from the host: keep them short, plain text.
    text = String(text);
    if (text.length > MAX_MESSAGE_CHARS) text = `${text.slice(0, MAX_MESSAGE_CHARS - 1)}…`;
    if (kind === 'error') {
      this.flashShort(shortOf(text));
      this.errorEl.textContent = text;
      this.errorEl.classList.remove('is-on');
      void this.errorEl.offsetWidth;
      this.errorEl.classList.add('is-on');
      clearTimeout(this.errorTimer);
      this.errorTimer = setTimeout(() => this.errorEl.classList.remove('is-on'), ERROR_MS);
      return this.errorEl;
    }
    const ms = messageDwell(text, kind);
    const same = `${kind}|${text}`;
    for (const again of this.msgs.children) {
      if (again._same !== same || again.classList.contains('is-fading')) continue;
      again.dataset.count = String((Number(again.dataset.count) || 1) + 1);
      this.linkCard(again, opts && opts.at); // the latest spot
      this.msgs.appendChild(again); // moved to the bottom: the card slides in again
      this.arm(again, ms);
      return again;
    }
    const line = this.feedCard(kind, opts && opts.icon, hintParts(text).map((part) => (typeof part === 'string' ? part : el('kbd', null, part.key))));
    line._same = same;
    this.linkCard(line, opts && opts.at);
    this.pushLine(line, ms);
    return line;
  }

  /** Make a feed card a link to a spot on the map (a click or tap centres the camera on it). */
  linkCard(line, at) {
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return;
    line._at = { x: at.x, y: at.y };
    if (line._linked) return;
    line._linked = true;
    line.classList.add('is-jump');
    line.title = 'Click to look';
    // pointerdown, not click: the feed restacks a card that comes again, which can split a click.
    line.addEventListener('pointerdown', (e) => {
      if (e && e.button > 0) return;
      const cam = this.game && this.game.renderer && this.game.renderer.camera;
      if (cam && line._at) cam.centerOn(line._at.x, line._at.y);
    });
  }

  /** One card of the feed: the words (text nodes only) and, from its data-icon, the emblem the stylesheet draws. */
  feedCard(kind, icon, content) {
    const line = el('div', `hud-msg is-${kind}`, el('span', 'hud-msg-text', content));
    line.dataset.icon = messageIcon(kind, icon);
    setIconVar(line, line.dataset.icon); // the painted emblem the stylesheet draws in place of the emoji
    return line;
  }

  /** Add a card to the feed; a full feed drops its oldest card that is not a player's chat line (evictIndex). */
  pushLine(line, ms) {
    this.msgs.appendChild(line);
    while (this.msgs.children.length > MAX_MESSAGES) {
      const cards = this.msgs.children;
      const old = cards[evictIndex(cards, line)];
      clearTimeout(old._timer);
      old.remove();
    }
    this.arm(line, ms);
  }

  /** (Re)start a card's stay: it fades after `ms` and leaves a moment later. */
  arm(line, ms) {
    clearTimeout(line._timer);
    line._timer = setTimeout(() => {
      line.classList.add('is-fading');
      line._timer = setTimeout(() => line.remove(), MESSAGE_FADE_MS);
    }, ms);
  }

  /** A chat line { from, name, text, system, team? }. */
  chat(line) {
    if (!line || typeof line !== 'object') return;
    // Lines come from the network: clean them again before they reach the page
    // (text nodes only, single line, no control / bidi characters, bounded).
    const text = sanitizeChat(line.text);
    if (!text) return;
    this.syncPanelChat(); // a line that comes while the end panel is up shows over it
    const time = this.vs.time || 0;
    if (line.system) {
      this.remember({ kind: 'system', name: '', color: null, team: false, text, time });
      this.pushLine(this.feedCard('system', null, text), CHAT_MS);
      return;
    }
    const from = Number.isInteger(line.from) && line.from >= 0 ? line.from : -1;
    if (this.isMuted(from)) return;
    const p = from >= 0 ? this.vs.players[from] || (this.vs.setup && this.vs.setup.players[from]) : null;
    const name = sanitizeName(line.name || (p && p.name), 'Player');
    this.remember({ kind: 'chat', name, color: p ? displayColor(safeColor(p.color, '#f1e8d4')) : null, team: !!line.team, text, time });
    const who = el('b', 'hud-chat-from', `${name}:`);
    // A line to the allies only (DESIGN 7, "Team chat") says so before the name, in the allies' green.
    const parts = line.team ? [el('b', 'hud-chat-team', '[Allies]'), ' ', who] : [who];
    const card = this.feedCard('chat', null, [...parts, ' ', el('span', null, text)]);
    if (line.team) card.classList.add('is-team');
    card._chat = true; // a full feed drops alerts before a player's words (pushLine)
    if (p) {
      const color = displayColor(safeColor(p.color, '#f1e8d4'));
      who.style.color = color;
      card.style.setProperty('--msg-accent', color); // the card's edge and emblem take the player's colour
    }
    this.pushLine(card, CHAT_MS);
    // Another player's line gives a soft pluck (not my own, and not with the alerts turned off).
    if (from !== this.vs.myIndex && getSettings().alerts !== 'off') sfx.play('chat', { volume: 0.7 });
  }

  /** Keep a chat or system line in the history, and show it there at once when the chat box is open. */
  remember(entry) {
    pushHistory(this.chatHistory, entry);
    if (!this.chatOpen) return;
    // a reader scrolled up to an older line keeps their place; at the bottom, the new line comes into view
    const log = this.chatLog;
    const atBottom = !(log.scrollHeight > 0) || log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    const top = log.scrollTop;
    this.renderChatLog();
    if (!atBottom) log.scrollTop = top;
  }

  /** One row of the chat history: the game time, "[Allies]" for a team line, the sender in their colour, the words. */
  chatLogRow(h) {
    const parts = [el('span', 'hud-chatlog-time', formatClock(h.time))];
    if (h.kind === 'chat') {
      if (h.team) parts.push(' ', el('b', 'hud-chat-team', '[Allies]'));
      const who = el('b', 'hud-chat-from', `${h.name}:`);
      if (h.color) who.style.color = h.color;
      parts.push(' ', who);
    }
    parts.push(' ', el('span', 'hud-chatlog-text', h.text));
    const row = el('div', `hud-chatlog-line is-${h.kind}`, parts);
    if (h.team) row.classList.add('is-team');
    return row;
  }

  /** Draw the whole history into its panel, newest at the bottom, scrolled to the newest line. */
  renderChatLog() {
    const log = this.chatLog;
    if (this.chatHistory.length) log.replaceChildren(...this.chatHistory.map((h) => this.chatLogRow(h)));
    else log.replaceChildren(el('div', 'hud-chatlog-empty', 'No messages yet.'));
    log.scrollTop = log.scrollHeight;
  }

  /**
   * A computer player's line (DESIGN 10.1) as a taunt at the top centre: their pantheon's emblem,
   * their name in their colour and the words, larger than the feed. A new taunt replaces the one up.
   */
  /** In a narrow window the player list reaches under the taunt's spot: the card then drops just below the list. */
  clearRoster(card) {
    card.style.top = '';
    const list = this.roster && this.roster.root;
    if (!list || list.hidden || typeof list.getBoundingClientRect !== 'function') return;
    const a = list.getBoundingClientRect();
    const b = card.getBoundingClientRect();
    if (a.bottom > b.top && a.right > b.left && a.left < b.right) card.style.top = `${Math.round(a.bottom + 8)}px`;
  }

  showTaunt(line) {
    if (!line || typeof line !== 'object' || this.endScreenUp()) return false;
    const text = sanitizeChat(line.text);
    if (!text) return false;
    const from = Number.isInteger(line.from) && line.from >= 0 ? line.from : -1;
    if (from >= 0 && this.isMuted(from)) return false;
    const p = from >= 0 ? this.vs.players[from] || (this.vs.setup && this.vs.setup.players[from]) : null;
    const who = el('span', 'hud-taunt-from', sanitizeName(line.name || (p && p.name), 'Player'));
    const quote = el('span', 'hud-taunt-text', `“${text}”`);
    const t = this.taunt;
    t.replaceChildren(who, quote);
    t.dataset.icon = (p && PANTHEON_EMBLEMS[p.pantheon]) || '⚔️';
    setIconVar(t, t.dataset.icon);
    t.style.setProperty('--taunt-accent', displayColor(safeColor(p && p.color, '#ff7a4a')));
    t.hidden = false;
    t.classList.remove('is-on');
    this.clearRoster(t);
    void t.offsetWidth; // restart the slam-in for a taunt that replaces another
    t.classList.add('is-on');
    clearTimeout(this.tauntTimer);
    this.tauntTimer = setTimeout(() => {
      t.classList.remove('is-on');
      this.tauntTimer = setTimeout(() => (t.hidden = true), 500);
    }, tauntDwell(text));
    return true;
  }

  /** The taunt goes at once (an end screen came up over it). */
  hideTaunt() {
    clearTimeout(this.tauntTimer);
    this.taunt.classList.remove('is-on');
    this.taunt.hidden = true;
  }

  /** The end-of-match screens (game over, defeated, ended) stand at the top centre: no taunt behind them. */
  endScreenUp() {
    const n = this.overlays && this.overlays.name;
    return n === 'gameover' || n === 'defeated' || n === 'ended';
  }

  /**
   * An online game's end panel (game over, or "defeated" while the others fight on; DESIGN 7, "Chat over the
   * end panel"): the players still chat over it, to say gg and agree on a rematch, while the session is up.
   */
  canChatOverPanel() {
    const n = this.overlays && this.overlays.name;
    const g = this.game;
    return (n === 'gameover' || n === 'defeated') && !!(g && g.online && !g.ended);
  }

  /** The feed and the chat box stand over the overlay layer while the end panel can chat (`is-panel-chat`). */
  syncPanelChat() {
    const on = this.canChatOverPanel();
    if (on !== !!this.panelChat) {
      this.panelChat = on;
      this.root.classList.toggle('is-panel-chat', on);
      // the session ended (or the panel went) with the box open over a panel: it would be hidden and send nothing
      if (!on && this.chatOpen && this.overlays && this.overlays.open) this.closeChat();
    }
    return on;
  }

  /** Big centred announcement under the top bar. */
  /** The ending (hud-ending.js): letterbox bars and the result carved across the screen; `done` follows it. */
  showEnding(words, result, ms, done) {
    this.banner.hidden = true;
    this.arrival.el.hidden = true;
    if (this.taunt) this.taunt.hidden = true;
    return playEnding(this.root, words, result, ms, done);
  }

  /** My god or Titan has arrived: the arrival card, which takes the banner's place while it shows. */
  showArrival(def, opts) {
    let onFocus = opts && typeof opts.onFocus === 'function' ? opts.onFocus : null;
    if (!onFocus && opts && Number.isInteger(opts.id) && !opts.foe && !Number.isFinite(opts.wave)) {
      const uid = opts.id;
      onFocus = () => {
        const u = this.vs && this.vs.entities && this.vs.entities.get(uid);
        if (!u) return;
        if (this.game.selection) this.game.selection.set([u.id]);
        const cam = this.game.renderer && this.game.renderer.camera;
        if (cam && typeof cam.centerOn === 'function') cam.centerOn(u.ix ?? u.x, u.iy ?? u.y);
      };
    } else if (!onFocus && opts && opts.at && Number.isFinite(opts.at.x) && Number.isFinite(opts.at.y)) {
      const at = opts.at;
      onFocus = () => {
        const cam = this.game.renderer && this.game.renderer.camera;
        if (cam && typeof cam.centerOn === 'function') cam.centerOn(at.x, at.y);
      };
    }
    const ok = this.arrival.show(def, { ...(opts || {}), onFocus });
    if (ok && this.momentum) this.momentum.hide();
    return this.takeBanner(ok);
  }

  /** My settlement reached `tier`: the same card, with the tier's name and what it opens. */
  showAge(tier) {
    const me = this.vs && this.vs.me;
    const ok = this.arrival.showSpec(ageSpec(tier, me && me.pantheon), { onFocus: () => this.focusTownCenter() });
    if (ok && this.momentum) this.momentum.hide();
    return this.takeBanner(ok);
  }

  /** A major God Power (Town Strike or City Cataclysm) has been unleashed. */
  showPower(pw, opts) {
    let onFocus = opts && typeof opts.onFocus === 'function' ? opts.onFocus : null;
    if (!onFocus && opts && opts.at && Number.isFinite(opts.at.x) && Number.isFinite(opts.at.y)) {
      const at = opts.at;
      onFocus = () => {
        const cam = this.game.renderer && this.game.renderer.camera;
        if (cam && typeof cam.centerOn === 'function') cam.centerOn(at.x, at.y);
      };
    }
    const ok = this.arrival.showSpec(powerSpec(pw, opts), { onFocus });
    if (ok && this.momentum) this.momentum.hide();
    return this.takeBanner(ok);
  }

  takeBanner(shown) {
    if (!shown) return false;
    clearTimeout(this.bannerTimer);
    this.banner.classList.remove('is-on');
    this.banner.hidden = true;
    return true;
  }

  showBanner(text, kind = 'info') {
    this.banner.textContent = text;
    this.banner.className = `hud-banner is-${kind}`;
    this.banner.hidden = false;
    void this.banner.offsetWidth;
    this.banner.classList.add('is-on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      this.banner.classList.remove('is-on');
      this.bannerTimer = setTimeout(() => (this.banner.hidden = true), 500);
    }, BANNER_MS);
  }

  // ---------------------------------------------------------------- chat

  /** Whether the local player has a teammate to talk to (else every line goes to everyone). */
  canChatAllies() {
    return hasAllies(this.vs.setup, this.vs.myIndex);
  }

  /** Open the chat box, to everyone or ({ allies: true }) to the allies when I have any. */
  openChat({ allies = false } = {}) {
    if (this.chatOpen) return;
    this.syncPanelChat();
    this.chatOpen = true;
    this.chatBox.hidden = false;
    this.chatLog.hidden = false;
    this.renderChatLog();
    this.msgs.classList.add('is-chatting');
    this.chatInput.value = '';
    this.chatSent.reset();
    this.setChatAllies(allies);
    this.chatInput.focus({ preventScroll: true });
    // On a narrow screen the quick chat buttons wrap to more lines: keep the history just above the box.
    const h = this.chatBox.offsetHeight;
    if (h > 0 && this.chatLog.style) this.chatLog.style.bottom = `calc(var(--hb) + 0.55em + ${h + 8}px)`;
  }

  /** Point the chat box's switch at the allies (true) or everyone; without teammates it stays on everyone. */
  setChatAllies(on) {
    const can = this.canChatAllies();
    this.chatAllies = !!on && can;
    this.chatTo.disabled = !can;
    this.chatTo.title = can ? 'Who reads it: click or Tab to switch (Shift+Enter sends to allies, "/t " too)' : 'You have no allies in this game';
    this.showChatTarget();
  }

  /** The switch's words and the box's colour follow where the line would go, a typed "/t " included. */
  showChatTarget() {
    const { team } = chatTarget(this.chatInput.value, { allies: this.chatAllies, canAllies: this.canChatAllies() });
    this.chatTo.textContent = team ? 'To allies:' : 'To all:';
    this.chatBox.classList.toggle('is-team', team);
    this.chatInput.placeholder = team
      ? 'Message your allies — Enter to send, Esc to cancel'
      : 'Message all players — Enter to send, Esc to cancel';
  }

  /** Send what the box holds, to the allies or everyone (chatTarget: a "/t " or "/all " prefix wins). */
  sendChatLine(game, { allies = this.chatAllies } = {}) {
    if (chatCommand(this.chatInput.value) === 'help') {
      this.chatSent.add(this.chatInput.value);
      for (const text of CHAT_HELP) this.chat({ system: true, text });
      return;
    }
    const { text: typed, team, refused } = chatTarget(this.chatInput.value, { allies, canAllies: this.canChatAllies() });
    if (refused) return this.message('You have no allies in this game: the line was not sent.', 'system');
    const text = expandQuick(typed);
    if (!text) return;
    this.chatSent.add(this.chatInput.value);
    if (team) game.sendChat(text, { team: true });
    else game.sendChat(text);
  }

  /** Is player `i` muted from the player list? */
  isMuted(i) {
    return Number.isInteger(i) && this.muted.has(i);
  }

  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    this.chatBox.hidden = true;
    this.chatLog.hidden = true;
    this.msgs.classList.remove('is-chatting');
    this.chatInput.blur();
  }

  setMapMismatch(on) {
    this.mismatch.hidden = !on;
  }

  /** Name of an entity for messages. */
  nameOf(e) {
    return nameOf(e);
  }

  dispose() {
    clearTimeout(this.errorTimer);
    clearTimeout(this.bannerTimer);
    clearTimeout(this.dangerTimer);
    this.arrival.cleanup();
    this.momentum.cleanup();
    this.dialogue.cleanup();
    this.boonBar.dispose();
    clearTimeout(this.tauntTimer);
    for (const line of this.msgs.children) clearTimeout(line._timer);
    if (this._layoutRO) this._layoutRO.disconnect();
    this.cardView.dispose();
    this.groupBar.dispose();
    this.minimap.dispose();
    this.marksLayer.dispose();
    if (this.guidePointer) this.guidePointer.dispose();
    if (this.tutorial) this.tutorial.dispose();
    if (this.missionView) this.missionView.dispose();
    this.hideTips();
    this.hintTimer.dispose();
    this.hints.dispose();
    this.overlays.hide();
    for (const off of this.offs.splice(0)) off();
    this.root.textContent = '';
    this.root.classList.remove('hud');
    this.root.classList.remove('is-panel-chat');
    this.root.classList.remove('is-replay');
  }
}
