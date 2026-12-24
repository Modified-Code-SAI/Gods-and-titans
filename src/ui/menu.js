// Main menu, lobby, join, how-to-play and settings screens (DESIGN 9), drawn
// as an HTML overlay in #menu-root over an animated night-sky backdrop.
//
//   const menu = createMenu({ root, onStart, onIntro, onLoad, onReplay })   // onStart(launch) when a lobby starts; onIntro(screen) replays the intro film and lands on that screen;
//                                                                           // onLoad(slot) carries on a saved game (DESIGN 9.4); onReplay(id | record) watches a replay (9.5)
//   showMenu(screen = 'title')  /  hideMenu()
//
// launch = { role: 'host'|'client', setup, myIndex, conns | conn, lobby }.
// Lobbies come from src/net/lobby.js (DESIGN 7), or from ./menu-mock.js when
// the URL has ?mockLobby=1. ?transport=local swaps PeerJS for BroadcastChannel.
import { HANDICAPS, GAME_TITLE, GAME_SUBTITLE, GAME_VERSION, PLAYER_COLORS, MAP_SIZES, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, PEACE_LENGTHS, PEACE_NAME, SURVIVAL_NAME, SURVIVAL_FIRST_WAVE, SURVIVAL_INTERVAL, SURVIVAL_BOSS_EVERY, SACRED_NAME } from '../config.js';
import { PANTHEON_LIST } from '../data/index.js';
import { LANDSCAPE_CHOICES, landscapeInfo } from '../data/landscapes.js';
import { STYLE_CHOICES, styleChoice, styleChoiceInfo } from '../data/ai-styles.js';
import { getSettings, saveSettings, onSettingsChange, restoreDefaults } from '../settings.js';
import { TIME_OF_DAY_OPTIONS, timeOfDayNote } from './time-of-day-options.js';
import { GAME_SPEED_OPTIONS, UI_SCALE_OPTIONS, TEAM_COLOR_OPTIONS, CARD_KEY_OPTIONS, QUALITY_OPTIONS, SCREEN_SHAKE_OPTIONS, SCROLL_SPEED_OPTIONS, FRAME_CAP_OPTIONS, optionNote } from './speed-options.js';
import { buildKeyPanel } from './key-panel.js';
import { sfx } from '../audio/sfx.js';
import { playTitleMusic, previewMusic, PREVIEW_MOODS } from '../audio/audio.js';
import { h, setChildren, copyText } from './menu-dom.js';
import { createMenuBackdrop } from './menu-fx.js';
import { createLiveBackdrop, liveWanted } from './menu-live.js';
import { titleMoodFor } from '../intro/title-moods.js';
import { openPantheonPicker, pantheonLabel, pantheonEmblem, summaryFor, masteryStrip } from './menu-pantheons.js';
import { howToPages } from './menu-howto.js';
import { NEWS, hasUnreadNews, unreadNews, markNewsSeen } from '../data/whats-new.js';
import { MapPreview } from './map-preview.js';
import { renderCareerContent } from './menu-career.js';
import { renderReplays } from './menu-replays.js';
import { getCareer, markSeen, hasBeatenComputer, recordCampaign, recordProgression } from '../game/career.js';
import { loadSkirmish, launchFrom, skirmishLabel } from '../game/rematch.js';
import { AUTO_SLOT, listSaves, deleteSave, saveTitle, saveLine } from '../game/save-store.js';
import { dailyStatus, dailyLabel, dailyLaunch } from '../game/daily.js';
import { tutorialSetup } from '../sim/tutorial.js';
import { campaignSetup } from '../sim/campaign.js';
import { campaignScreen as buildCampaignScreen } from './menu-campaign.js';
import { CHAPTERS, MISSIONS, MISSION_BY_ID, chapterOf } from '../data/campaign.js';
import { nextToPlay, wonCount, chaptersDone } from '../game/campaign-progress.js';
import { getProgression, activeCampaignBoons, canPurchaseUpgrade, totalStars } from '../game/progression.js';
import { readyBountyCount } from '../game/bounties.js';
import { WAR_COUNCIL_UPGRADES, TRIAL_MILESTONES, ASCENSION_MUTATORS, ASCENSION_MUTATOR_BY_ID, commanderRank, pantheonMastery } from '../data/progression.js';
import { medalLabel } from '../data/medals.js';
import { ALERT_OPTIONS, TAB_ALERT_OPTIONS, alertNote, tabAlertNote } from './alert-options.js';
import { chooseTabAlerts, notificationState } from './tab-attention.js';
import { browserSpeech } from '../intro/narrator.js';
import * as M from './menu-model.js';
import { saveTicket, readTicket, clearTicket, seekGame } from '../net/rejoin-ticket.js';
import { displayColor } from '../team-colors.js';

let instance = null;

/** Show the menu (after a match, or from anywhere). */
export function showMenu(screen = 'title', opts = {}) {
  if (instance) instance.show(screen, opts);
}

/** Hide the menu (the game is taking over the screen). */
export function hideMenu() {
  if (instance) instance.hide();
}

/** 'fifth' for 5 (the boss rhythm of the Trial of the Titans), else '5th'. */
/** The tab shown last on each tabbed screen (this visit only): the screen opens on it again. */
const lastTab = { settings: 'general', howto: 'basics' };

/**
 * A screen's pages behind a tab bar (Settings, How to Play): [id, label, fields] each; only the chosen page shows,
 * the others stay in the screen hidden. `memo` names the screen whose last tab is remembered.
 */
export function settingsPages(list, memo = 'settings') {
  const buttons = [];
  const pages = [];
  if (!list.some(([id]) => id === lastTab[memo])) lastTab[memo] = list[0][0];
  const pick = (id, moveFocus = false) => {
    lastTab[memo] = id;
    for (const b of buttons) {
      const on = b.dataset.id === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      if (on && moveFocus && typeof b.focus === 'function') b.focus();
    }
    for (const pg of pages) pg.hidden = pg.dataset.id !== id;
  };
  for (let i = 0; i < list.length; i++) {
    const [id, label, fields] = list[i];
    const tabId = `mw-stab-${memo}-${id}`;
    const panelId = `mw-spage-${memo}-${id}`;
    const b = h('button.mw-stab', {
      id: tabId,
      type: 'button',
      role: 'tab',
      'aria-controls': panelId,
      onclick: () => {
        if (lastTab[memo] !== id) sfx.play('click');
        pick(id);
      },
      onkeydown: (e) => {
        let next = -1;
        if (e.key === 'ArrowRight') next = (i + 1) % list.length;
        else if (e.key === 'ArrowLeft') next = (i - 1 + list.length) % list.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = list.length - 1;
        if (next >= 0) {
          e.preventDefault();
          sfx.play('click');
          pick(list[next][0], true);
        }
      },
    }, label);
    b.dataset.id = id;
    buttons.push(b);
    const pg = h('div.mw-spage', { id: panelId, role: 'tabpanel', 'aria-labelledby': tabId }, ...fields.filter(Boolean));
    pg.dataset.id = id;
    pages.push(pg);
  }
  const tabs = h('div.mw-stabs', { role: 'tablist' }, ...buttons);
  pick(lastTab[memo]);
  return { tabs, pages, pick };
}

function ordinal(n) {
  return ({ 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 10: 'tenth' })[n] || `${n}th`;
}

/** m:ss for whole seconds. */
function clockText(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function urlParams() {
  try {
    return new URLSearchParams(globalThis.location ? location.search : '');
  } catch {
    return new URLSearchParams('');
  }
}

/** Remove a query parameter from the address bar without reloading. */
function dropUrlParam(name) {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    history.replaceState(history.state, '', url.toString());
  } catch {
    // ignore
  }
}

const unsubAll = (list) => {
  for (const off of list.splice(0)) {
    try {
      if (typeof off === 'function') off();
    } catch {
      // ignore
    }
  }
};

function closeLobby(lobby) {
  if (!lobby) return;
  try {
    if (typeof lobby.close === 'function') lobby.close();
    else if (typeof lobby.leave === 'function') lobby.leave();
    else if (typeof lobby.destroy === 'function') lobby.destroy();
  } catch (err) {
    console.warn('[menu] closing the lobby failed', err);
  }
}

/**
 * Build the menu inside `root`.
 * @param {{ root: HTMLElement, onStart: (launch: object) => void, onIntro?: (screen: 'title'|'settings') => void, onLoad?: (slot: string) => Promise<void> }} opts
 */
export function createMenu({ root, onStart, onIntro = null, onLoad = null, onReplay = null, hidden = false, notice = null }) {
  const params = urlParams();
  const useMock = params.get('mockLobby') === '1';
  const tOverride = params.get('transport');
  const onlineTransport = tOverride === 'local' || tOverride === 'peer' ? tOverride : 'peer';
  let lobbyModule = null;

  root.classList.add('mw-root');
  setChildren(root);
  const sky = h('div.mw-sky', { 'aria-hidden': 'true' });
  const screenLayer = h('div.mw-screens');
  const toasts = h('div.mw-toasts', { role: 'status', 'aria-live': 'polite' });
  root.append(sky, h('div.mw-vignette', { 'aria-hidden': 'true' }), screenLayer, toasts);
  const backdrop = createMenuBackdrop(sky);
  // The village live in 3D over the painted sky (menu-live.js), where the player and the machine allow it.
  const search = typeof location !== 'undefined' ? location.search : '';
  const liveOk = liveWanted({ search, webdriver: typeof navigator !== 'undefined' && !!navigator.webdriver });
  const liveForced = new URLSearchParams(search).get('livemenu') === '1';
  const REALM_KEY = 'mythicwar-realm';
  const pickInitialRealm = () => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(REALM_KEY) : null;
      if (saved && PANTHEON_LIST.some((p) => p.id === saved)) return saved;
    } catch { /* ignore */ }
    const pxp = (getProgression() && getProgression().pantheonXp) || {};
    let bestId = 'greek';
    let bestXp = 0;
    for (const p of PANTHEON_LIST) {
      const xp = pxp[p.id] || 0;
      if (xp > bestXp) { bestXp = xp; bestId = p.id; }
    }
    return bestId;
  };
  let showcaseRealm = pickInitialRealm();
  let realmMusicOn = false;
  const live = createLiveBackdrop(sky, { quality: () => getSettings().quality, enabled: () => liveOk && getSettings().liveMenu !== false, allowSoftware: liveForced, pantheon: () => showcaseRealm,
    // behind the live picture the painted sky need not animate; toggle .has-live so the title transitions to an editorial rail
    onLive: (on) => {
      root.classList.toggle('has-live', !!on);
      if (on) backdrop.stop();
      else if (!root.hidden) backdrop.start();
    } });
  const setShowcaseRealm = (id) => {
    if (!PANTHEON_LIST.some((p) => p.id === id)) return showcaseRealm;
    showcaseRealm = id;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(REALM_KEY, showcaseRealm); } catch { /* ignore */ }
    sfx.play('select');
    if (realmMusicOn) previewMusic(showcaseRealm, 0.28);
    if (live.running || live.shown) {
      live.stop();
      live.start();
    }
    return showcaseRealm;
  };
  const cycleShowcaseRealm = (step = 1) => {
    const idx = PANTHEON_LIST.findIndex((p) => p.id === showcaseRealm);
    const n = PANTHEON_LIST.length;
    return setShowcaseRealm(PANTHEON_LIST[((idx < 0 ? 0 : idx) + step + n) % n].id);
  };
  onSettingsChange((st, changed) => {
    if (root.hidden) return;
    if (changed.includes('quality') && live.running) {
      live.stop();
      live.start();
    } else if (changed.includes('liveMenu')) live.refresh();
  });

  let current = null; // { name, cleanup, onEscape }
  let launchedLobby = null; // lobby of the running match; closed when the menu returns
  let titleNotice = notice || null; // persistent warning shown on the title and Join screens (menu.setNotice)

  /** Styled, keyboard- and gamepad-friendly confirmation modal (replaces native window.confirm). */
  function confirmModal({ title, text, confirmLabel = 'Confirm', danger = false, onConfirm }) {
    const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected !== false) {
        try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
      }
    };
    const cancelBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: close }, 'Cancel');
    const okBtn = h('button.mw-btn', { type: 'button', class: danger ? 'mw-btn--danger' : 'mw-btn--primary', onclick: () => {
      close();
      onConfirm();
    } }, confirmLabel);
    const onKey = (e) => {
      if (overlay.isConnected === false) {
        document.removeEventListener('keydown', onKey, true);
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        const target = active === cancelBtn ? okBtn : cancelBtn;
        target.focus({ preventScroll: true });
      }
    };
    const overlay = h('div.mw-overlay', { onclick: (e) => { if (e.target === overlay) close(); } },
      h('div.mw-modal.mw-panel.mw-confirm-modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2.mw-h2', title),
        h('p.mw-confirm-text', text),
        h('div.mw-confirm-actions', cancelBtn, okBtn),
      ));
    root.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => { if (!closed) cancelBtn.focus({ preventScroll: true }); });
  }

  // Button clicks get a soft click sound (delegated).
  root.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (b && !b.disabled && !b.classList.contains('mw-silent')) sfx.play('click');
  });
  // Moving onto a button gets a faint tick (once per button entered; not on touch, not on disabled ones).
  let hovered = null;
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const b = e.target.closest && e.target.closest('button');
    if (b === hovered) return;
    hovered = b;
    if (b && !b.disabled && !b.classList.contains('mw-silent')) sfx.play('hover');
  });
  document.addEventListener('keydown', (e) => {
    if (root.hidden || e.key !== 'Escape' || e.repeat || !current || !current.onEscape) return;
    if (root.querySelector('.mw-overlay, .mw-popover')) return;
    e.preventDefault();
    // In the lobby, Esc in a text box (chat) or a dropdown only leaves that control, as in the game.
    const t = e.target;
    if (current.name === 'lobby' && t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
      t.blur();
      return;
    }
    current.onEscape();
  });

  function loadLobby() {
    if (!lobbyModule) {
      lobbyModule = (useMock ? import('./menu-mock.js') : import('../net/lobby.js')).catch((err) => {
        lobbyModule = null;
        console.error('[menu] lobby module failed to load', err);
        throw new Error('The multiplayer module could not be loaded. Please reload the page.');
      });
    }
    return lobbyModule;
  }

  function toast(text, kind = 'error', ms = 6000) {
    const el = h('div.mw-toast', { class: `is-${kind}` }, h('span.mw-toast-icon', kind === 'error' ? '⚠' : '✦'), h('span', text));
    toasts.appendChild(el);
    if (kind === 'error') sfx.play('error');
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 300);
    }, ms);
  }

  function busy(text, onCancel) {
    const el = h('div.mw-overlay.mw-busy',
      h('div.mw-busy-box.mw-panel',
        h('div.mw-spinner', { 'aria-hidden': 'true' }),
        h('div.mw-busy-text', text),
        onCancel ? h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => {
          el.remove();
          onCancel();
        } }, 'Cancel') : null,
      ));
    root.appendChild(el);
    return () => el.remove();
  }

  let focusTimer = null;

  function go(name, opts = {}) {
    if (focusTimer) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
    if (current && current.cleanup) {
      try {
        current.cleanup();
      } catch (err) {
        console.warn('[menu] screen cleanup failed', err);
      }
    }
    root.querySelectorAll('.mw-overlay, .mw-popover').forEach((el) => el.remove());
    const build = SCREENS[name] || SCREENS.title;
    const screen = build(opts);
    current = { name, opts, ...screen };
    // Each screen sits in its own scroller so tall content scrolls on small windows.
    setChildren(screenLayer, h('div.mw-screen', screen.el));
    root.dataset.screen = name;
    if (name !== 'settings') {
      if (name !== 'title') realmMusicOn = false;
      if (!realmMusicOn) playTitleMusic(); // the menu's own score (a no-op while it already plays; Settings may be auditioning another)
    }
    // the full sky show on the title; a quieter one behind panels full of controls
    backdrop.setMode(name === 'title' ? 'full' : 'calm');
    live.setMode(name === 'title' ? 'full' : 'calm');
    if (screen.focus) {
      const target = screen.focus;
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (target.isConnected !== false && target.focus) target.focus({ preventScroll: true });
      }, 60);
    }
  }

  // ------------------------------------------------------------ actions

  /**
   * Play vs AI: a lobby of one player against one computer player on a small map. `opts` may set the AI's
   * difficulty and the player's pantheon (the guided first match's Play vs AI (Easy) sets both).
   */
  async function playVsAI(opts = {}) {
    const done = busy('Preparing the battlefield…');
    try {
      const mod = await loadLobby();
      const name = getSettings().name;
      // A first game is against an Easy AI; once the career has a win against the computer, Normal (DESIGN 9).
      const difficulty = M.DIFFICULTIES.includes(opts.difficulty) ? opts.difficulty : M.defaultAiDifficulty(hasBeatenComputer());
      const lobby = await mod.LobbyHost.create({ transport: 'none', name, aiDifficulty: difficulty });
      // Co-op preset, trimmed to one human against one AI on a small map.
      const safe = (fn) => {
        try {
          fn();
        } catch (err) {
          console.warn('[menu] lobby setup step failed', err);
        }
      };
      safe(() => lobby.applyPreset('coop'));
      const slots = lobby.state?.slots || [];
      const me = Math.max(0, slots.findIndex((s) => s && s.kind === 'host'));
      let aiPlaced = false;
      slots.forEach((s, i) => {
        if (i === me) return;
        if (!aiPlaced) {
          aiPlaced = true;
          safe(() => lobby.setSlot(i, { kind: 'ai', difficulty, team: 2 }));
        } else safe(() => lobby.setSlot(i, { kind: 'closed' }));
      });
      // A first game: Greek, as in the lesson, until a win against the computer; then Random (DESIGN 9).
      const pantheon = opts.pantheon || M.defaultPantheon(hasBeatenComputer());
      if (pantheon !== 'random') safe(() => lobby.setSlot(me, { pantheon }));
      safe(() => lobby.setMapSize('small'));
      done();
      go('lobby', { lobby, role: 'host', transport: 'none' });
    } catch (err) {
      done();
      toast(err?.message || 'Could not create the game.');
    }
  }

  /** The guided first match (DESIGN 9.2): a fixed solo setup, no lobby. */
  function startTutorial() {
    try {
      sfx.play('horn');
      onStart({ role: 'host', setup: tutorialSetup({ name: getSettings().name, version: GAME_VERSION }), myIndex: 0, conns: new Map(), lobby: null });
    } catch (err) {
      toast(err?.message || 'Could not start the lesson.');
    }
  }

  /** A campaign mission (DESIGN 5.16): a fixed solo setup from its data, with War Council boons, Mastery perks & difficulty. */
  function startMission(id, opts = {}) {
    try {
      const prog = getProgression();
      const difficulty = (opts && opts.difficulty) || prog.preferredDiff || 'normal';
      const mission = MISSION_BY_ID[id];
      const heroPantheon = mission && mission.players && mission.players[0] ? mission.players[0].pantheon : null;
      const boons = activeCampaignBoons(prog, heroPantheon);
      sfx.play('horn');
      onStart({ role: 'host', setup: campaignSetup(id, { name: getSettings().name, version: GAME_VERSION, difficulty, boons }), myIndex: 0, conns: new Map(), lobby: null });
    } catch (err) {
      toast(err?.message || 'Could not start the mission.');
    }
  }

  // Online needs the network: offline, the buttons say so (and change back when it returns) instead of trying.
  const peerOffline = () => onlineTransport === 'peer' && M.isOffline();
  let onlineSubs = []; // [element, its online text]
  const syncOnlineSubs = () => {
    onlineSubs = onlineSubs.filter(([el]) => el.isConnected !== false);
    for (const [el, text] of onlineSubs) el.textContent = peerOffline() ? M.OFFLINE_SUB : text;
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', syncOnlineSubs);
    window.addEventListener('offline', syncOnlineSubs);
  }

  async function hostOnline() {
    if (peerOffline()) return toast(M.OFFLINE_NOTE);
    let cancelled = false;
    const done = busy('Opening a room on the network…', () => (cancelled = true));
    try {
      const mod = await loadLobby();
      const lobby = await mod.LobbyHost.create({ transport: onlineTransport, name: getSettings().name });
      done();
      if (cancelled) return closeLobby(lobby);
      go('lobby', { lobby, role: 'host', transport: onlineTransport });
    } catch (err) {
      done();
      if (!cancelled) toast(err?.message || 'Could not open an online room.');
    }
  }

  // ------------------------------------------------------------ screens

  const SCREENS = {
    title: titleScreen,
    lobby: lobbyScreen,
    join: joinScreen,
    howto: howToScreen,
    news: newsScreen,
    career: careerScreen,
    campaign: (opts) => buildCampaignScreen({ go, onBegin: startMission, mission: opts.mission || null, tab: opts.tab || 'map' }),
    warcouncil: (opts) => buildCampaignScreen({ go, onBegin: startMission, mission: opts.mission || null, tab: opts.tab || 'council' }),
    bounties: (opts) => buildCampaignScreen({ go, onBegin: startMission, mission: opts.mission || null, tab: 'bounties' }),
    settings: settingsScreen,
    load: loadScreen,
    rejoin: rejoinScreen,
    rematch: rematchScreen,
    // Straight into a Play vs AI lobby (the guided first match's game-over screen): the title shows while it is made.
    skirmish: (opts) => {
      const screen = titleScreen();
      playVsAI(opts);
      return screen;
    },
  };

  /** Carry on a saved game: the slot is read and the match starts; a failure is said in a toast. */
  async function loadSlot(slot) {
    if (!onLoad) return;
    const done = busy('Loading the saved game…');
    try {
      sfx.play('horn');
      await onLoad(slot);
    } catch (err) {
      toast(err?.message || 'The saved game could not be loaded.');
    } finally {
      done();
    }
  }

  function titleScreen() {
    const counts = {
      gods: PANTHEON_LIST.reduce((n, p) => n + p.gods.length, 0),
      creatures: PANTHEON_LIST.reduce((n, p) => n + p.creatures.length, 0),
    };
    const mainBtn = (label, sub, onclick, extra = '') => h('button.mw-btn.mw-btn--menu', { type: 'button', class: extra, onclick },
      h('span.mw-orn.is-l', { 'aria-hidden': 'true' }, '◆'),
      h('span.mw-btn-label', label), h('span.mw-btn-sub', sub),
      h('span.mw-orn.is-r', { 'aria-hidden': 'true' }, '◆'));
    const onlineBtn = (label, sub, onclick) => {
      const b = mainBtn(label, sub, onclick, 'mw-online-btn');
      const subEl = b.querySelector ? b.querySelector('.mw-btn-sub') : null;
      if (subEl) onlineSubs.push([subEl, sub]);
      if (subEl && peerOffline()) subEl.textContent = M.OFFLINE_SUB;
      return b;
    };
    const playBtn = mainBtn('Play vs AI', 'Solo or co-op skirmish', () => playVsAI(), 'mw-btn--primary');
    // Quick Match: the last game against the computer again, in one click (src/game/rematch.js). Shown once the lobby
    // module has read it back; none on a first visit.
    const quickSub = h('span.mw-btn-sub', '');
    const quickBtn = h('button.mw-btn.mw-btn--menu.mw-quick-btn', { type: 'button', hidden: true, onclick: () => quickMatch() },
      h('span.mw-orn.is-l', { 'aria-hidden': 'true' }, '◆'),
      h('span.mw-btn-label', 'Quick Match'), quickSub,
      h('span.mw-orn.is-r', { 'aria-hidden': 'true' }, '◆'));
    // Continue: the newest saved game (the autosave or a slot), in one click. Load Game lists them all.
    const saves = onLoad ? listSaves() : [];
    const continueBtn = saves.length ? mainBtn('Continue', saveLine(saves[0]), () => loadSlot(saves[0].slot), 'mw-continue-btn') : null;
    // Rejoin: an online game this browser dropped out of (a lost link, a reloaded page) while an AI holds its seat.
    const ticket = readTicket();
    const rejoinBtn = ticket ? mainBtn('Rejoin Online Game', `Room ${ticket.roomCode} · ${ticket.name}`, () => go('rejoin'), 'mw-rejoin-btn') : null;
    let quick = null;
    let nav = null;
    loadLobby().then((mod) => {
      if (typeof mod.sanitizeLobbyState !== 'function') return; // the mock lobby keeps no games
      quick = loadSkirmish(mod);
      if (!quick) return;
      quickSub.textContent = `Again · ${skirmishLabel(quick)}`;
      quickBtn.hidden = false;
      nav.classList.add('has-quick'); // pairs Quick Match with the Daily Challenge (style.css)
    }).catch(() => {});
    async function quickMatch() {
      if (!quick) return;
      try {
        const launch = launchFrom(await loadLobby(), quick, getSettings().name);
        if (!launch) throw new Error('That game can no longer start. Set it up again with Play vs AI.');
        sfx.play('horn');
        onStart(launch);
      } catch (err) {
        toast(err?.message || 'Could not start the game.');
      }
    }
    const career = getCareer();
    const newcomer = !career.games && !career.best.medal;
    const newCount = career.unseen.length;
    // The daily challenge (src/game/daily.js, DESIGN 9.3): the same seeded game for everyone today, today's best and the streak.
    const daily = dailyStatus();
    const dailyFavorBonus = 70 + Math.min(100, Math.max(0, daily.streak || 0) * 15);
    const dailySub = [dailyLabel(daily.challenge)];
    if (daily.today && daily.today.won) dailySub.push(`✓ ${daily.today.best.toLocaleString('en-US')}`);
    else if (daily.today) dailySub.push(`Best ${daily.today.best.toLocaleString('en-US')}`);
    else dailySub.push(`+${dailyFavorBonus} ✨`);
    const dailyBtn = mainBtn('Daily Challenge', dailySub.join(' · '), playDaily, 'mw-daily-btn');
    dailyBtn.title = `${daily.challenge.twist.name}: ${daily.challenge.twist.desc}\nReward: +${dailyFavorBonus} Favor · +100 XP`;
    if (daily.streak > 0) {
      dailyBtn.appendChild(h('span.mw-new-badge.mw-start-badge.mw-streak-badge', {
        title: daily.playedToday ? `${daily.streak}-day streak` : `Play today to keep ${daily.streak}-day streak`,
      }, `🔥 ${daily.streak}`));
    } else if (!daily.playedToday && !newcomer) dailyBtn.appendChild(h('span.mw-new-badge.mw-start-badge', 'Today'));
    async function playDaily() {
      try {
        const launch = dailyLaunch(await import('../net/lobby.js'), daily.challenge.day, getSettings().name); // the real lobby: it builds the setup
        sfx.play('horn');
        onStart(launch);
      } catch (err) {
        toast(err?.message || 'Could not start the daily challenge.');
      }
    }
    // A guided first match; a player who has never finished a game or the lesson is pointed at it.
    const learnBtn = mainBtn('Learn to Play', career.best.medal ? `Guided · your best: ${medalLabel(career.best.medal)}` : 'Guided tutorial · 5 min', startTutorial, 'mw-learn-btn');
    if (newcomer) learnBtn.appendChild(h('span.mw-new-badge.mw-start-badge', 'New? Start here'));
    // The chapter being played: the one of the next mission to play.
    const totalWon = wonCount();
    const chapter = chapterOf(nextToPlay());
    const won = wonCount(undefined, chapter.id);
    const total = chapter.missions.length;
    const campaignSub = totalWon
      ? `${chapter.chapter}: ${chapter.title} · ${won ? `${won}/${total}` : `${totalWon}/${MISSIONS.length}`}`
      : `${CHAPTERS.length} chapters · ${MISSIONS.length} missions`;
    const campaignBtn = mainBtn('Campaign', campaignSub, () => go('campaign'), 'mw-campaign-btn');
    const prog = getProgression();
    const cmdRank = commanderRank(prog.xp);
    const starsTotal = totalStars(prog);
    const readyUps = WAR_COUNCIL_UPGRADES.filter((u) => canPurchaseUpgrade(u.id, prog).ok).length;
    const readyContracts = readyBountyCount();
    const readyTotal = readyUps + readyContracts;
    const warRoomTarget = readyContracts > 0 && readyUps === 0 ? 'bounties' : 'warcouncil';
    const crestBar = h('button.mw-cmd-crest', {
      type: 'button',
      title: 'War Council — Upgrades, Bounties & Relics',
      onclick: () => go(warRoomTarget),
    },
    h('span.mw-cmd-lv', `Lv.${cmdRank.level}`),
    h('span.mw-cmd-title', cmdRank.title),
    h('span.mw-cmd-sep', '·'),
    h('span.mw-cmd-stat', `⭐ ${starsTotal}/150`),
    h('span.mw-cmd-sep', '·'),
    h('span.mw-cmd-stat.is-favor', `✨ ${prog.favor.toLocaleString('en-US')}`),
    readyContracts > 0
      ? h('span.mw-cmd-ready', `${readyContracts} claim`)
      : readyUps > 0
        ? h('span.mw-cmd-ready', `${readyUps} ready`)
        : null);
    const nameEl = h('strong', getSettings().name);
    const off = onSettingsChange((s) => (nameEl.textContent = s.name));
    const isTouchNotice = titleNotice && titleNotice.startsWith('Touch controls:');
    const showNewsDot = hasUnreadNews() && !newcomer;
    const realmIco = h('span.mw-realm-ico', { 'aria-hidden': 'true' });
    const realmName = h('b.mw-realm-name');
    const realmGod = h('span.mw-realm-god');
    const syncRealmPill = () => {
      const pan = PANTHEON_LIST.find((p) => p.id === showcaseRealm) || PANTHEON_LIST[0];
      const mood = titleMoodFor(pan.id);
      setChildren(realmIco, pantheonEmblem(pan.id));
      realmName.textContent = pan.name;
      const godName = pan.gods && pan.gods[0] ? pan.gods[0].name : '';
      realmGod.textContent = godName ? `${godName} · ${mood.label}` : mood.label;
    };
    syncRealmPill();
    const realmAudioBtn = h('button.mw-live-audio', {
      type: 'button',
      class: realmMusicOn ? 'is-playing' : '',
      'aria-pressed': realmMusicOn ? 'true' : 'false',
      title: 'Play this pantheon\'s signature musical theme on the title screen',
      'aria-label': 'Toggle pantheon title music',
      onclick: () => {
        realmMusicOn = !realmMusicOn;
        realmAudioBtn.classList.toggle('is-playing', realmMusicOn);
        realmAudioBtn.setAttribute('aria-pressed', realmMusicOn ? 'true' : 'false');
        if (realmMusicOn) previewMusic(showcaseRealm, 0.28);
        else playTitleMusic();
      },
    }, '🔊');
    const realmPrevBtn = h('button.mw-live-step', {
      type: 'button',
      title: 'Previous pantheon diorama',
      'aria-label': 'Previous pantheon diorama',
      onclick: () => {
        cycleShowcaseRealm(-1);
        syncRealmPill();
      },
    }, '❮');
    const realmPill = h('div.mw-live-dock',
      realmAudioBtn,
      realmPrevBtn,
      h('button.mw-live-realm', {
        type: 'button',
        title: 'Next pantheon diorama (drag open backdrop to orbit camera)',
        onclick: () => {
          cycleShowcaseRealm(1);
          syncRealmPill();
        },
      },
      realmIco,
      h('span.mw-realm-meta',
        h('small.mw-realm-kicker', 'Live Realm · Drag to Orbit'),
        h('span.mw-realm-line', realmName, h('span.mw-realm-sep', '·'), realmGod)),
      h('span.mw-realm-next', { 'aria-hidden': 'true' }, '❯')));
    const el = h('div.mw-title-screen',
      h('header.mw-hero',
        h('div.mw-crest', { 'aria-hidden': 'true' },
          PANTHEON_LIST.map((p, i) => h('span.mw-crest-emblem', { title: p.name, style: { '--i': String(i), '--n': String(PANTHEON_LIST.length) } }, pantheonEmblem(p.id))),
          h('span.mw-crest-core', '✦'),
        ),
        h('h1.mw-logo', { 'data-text': GAME_TITLE.toUpperCase() }, GAME_TITLE.toUpperCase()),
        h('div.mw-subtitle', h('span.mw-rule'), h('span', GAME_SUBTITLE), h('span.mw-rule')),
        h('p.mw-tagline', 'Raise a city of the faithful. Pray. Summon the gods. Unleash the titans.'),
        crestBar,
      ),
      nav = h('nav.mw-main-nav', { 'aria-label': 'Main menu', class: newcomer && !continueBtn ? 'is-newcomer' : '' },
        titleNotice ? h('p.mw-notice', { role: 'alert', class: isTouchNotice ? 'is-touch' : '' }, titleNotice) : null,
        rejoinBtn,
        continueBtn,
        playBtn,
        newcomer ? learnBtn : null,
        quickBtn,
        newcomer ? campaignBtn : dailyBtn,
        newcomer ? dailyBtn : learnBtn,
        newcomer ? null : campaignBtn,
        onlineBtn('Host Online Game', 'Invite friends with a room code', hostOnline),
        onlineBtn('Join Online Game', 'Enter a room code', () => go('join')),
        h('div.mw-nav-row',
          saves.length ? h('button.mw-btn.mw-btn--small', { type: 'button', onclick: () => go('load') }, 'Load Game') : null,
          h('button.mw-btn.mw-btn--small.mw-warcouncil-btn', { type: 'button', title: `Commander Lv. ${cmdRank.level} (${cmdRank.title}) · ${starsTotal}/150 ★ · ${prog.favor} Divine Favor`, onclick: () => go(warRoomTarget) }, '⚒️ War Council',
            readyTotal > 0 ? h('span.mw-new-badge', { title: `${readyUps} upgrade${readyUps === 1 ? '' : 's'} & ${readyContracts} contract${readyContracts === 1 ? '' : 's'} ready` }, String(readyTotal)) : null),
          h('button.mw-btn.mw-btn--small.mw-pantheons-btn', { type: 'button', onclick: () => openPantheonPicker({
            host: root,
            title: 'Pantheons',
            activeRealm: showcaseRealm,
            onShowcase: (id) => {
              setShowcaseRealm(id);
              syncRealmPill();
            },
          }) }, 'Pantheons'),
          h('button.mw-btn.mw-btn--small', { type: 'button', onclick: () => go('howto') }, 'How to Play'),
          h('button.mw-btn.mw-btn--small.mw-news-btn', { type: 'button', onclick: () => go('news') }, 'What\'s New',
            showNewsDot ? h('span.mw-news-dot', { title: 'An update you have not read yet', 'aria-label': 'new' }) : null),
          // The intro film again (it plays by itself only as the game opens).
          onIntro ? h('button.mw-btn.mw-btn--small.mw-silent.mw-intro-title', { type: 'button', title: 'Watch the intro film again, with its narration', onclick: () => onIntro('title') }, '▶ Intro Film') : null,
          h('button.mw-btn.mw-btn--small.mw-career-btn', { type: 'button', onclick: () => go('career') }, 'Career',
            newCount ? h('span.mw-new-badge', { title: `${newCount} new achievement${newCount === 1 ? '' : 's'}` }, String(newCount)) : null),
          h('button.mw-btn.mw-btn--small', { type: 'button', onclick: () => go('settings') }, 'Settings'),
        ),
      ),
      realmPill,
      h('footer.mw-title-foot',
        h('span.mw-foot-item', 'Playing as ', nameEl, ' · ', h('button.mw-link', { type: 'button', onclick: () => go('settings') }, 'change')),
        h('span.mw-foot-item.mw-foot-stats', `${PANTHEON_LIST.length} pantheons · ${counts.gods} gods · ${PANTHEON_LIST.length} titans · ${counts.creatures} mythical creatures`),
        h('span.mw-foot-item', `v${GAME_VERSION}`),
      ),
    );
    return { el, focus: rejoinBtn || continueBtn || playBtn, cleanup: off };
  }

  // ---------------------------------------------------------- load game

  function loadScreen() {
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
    const list = h('div.mw-save-list');
    function render() {
      const saves = listSaves();
      if (!saves.length) {
        setChildren(list, h('p.mw-hint', 'No saved games yet. Save a game against the computer from the in-game menu (F10).'));
        return;
      }
      setChildren(list, saves.map((info) => h('div.mw-save-row',
        h('div.mw-save-text',
          h('b', saveTitle(info)),
          h('span', saveLine(info))),
        h('button.mw-btn.mw-btn--primary.mw-btn--small', { type: 'button', onclick: () => loadSlot(info.slot) }, 'Load'),
        h('button.mw-btn.mw-btn--ghost.mw-btn--small', { type: 'button', title: 'Delete this saved game', onclick: () => {
          confirmModal({
            title: 'Delete Saved Game',
            text: `Delete ${info.slot === AUTO_SLOT ? 'the autosave' : `slot ${info.slot}`}? This cannot be undone.`,
            confirmLabel: 'Delete',
            danger: true,
            onConfirm: async () => {
              await deleteSave(info.slot);
              render();
            },
          });
        } }, 'Delete'),
      )));
    }
    render();
    const el = h('div.mw-center-screen',
      h('section.mw-panel.mw-load-panel',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', 'Load Game'), h('span.mw-head-spacer')),
        list,
        h('p.mw-hint', 'Saved locally in this browser · Autosaves every 3 min.')),
    );
    return { el, focus: backBtn, onEscape: () => go('title') };
  }

  // ---------------------------------------------------------- lobby

  /** The four god icons of a pantheon, or a hint for Random. */
  function godIcons(id) {
    const sum = summaryFor(id);
    if (!sum) return h('span.mw-pbtn-hint', 'Revealed when the battle begins');
    return sum.gods.map((g) => h('span', { title: g.name }, g.icon));
  }

  function lobbyScreen({ lobby, role, transport }) {
    const isHost = role === 'host';
    const online = transport !== 'none';
    const subs = [];
    let alive = true;
    let leaving = false;
    let leaveArmed = false; // host: first Leave / Esc asks, the second one closes the room
    let leaveTimer = 0;
    const st = () => lobby.state || { slots: [], mapSize: 'small', peace: 0, survival: false };
    const myIndex = () => {
      if (!isHost) return Number.isInteger(lobby.mySlot) ? lobby.mySlot : -1;
      const i = st().slots.findIndex((s) => s && s.kind === 'host');
      return i < 0 ? 0 : i;
    };
    const patchSlot = (i, p) => {
      try {
        if (isHost) lobby.setSlot(i, p);
        else if (i === myIndex()) lobby.setMine(p);
      } catch (err) {
        toast(err?.message || 'Could not change that.');
      }
    };
    const canEditPantheon = (i, s) => (i === myIndex()) || (isHost && s.kind === 'ai');
    // Before the first win against the computer, Easy is marked as suggested in a game against the computer.
    const suggested = !online && isHost && !hasBeatenComputer() ? 'easy' : null;
    const diffNote = h('p.mw-hint.mw-diff-note', { hidden: true });
    const canEditTeam = (i, s) => M.isFilled(s) && (isHost || i === myIndex());

    // ---- slot rows ----
    const rows = [];
    const rowSig = [];
    const slotList = h('div.mw-slots', { role: 'list' });
    for (let i = 0; i < M.SLOT_COUNT; i++) {
      const row = h('div.mw-slot', { role: 'listitem' });
      rows.push(row);
      rowSig.push('');
      slotList.appendChild(row);
    }

    let activePickerClose = null;
    subs.push(() => { if (activePickerClose) activePickerClose(); });
    function openColorPicker(i, anchor) {
      if (activePickerClose) activePickerClose();
      root.querySelectorAll('.mw-popover').forEach((p) => p.remove());
      const s = st().slots[i];
      const taken = M.blockedColors(st(), i, isHost);
      const pop = h('div.mw-popover', { role: 'menu' },
        PLAYER_COLORS.map((c, ci) => h('button.mw-color-opt', {
          type: 'button',
          class: [ci === s.color ? 'is-current' : '', taken.has(ci) ? 'is-taken' : ''].join(' '),
          style: { '--c': displayColor(c) },
          title: taken.has(ci) ? 'Taken by another player' : 'Choose this color',
          'aria-label': taken.has(ci) ? 'Color taken' : 'Choose this color',
          disabled: taken.has(ci),
          onclick: () => {
            patchSlot(i, { color: ci });
            close();
          },
        })),
      );
      const close = () => {
        if (activePickerClose === close) activePickerClose = null;
        pop.remove();
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', onKey, true);
      };
      const outside = (e) => {
        if (!pop.contains(e.target) && e.target !== anchor) close();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      };
      root.appendChild(pop);
      const r = anchor.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      pop.style.left = `${Math.max(8, r.left - rr.left)}px`;
      pop.style.top = `${r.bottom - rr.top + 6}px`;
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', onKey, true);
      activePickerClose = close;
    }

    function renderRow(i) {
      const state = st();
      const s = state.slots[i] || { kind: 'closed' };
      const me = myIndex();
      const sig = JSON.stringify([s, me, M.survivalMode(state)]); // the trial shows "Together" in the team column
      if (sig === rowSig[i]) return;
      rowSig[i] = sig;
      const row = rows[i];
      const filled = M.isFilled(s);
      row.className = `mw-slot is-${s.kind}${i === me ? ' is-me' : ''}`;
      row.style.setProperty('--c', M.slotColor(s));

      // color swatch
      const swatch = h('button.mw-swatch', {
        type: 'button',
        title: canEditPantheon(i, s) ? 'Change color' : 'Player color',
        'aria-label': `Player ${i + 1} color`,
        disabled: !filled || !canEditPantheon(i, s),
        onclick: (e) => openColorPicker(i, e.currentTarget),
      });

      // kind / name
      let who;
      if (isHost && i !== me && s.kind !== 'host') {
        const opts = M.slotKindOptions(s, i, { myIndex: me, online, suggested });
        const value = M.slotKindValue(s, i, me);
        who = h('select.mw-select.mw-select--who', {
          'aria-label': `Slot ${i + 1}`,
          onchange: (e) => {
            const p = M.kindPatch(e.target.value);
            if (!p) return;
            if (s.kind === 'human' && p.kind !== 'human' && typeof lobby.kick === 'function' && p.kind === 'open') {
              try {
                lobby.kick(i);
                return;
              } catch {
                // fall through to setSlot
              }
            }
            patchSlot(i, p);
          },
        }, opts.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
        who.value = value;
      } else {
        const label = i === me ? `${s.name || getSettings().name}` : M.slotName(s);
        const tag = s.kind === 'host' && i !== me ? 'Host' : i === me ? 'You' : s.kind === 'ai' ? 'AI' : null;
        who = h('div.mw-who', h('span.mw-who-name', label), tag ? h('span.mw-tag', tag) : null);
      }
      // a computer player's play style (DESIGN 10): the host cycles it, everyone sees it
      if (s.kind === 'ai') {
        const choice = styleChoice(s.style);
        const info = styleChoiceInfo(choice);
        const tip = `AI Style — ${info.name}: ${info.blurb}`;
        const chip = isHost
          ? h('button.mw-style-chip', {
            type: 'button',
            title: `${tip} (Click to change)`,
            'aria-label': `Play style for slot ${i + 1}: ${info.name}`,
            onclick: () => patchSlot(i, { style: STYLE_CHOICES[(STYLE_CHOICES.indexOf(choice) + 1) % STYLE_CHOICES.length] }),
          }, h('span', { 'aria-hidden': 'true' }, info.icon), h('span.mw-style-lbl', info.name))
          : h('span.mw-style-chip.is-static', { title: tip, 'aria-label': `Play style: ${info.name}` }, h('span', { 'aria-hidden': 'true' }, info.icon), h('span.mw-style-lbl', info.name));
        who = h('div.mw-who-wrap', who, chip);
      }
      // a player's handicap (DESIGN 5.1): the host sets anyone's, a player their own; shown to all when below 100%
      if (s.kind === 'human' || s.kind === 'host') {
        const hc = HANDICAPS.includes(s.handicap) ? s.handicap : 100;
        const editable = isHost || i === me;
        const tip = hc === 100 ? 'Handicap — 100% resource rate (none).' : `Handicap — ${hc}% gold, wood & faith rate.`;
        if (editable || hc !== 100) {
          const label = `${hc}%`;
          const chip = editable
            ? h('button.mw-style-chip.mw-handicap-chip', {
              type: 'button',
              title: `${tip} Click to cycle.`,
              'aria-label': `Handicap for slot ${i + 1}: ${label}`,
              class: hc === 100 ? '' : 'is-on',
              onclick: () => patchSlot(i, { handicap: HANDICAPS[(HANDICAPS.indexOf(hc) + 1) % HANDICAPS.length] }),
            }, label)
            : h('span.mw-style-chip.mw-handicap-chip.is-static.is-on', { title: tip, 'aria-label': `Handicap ${label}` }, label);
          who = h('div.mw-who-wrap', who, chip);
        }
      }

      // pantheon
      let pantheon = null;
      if (filled) {
        const editable = canEditPantheon(i, s);
        pantheon = h('button.mw-pbtn', {
          type: 'button',
          disabled: !editable,
          title: editable ? 'Choose a pantheon' : pantheonLabel(s.pantheon),
          onclick: () => openPantheonPicker({
            host: root,
            current: s.pantheon,
            title: i === me ? 'Choose your pantheon' : `Pantheon for ${M.slotName(s)}`,
            onChoose: (id) => patchSlot(i, { pantheon: id }),
          }),
        },
        h('span.mw-pbtn-emblem', { 'aria-hidden': 'true' }, pantheonEmblem(s.pantheon)),
        h('span.mw-pbtn-text',
          h('span.mw-pbtn-name', pantheonLabel(s.pantheon)),
          h('span.mw-pbtn-gods', { 'aria-hidden': 'true' }, godIcons(s.pantheon))),
        editable ? h('span.mw-pbtn-caret', { 'aria-hidden': 'true' }, '▸') : null);
      } else {
        pantheon = h('div.mw-slot-empty', s.kind === 'open' ? h('span.mw-waiting', 'Open seat…') : h('span', 'Closed'));
      }

      // team
      let team = null;
      if (filled && M.survivalMode(st())) {
        team = h('div.mw-team-static', { title: `In the ${SURVIVAL_NAME} every player is on one team.` }, 'Together');
      } else if (filled) {
        if (canEditTeam(i, s)) {
          team = h('select.mw-select.mw-select--team', {
            'aria-label': `Team for slot ${i + 1}`,
            onchange: (e) => patchSlot(i, { team: Number(e.target.value) }),
          }, [1, 2, 3, 4].map((t) => h('option', { value: String(t), selected: t === s.team }, `Team ${t}`)));
          team.value = String(s.team);
        } else team = h('div.mw-team-static', `Team ${s.team}`);
      } else team = h('div.mw-team-static.is-empty', '');

      const status = h('span.mw-slot-status', {
        title: s.kind === 'human' ? 'Connected' : s.kind === 'host' ? 'Host' : '',
      }, s.kind === 'human' || s.kind === 'host' ? '●' : '');

      setChildren(row, h('span.mw-slot-num', String(i + 1)), swatch, who, pantheon, team, status);
    }

    // ---- presets & map ----
    const presetBtns = [
      ['coop', 'Co-op vs AI', 'All humans together against AI opponents'],
      ['1v1', '1v1', 'One against one on a small map'],
      ['2v2', '2v2', 'Two teams of two'],
      ['3v3', '3v3', 'Two teams of three on a bigger map'],
      ['ffa', 'Free-for-all', 'Every player for themselves'],
    ].map(([id, label, title]) => h('button.mw-chip-btn', { type: 'button', title, dataset: { preset: id }, onclick: () => {
      try {
        // false: the layout cannot hold the players already in the room (or the game has started)
        if (lobby.applyPreset(id) === false && !lobby.started) {
          const n = st().slots.filter(M.isHuman).length;
          toast(`${label} does not fit the ${n} players in this room. Remove a player first.`);
        }
      } catch (err) {
        toast(err?.message || 'Could not apply that preset.');
      }
    } }, label));
    const mapTileLabels = new Map(); // size id → its "96×96" label, redrawn when five or six seats make the map bigger
    const mapBtns = Object.entries(MAP_SIZES).map(([id, n]) => h('button.mw-seg', {
      type: 'button',
      dataset: { size: id },
      onclick: () => {
        try {
          lobby.setMapSize(id);
        } catch (err) {
          toast(err?.message || 'Could not change the map size.');
        }
      },
    }, h('span', id === 'small' ? 'Small' : 'Medium'), mapTileLabels.set(id, h('small', `${n}×${n}`)).get(id)));
    const mapStatic = h('div.mw-map-static');
    // Landscape (DESIGN 6.7): the ground between the bases, or Random (drawn when the game starts).
    const landBtns = LANDSCAPE_CHOICES.map((id) => {
      const info = landscapeInfo(id);
      return h('button.mw-chip-btn', {
        type: 'button',
        title: info.blurb,
        dataset: { landscape: id },
        onclick: () => {
          try {
            if (typeof lobby.setLandscape === 'function') lobby.setLandscape(id);
          } catch (err) {
            toast(err?.message || 'Could not change the landscape.');
          }
        },
      }, `${info.icon} ${info.name}`);
    });
    const landNote = h('div.mw-hint.mw-landscape-note');
    const landStatic = h('div.mw-map-static');
    const mapPreview = new MapPreview(); // a sample map of the chosen landscape beside the choices (map-preview.js)
    // Game mode: a standard game, or the Decade of Peace with the host's pick of 30 / 45 / 60 minutes.
    let lastPeace = PEACE_LENGTHS[0]; // the length the mode comes back with when it is switched on again
    const setPeace = (minutes) => {
      try {
        lobby.setPeace(minutes);
      } catch (err) {
        toast(err?.message || 'Could not change the game mode.');
      }
    };
    const setSurvival = () => {
      try {
        if (typeof lobby.setSurvival === 'function') lobby.setSurvival(true);
      } catch (err) {
        toast(err?.message || 'Could not change the game mode.');
      }
    };
    const modeBtns = [
      ['standard', 'Standard', 'Fight from the first minute.', () => setPeace(0)],
      ['peace', PEACE_NAME, `No player can harm another, or build near an enemy Town Center, for the first ${PEACE_LENGTHS.join(', ')} minutes: time to build and mass armies for one great battle.`, () => setPeace(lastPeace)],
      ['survival', SURVIVAL_NAME, `Survival: every player and AI on one team against ever larger waves of mythical monsters, with a Titan leading every ${ordinal(SURVIVAL_BOSS_EVERY)} wave. Hold out as long as you can.`, setSurvival],
    ].map(([id, label, title, pick]) => h('button.mw-seg', { type: 'button', title, dataset: { mode: id }, onclick: pick }, h('span', label)));
    const peaceBtns = PEACE_LENGTHS.map((m) => h('button.mw-seg', {
      type: 'button',
      dataset: { peace: String(m) },
      onclick: () => {
        lastPeace = m;
        setPeace(m);
      },
    }, h('span', `${m} min`)));
    const peaceRow = h('div.mw-peace-row',
      h('span.mw-peace-label', 'Peace lasts'),
      h('div.mw-segmented', peaceBtns),
      h('div.mw-hint.mw-peace-hint', 'Creatures still fight. A horn sounds when the peace ends.'),
    );
    const survivalBest = h('span.mw-survival-best');
    const survivalTrack = h('div.mw-trial-track', { role: 'list', 'aria-label': 'Trial of the Titans milestone chests' });
    const survivalRow = h('div.mw-peace-row.mw-survival-row',
      h('div.mw-hint.mw-peace-hint', `Co-op vs waves · First wave ${clockText(SURVIVAL_FIRST_WAVE)}, then every ${SURVIVAL_INTERVAL}s (Titan every ${ordinal(SURVIVAL_BOSS_EVERY)}).`, ' ', survivalBest),
      survivalTrack,
    );
    const modeStatic = h('div.mw-map-static');
    // Victory: destroy every enemy building, and with Sacred Victory on, holding every sacred site for 8 minutes too.
    const sacredInput = h('input', {
      type: 'checkbox',
      onchange: () => {
        try {
          lobby.setSacred(sacredInput.checked);
        } catch (err) {
          toast(err?.message || 'Could not change the victory rules.');
        }
      },
    });
    const sacredToggle = h('label.mw-toggle.mw-sacred-toggle', { title: M.SACRED_HINT }, sacredInput,
      h('span.mw-toggle-track', { 'aria-hidden': 'true' }, h('span.mw-toggle-knob')),
      h('span.mw-toggle-text', h('span', SACRED_NAME), h('small', M.SACRED_NOTE)));
    const victoryStatic = h('div.mw-map-static');
    // Starting resources (DESIGN 5.1): what every player begins with.
    const purseBtns = M.PURSES.map((p) => h('button.mw-seg', {
      type: 'button',
      title: p.blurb,
      dataset: { purse: p.id },
      onclick: () => {
        try {
          if (typeof lobby.setPurse === 'function') lobby.setPurse(p.id);
        } catch (err) {
          toast(err?.message || 'Could not change the starting resources.');
        }
      },
    }, h('span', p.name)));
    const purseNote = h('div.mw-hint.mw-purse-note');
    const purseStatic = h('div.mw-map-static');
    // Solo Skirmish & Trial of the Titans: optional War Council Blessings & Ascension Mutators (never in online PvP)
    let mutator = 'none';
    const mutNote = h('div.mw-hint.mw-mutator-note');
    const mutBtns = !online && isHost ? ASCENSION_MUTATORS.map((m) => h('button.mw-chip-btn.mw-mutator-chip', {
      type: 'button',
      dataset: { mutator: m.id },
      title: m.desc,
      onclick: () => {
        mutator = m.id;
        renderOptions();
      },
    }, h('span', `${m.icon} ${m.name}`), m.mult > 1 ? h('small.mw-mut-mult', `+${Math.round((m.mult - 1) * 100)}%`) : null)) : [];

    // Split Match Options into two clean tabs (Match Setup | Rules & Modifiers) so everything fits without scrolling.
    let optTab = 'match';
    const rulesBadge = h('span.mw-opt-badge', { hidden: true });
    const matchTabBtn = h('button.mw-stab.is-active', {
      type: 'button',
      role: 'tab',
      'aria-selected': 'true',
      onclick: () => switchOptTab('match'),
    }, 'Match Setup');
    const rulesTabBtn = h('button.mw-stab', {
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      onclick: () => switchOptTab('rules'),
    }, 'Rules & Modifiers', rulesBadge);
    const matchPane = h('div.mw-lobby-options.mw-opt-pane',
      h('div.mw-opt-maincol',
        isHost ? h('div.mw-opt-group',
          h('div.mw-label', 'Presets'),
          h('div.mw-chip-row', presetBtns),
        ) : null,
        h('div.mw-opt-row',
          h('div.mw-opt-group',
            h('div.mw-label', 'Map'),
            isHost ? h('div.mw-segmented', mapBtns) : mapStatic,
          ),
          h('div.mw-opt-group.mw-mode-group',
            h('div.mw-label', 'Game mode'),
            isHost ? [h('div.mw-segmented', modeBtns), peaceRow, survivalRow] : [modeStatic, survivalRow],
          ),
        ),
        h('div.mw-opt-group.mw-landscape-group',
          h('div.mw-label', 'Landscape'),
          isHost ? [h('div.mw-chip-row', landBtns), landNote] : landStatic,
        ),
      ),
      mapPreview.el,
    );
    const rulesPane = h('div.mw-lobby-options.mw-opt-pane', { hidden: true },
      h('div.mw-opt-group.mw-victory-group',
        h('div.mw-label', 'Victory'),
        isHost ? [sacredToggle, victoryStatic] : victoryStatic,
      ),
      h('div.mw-opt-group.mw-purse-group',
        h('div.mw-label', 'Starting resources'),
        isHost ? [h('div.mw-segmented', purseBtns), purseNote] : purseStatic,
      ),
      !online && isHost ? h('div.mw-opt-group.mw-mutator-group',
        h('div.mw-label', 'Ascension & War Council'),
        h('div.mw-chip-row', mutBtns),
        mutNote,
      ) : null,
    );
    function switchOptTab(id) {
      optTab = id;
      matchTabBtn.classList.toggle('is-active', id === 'match');
      matchTabBtn.setAttribute('aria-selected', String(id === 'match'));
      rulesTabBtn.classList.toggle('is-active', id === 'rules');
      rulesTabBtn.setAttribute('aria-selected', String(id === 'rules'));
      matchPane.hidden = id !== 'match';
      rulesPane.hidden = id !== 'rules';
    }
    const options = h('div.mw-opt-shell',
      h('div.mw-stabs.mw-opt-tabs', { role: 'tablist', 'aria-label': 'Match options' }, matchTabBtn, rulesTabBtn),
      matchPane,
      rulesPane,
    );

    // ---- side panel ----
    let side;
    let chatLog = null;
    let chatInput = null;
    let preview = null;
    let previewId = null;
    if (online) {
      // The code is shown and copied cleaned to the room-code alphabet (a client gets it from the host).
      const code = M.cleanRoomCode(lobby.roomCode || st().roomCode || '');
      const copyBtn = (label, getText, okText) => {
        let timer = 0;
        const b = h('button.mw-btn.mw-btn--small', { type: 'button', onclick: async () => {
          const ok = await copyText(getText());
          b.classList.toggle('is-done', ok);
          b.textContent = ok ? okText : 'Copy failed';
          clearTimeout(timer);
          timer = setTimeout(() => {
            b.textContent = label;
            b.classList.remove('is-done');
            timer = 0;
          }, 1600);
        } }, label);
        subs.push(() => clearTimeout(timer));
        return b;
      };
      chatLog = h('ul.mw-chat-log', { 'aria-live': 'polite' });
      chatInput = h('input.mw-input.mw-chat-input', {
        type: 'text',
        maxLength: 200,
        placeholder: 'Say something to the lobby…',
        'aria-label': 'Chat message',
        onkeydown: (e) => {
          if (e.key === 'Enter') sendChat();
        },
      });
      const sendChat = () => {
        const text = chatInput.value.trim();
        if (!text) return;
        try {
          lobby.sendChat(text);
          chatInput.value = '';
        } catch (err) {
          toast(err?.message || 'Could not send the message.');
        }
      };
      side = h('aside.mw-lobby-side',
        h('section.mw-panel.mw-room',
          h('div.mw-label', 'Room code'),
          h('div.mw-room-code', { 'aria-label': `Room code ${code.split('').join(' ')}` }, code.split('').map((ch) => h('span', ch))),
          h('div.mw-room-actions',
            copyBtn('Copy Invite Link', () => M.inviteLink(location.href, code), 'Link copied ✓'),
            copyBtn('Copy Code', () => code, 'Code copied ✓'),
          ),
          h('p.mw-hint.mw-room-note', isHost
            ? `Share the link or code ${code} · Keep this room open until everyone joins.`
            : `Share the link or code ${code} to invite others.`),
          M.customServerNote(location.href) ? h('p.mw-hint.mw-room-server', M.customServerNote(location.href)) : null,
        ),
        h('section.mw-panel.mw-chat',
          h('div.mw-label', 'Chat'),
          chatLog,
          h('div.mw-chat-row', chatInput, h('button.mw-btn.mw-btn--small', { type: 'button', onclick: sendChat }, 'Send')),
        ),
      );
    } else {
      preview = h('div.mw-preview-body');
      side = h('aside.mw-lobby-side',
        h('section.mw-panel.mw-preview',
          h('div.mw-label', 'Your pantheon'),
          preview,
        ),
      );
    }

    function renderPreview() {
      if (!preview) return;
      const s = st().slots[myIndex()];
      const id = s ? s.pantheon : 'random';
      if (id === previewId) return;
      previewId = id;
      const sum = summaryFor(id);
      const changeBtn = h('button.mw-btn.mw-btn--small.mw-btn--ghost.mw-preview-change', {
        type: 'button',
        onclick: () => openPantheonPicker({
          host: root,
          current: id,
          title: 'Choose your pantheon',
          onChoose: (pid) => patchSlot(myIndex(), { pantheon: pid }),
        }),
      }, 'Change ›');
      if (!sum) {
        setChildren(preview,
          h('div.mw-preview-head',
            h('span.mw-preview-emblem', pantheonEmblem('random')),
            h('div.mw-preview-titles', h('div.mw-preview-name', 'Random'), h('div.mw-preview-culture', 'Drawn at start')),
            changeBtn),
          h('p.mw-preview-desc', 'Pick a mythology below or leave on Random.'),
          h('div.mw-random-list', PANTHEON_LIST.map((p) => h('button.mw-random-pick', { type: 'button', title: `Play ${p.name}`, onclick: () => patchSlot(myIndex(), { pantheon: p.id }) },
            h('span.mw-random-emblem', { 'aria-hidden': 'true' }, pantheonEmblem(p.id)),
            h('span.mw-random-name', p.name)))),
        );
        return;
      }
      setChildren(preview,
        h('div.mw-preview-head', { style: { '--p-accent': sum.colors.accent || '#d4af37' } },
          h('span.mw-preview-emblem', sum.emblem),
          h('div.mw-preview-titles', h('div.mw-preview-name', sum.name), h('div.mw-preview-culture', sum.tagline || sum.culture)),
          changeBtn),
        masteryStrip(sum.id),
        sum.playstyle ? h('p.mw-preview-desc', { title: sum.description }, sum.playstyle) : null,
        sum.blessings.length ? h('div.mw-pcard-label', 'Blessings') : null,
        sum.blessings.length ? h('div.mw-preview-chips',
          sum.blessings.map((b) => h('span.mw-chip.mw-chip--bless', { title: `${b.name} — ${b.description}` }, `${b.icon} ${b.name}`)),
        ) : null,
        sum.powers && sum.powers.length ? h('div.mw-pcard-label', 'God Powers') : null,
        sum.powers && sum.powers.length ? h('div.mw-preview-chips.mw-pcard-powers',
          sum.powers.map((pw) => h('span.mw-chip.mw-chip--power', {
            title: `${pw.name} (${['', 'Village', 'Town', 'City'][pw.tier] || ''} · ${pw.kind})\n${pw.description}`,
          }, `${pw.icon} ${pw.name}`, h('span.mw-pw-tier', ['', 'I', 'II', 'III'][pw.tier] || ''))),
        ) : null,
        h('div.mw-pcard-label', 'Gods & Titan'),
        h('div.mw-preview-chips',
          sum.gods.map((g) => h('span.mw-chip', { title: `${g.name} — ${g.title}\n${g.description}` }, `${g.icon} ${g.name}`)),
          sum.titan ? h('span.mw-chip.is-titan', { title: `${sum.titan.name} — ${sum.titan.title}\n${sum.titan.description}` }, `${sum.titan.icon} ${sum.titan.name}`) : null,
        ),
        h('div.mw-pcard-label', 'Creatures & Elite'),
        h('div.mw-preview-chips',
          sum.creatures.map((c) => h('span.mw-chip', { title: `${c.name}\n${c.description}` }, `${c.icon} ${c.name}`, c.air ? h('span.mw-air', { title: 'Flying' }, '✈') : null)),
          sum.elite ? h('span.mw-chip', { title: `${sum.elite.name} — ${sum.elite.description}` }, `${sum.elite.icon} ${sum.elite.name}`) : null,
        ),
      );
    }

    // ---- footer ----
    const matchup = h('div.mw-matchup');
    const reason = h('div.mw-start-reason');
    const startBtn = isHost ? h('button.mw-btn.mw-btn--primary.mw-btn--start', { type: 'button', onclick: startGame }, 'Start Battle') : null;
    const footer = h('footer.mw-lobby-foot',
      matchup,
      h('div.mw-start-wrap',
        reason,
        startBtn || h('div.mw-wait-host', h('span.mw-dots', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), 'Waiting for the host to start the battle'),
      ),
    );

    function renderFooter() {
      const parts = M.matchupSummary(st());
      if (M.survivalMode(st()) && parts.length) {
        setChildren(matchup, h('span.mw-team',
          h('span.mw-team-label', 'Together'),
          parts.flatMap((p) => p.names.map((n, j) => h('span.mw-team-name', { style: { '--c': p.colors[j] } }, n)))),
        h('span.mw-vs', 'vs'), h('span.mw-team', h('span.mw-team-label', 'The monster waves')));
      } else setChildren(matchup, parts.length ? parts.map((p, k) => [
        k ? h('span.mw-vs', 'vs') : null,
        h('span.mw-team',
          h('span.mw-team-label', `Team ${p.team}`),
          p.names.map((n, j) => h('span.mw-team-name', { style: { '--c': p.colors[j] } }, n))),
      ]) : h('span.mw-hint', 'No players yet.'));
      if (startBtn) {
        const status = M.startStatus(lobby, { online });
        startBtn.disabled = !status.ok;
        reason.textContent = status.ok ? 'Ready to launch' : status.reason;
        reason.classList.toggle('is-ok', status.ok);
      }
    }

    function renderOptions() {
      const size = st().mapSize;
      mapBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.size === size));
      presetBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.preset === st().preset));
      for (const [id, label] of mapTileLabels) {
        const t = M.mapSizeTiles(st(), id);
        label.textContent = `${t}×${t}`;
      }
      const tiles = M.mapSizeTiles(st());
      mapStatic.textContent = `${size === 'medium' ? 'Medium' : 'Small'} (${tiles}×${tiles})`;
      const land = M.landscapeChoice(st());
      landBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.landscape === land));
      landNote.textContent = landscapeInfo(land).blurb;
      landStatic.textContent = M.landscapeLabel(st());
      mapPreview.update(st());
      const peace = M.peaceMinutes(st());
      if (peace) lastPeace = peace;
      const survival = M.survivalMode(st());
      const mode = survival ? 'survival' : peace > 0 ? 'peace' : 'standard';
      modeBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
      peaceBtns.forEach((b) => b.classList.toggle('is-active', Number(b.dataset.peace) === peace));
      peaceRow.hidden = peace === 0;
      survivalRow.hidden = !survival;
      const prog = survival ? getProgression() : null;
      const best = survival ? Math.max(getCareer().best.wave || 0, (prog && prog.bestTrialWave) || 0) : 0;
      const nextChest = survival ? TRIAL_MILESTONES.find((m) => best < m.wave && !(prog && prog.claimedTrialMilestones && prog.claimedTrialMilestones[m.id])) : null;
      const bestParts = [];
      if (best > 0) bestParts.push(`Your best: Wave ${best}.`);
      if (nextChest) bestParts.push(`Next chest: Wave ${nextChest.wave} — ${nextChest.name} (${nextChest.reward}).`);
      else if (survival && best >= TRIAL_MILESTONES[TRIAL_MILESTONES.length - 1].wave) bestParts.push('All Endless Trial Chests claimed!');
      survivalBest.textContent = bestParts.join(' ');
      if (survival) {
        setChildren(survivalTrack, TRIAL_MILESTONES.map((m) => {
          const claimed = !!(best >= m.wave || (prog && prog.claimedTrialMilestones && prog.claimedTrialMilestones[m.id]));
          const isNext = !claimed && nextChest && nextChest.id === m.id;
          return h('div.mw-trial-chest', {
            role: 'listitem',
            class: claimed ? 'is-claimed' : isNext ? 'is-next' : '',
            title: `${m.name} (Wave ${m.wave}) — ${m.reward}${claimed ? ' · Claimed' : isNext ? ' · Next Milestone' : ''}`,
          },
          h('span.mw-trial-chest-ico', { 'aria-hidden': 'true' }, claimed ? '✓' : m.icon),
          h('span.mw-trial-chest-body',
            h('b', `W${m.wave}`),
            h('small', `+${m.favor} ✨`)));
        }));
      }
      modeStatic.textContent = M.gameModeLabel(st());
      sacredInput.checked = M.sacredOn(st());
      victoryStatic.textContent = M.victoryLabel(st());
      const purse = M.purseChoice(st());
      purseBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.purse === purse));
      purseNote.textContent = M.PURSES.find((p) => p.id === purse).blurb;
      purseStatic.textContent = M.purseLabel(st());
      if (mutBtns.length) {
        mutBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.mutator === mutator));
        const activeM = ASCENSION_MUTATOR_BY_ID[mutator] || ASCENSION_MUTATORS[0];
        const progNow = getProgression();
        const upN = Object.keys(progNow.upgrades || {}).length;
        const relN = (progNow.equippedRelics || []).length;
        mutNote.textContent = activeM.useBoons
          ? `${activeM.desc} (${upN} War Council upgrade${upN === 1 ? '' : 's'} & ${relN} Relic${relN === 1 ? '' : 's'} active)`
          : activeM.desc;
      }
      if (isHost) {
        // A trial has no rival team to win against: the Sacred Victory toggle gives way to the trial's goal.
        sacredToggle.hidden = survival;
        victoryStatic.hidden = !survival;
      }
      const customRules = (M.sacredOn(st()) && !survival ? 1 : 0) + (purse !== 'standard' ? 1 : 0) + (mutator !== 'none' ? 1 : 0);
      rulesBadge.textContent = customRules ? String(customRules) : '';
      rulesBadge.hidden = !customRules;
      if (optTab === 'rules') rulesTabBtn.classList.add('is-active');
    }

    function renderAll() {
      if (!alive) return;
      for (let i = 0; i < M.SLOT_COUNT; i++) renderRow(i);
      const note = M.difficultyNote(st(), { online, suggested });
      diffNote.textContent = note;
      diffNote.hidden = !note;
      renderOptions();
      renderPreview();
      renderFooter();
    }

    function addChat(a, b) {
      if (!alive || !chatLog) return;
      const m = M.normalizeChat(a, b);
      if (!m.text) return;
      const line = m.system
        ? h('li.mw-chat-line.is-system', m.text)
        : h('li.mw-chat-line', h('span.mw-chat-from', `${m.from}:`), ' ', h('span.mw-chat-text', m.text));
      const nearBottom = chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 40;
      chatLog.appendChild(line);
      while (chatLog.children.length > 200) chatLog.firstChild.remove();
      if (nearBottom) chatLog.scrollTop = chatLog.scrollHeight;
    }

    async function startGame() {
      if (!startBtn || startBtn.disabled) return;
      startBtn.disabled = true;
      try {
        const res = await lobby.start();
        if (!res || !res.setup) throw new Error('The lobby did not produce a game setup.');
        if (!online && mutator && mutator !== 'none') {
          const mDef = ASCENSION_MUTATOR_BY_ID[mutator];
          if (mDef) {
            res.setup.mutator = mDef.id;
            if (mDef.useBoons) {
              const myP = res.setup.players && res.setup.players[res.myIndex];
              const myPan = myP && myP.pantheon && myP.pantheon !== 'random' ? myP.pantheon : null;
              res.setup.campaignBoons = activeCampaignBoons(getProgression(), myPan);
            }
          }
        }
        alive = false;
        launchedLobby = lobby;
        sfx.play('horn');
        onStart({ role: 'host', setup: res.setup, myIndex: res.myIndex, conns: res.conns || new Map(), lobby });
      } catch (err) {
        startBtn.disabled = false;
        toast(err?.message || 'Could not start the game.');
        renderFooter();
      }
    }

    function leave() {
      if (leaving) return;
      // The host leaving closes the room for everyone who joined: ask once, for a few seconds.
      if (isHost && online && !leaveArmed && st().slots.some((s) => s && s.kind === 'human')) {
        leaveArmed = true;
        leaveBtn.textContent = 'Close room?';
        toast('Leaving closes the room for everyone. Press Leave or Esc again to confirm.', 'info', 3200);
        leaveTimer = setTimeout(() => {
          leaveArmed = false;
          leaveBtn.textContent = '‹ Leave';
        }, 3200);
        return;
      }
      clearTimeout(leaveTimer);
      leaving = true;
      alive = false;
      closeLobby(lobby);
      go('title');
    }

    // ---- wire the lobby ----
    const safeOn = (method, cb) => {
      if (typeof lobby[method] !== 'function') return;
      try {
        subs.push(lobby[method](cb));
      } catch (err) {
        console.warn(`[menu] lobby.${method} failed`, err);
      }
    };
    safeOn('onChange', () => renderAll());
    safeOn('onChat', addChat);
    if (!isHost) {
      safeOn('onStart', (info) => {
        if (!alive) return;
        alive = false;
        launchedLobby = lobby;
        sfx.play('horn');
        // The ticket back into this game if the link drops or the page reloads (src/net/rejoin-ticket.js).
        if (info.rejoin) saveTicket({ roomCode: lobby.roomCode || st().roomCode, token: info.rejoin, myIndex: info.myIndex, name: getSettings().name, transport: onlineTransport });
        onStart({ role: 'client', setup: info.setup, myIndex: info.myIndex, conn: info.conn, lobby, rejoin: info.rejoin || null, transport: onlineTransport });
      });
      safeOn('onKicked', (why) => {
        if (!alive) return;
        alive = false;
        go('join', { code: M.cleanRoomCode(lobby.roomCode || st().roomCode), error: M.cleanMessage(typeof why === 'string' ? why : why?.reason, 'You left the lobby.') });
      });
    }

    const leaveBtn = h('button.mw-btn.mw-btn--ghost.mw-btn--back', { type: 'button', onclick: leave }, '‹ Leave');
    const el = h('div.mw-lobby-wrap',
      h('div.mw-lobby',
        h('header.mw-lobby-head',
          leaveBtn,
          h('div.mw-lobby-titles',
            h('h2.mw-h2', 'Prepare for Battle'),
            h('div.mw-lobby-mode', M.lobbyModeLabel(role, transport)),
          ),
          h('div.mw-head-spacer'),
        ),
        h('main.mw-lobby-main',
          h('section.mw-panel.mw-players',
            h('div.mw-slot-head',
              h('span'), h('span'), h('span.mw-label', 'Player'), h('span.mw-label', 'Pantheon'), h('span.mw-label', 'Team'), h('span'),
            ),
            slotList,
            diffNote,
          ),
          h('section.mw-panel.mw-options-panel', options),
        ),
        side,
      ),
      h('div.mw-lobby-dock', footer),
    );
    renderAll();
    if (online && isHost && chatLog && chatLog.children.length === 0) {
      addChat(null, `Room ${M.cleanRoomCode(lobby.roomCode)} open. Share the invite link or code to play.`);
    }
    return {
      el,
      onEscape: leave,
      cleanup: () => {
        alive = false;
        clearTimeout(leaveTimer);
        mapPreview.cleanup();
        unsubAll(subs);
      },
    };
  }

  // ---------------------------------------------------------- join

  function joinScreen({ code = '', error = null } = {}) {
    let attempt = 0;
    let joinAbort = null; // AbortController of the attempt in flight (cancels the PeerJS peer / handshake)
    const nameInput = h('input.mw-input', {
      type: 'text',
      maxLength: 20,
      value: getSettings().name,
      autocomplete: 'nickname',
      'aria-label': 'Your name',
      onchange: () => saveSettings({ name: nameInput.value }),
    });
    const codeInput = h('input.mw-input.mw-code-input', {
      type: 'text',
      value: M.cleanRoomCode(code),
      placeholder: '•••••',
      spellcheck: 'false',
      autocomplete: 'off',
      autocapitalize: 'characters',
      'aria-label': 'Room code',
      oninput: () => {
        const raw = codeInput.value;
        const clean = M.cleanRoomCode(raw);
        if (clean !== raw) {
          // Keep the caret where the player is typing: count the code characters before it.
          const caret = codeInput.selectionStart ?? raw.length;
          const valid = (t) => [...t.toUpperCase()].filter((c) => ROOM_CODE_ALPHABET.includes(c)).join('');
          const plain = clean === valid(raw).slice(0, ROOM_CODE_LENGTH); // only unusable characters were dropped
          const at = plain ? Math.min(valid(raw.slice(0, caret)).length, clean.length) : clean.length;
          codeInput.value = clean;
          try {
            codeInput.setSelectionRange(at, at);
          } catch {
            // not all inputs allow it
          }
        }
        joinBtn.disabled = !M.isCompleteRoomCode(clean);
        setStatus(null);
      },
      onkeydown: (e) => {
        if (e.key === 'Enter') join();
      },
    });
    const status = h('div.mw-join-status', { role: 'status', 'aria-live': 'polite' });
    const joinBtn = h('button.mw-btn.mw-btn--primary', { type: 'button', onclick: () => join() }, 'Join Game');
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => back() }, '‹ Back');
    joinBtn.disabled = !M.isCompleteRoomCode(codeInput.value);

    function setStatus(kind, text, extra) {
      status.className = `mw-join-status${kind ? ` is-${kind}` : ''}`;
      if (!kind) return setChildren(status);
      if (kind === 'busy') setChildren(status, h('div.mw-spinner.mw-spinner--small', { 'aria-hidden': 'true' }), h('span', text), extra || null);
      else setChildren(status, h('span.mw-status-icon', kind === 'error' ? '⚠' : '✦'), h('span', text));
    }

    function setBusy(on) {
      nameInput.disabled = on;
      codeInput.disabled = on;
      joinBtn.disabled = on || !M.isCompleteRoomCode(codeInput.value);
      joinBtn.textContent = on ? 'Connecting…' : 'Join Game';
    }

    function abortJoin() {
      const ctrl = joinAbort;
      joinAbort = null;
      if (ctrl) ctrl.abort();
    }

    function back() {
      attempt++;
      abortJoin();
      dropUrlParam('join');
      go('title');
    }

    async function join() {
      const roomCode = M.cleanRoomCode(codeInput.value);
      if (!M.isCompleteRoomCode(roomCode)) {
        setStatus('error', 'Enter the 5-character room code from the host.');
        sfx.play('error');
        codeInput.focus();
        return;
      }
      if (peerOffline()) {
        setStatus('error', M.OFFLINE_NOTE);
        sfx.play('error');
        return;
      }
      const name = saveSettings({ name: nameInput.value }).name;
      nameInput.value = name;
      const my = ++attempt;
      abortJoin();
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      joinAbort = ctrl;
      setBusy(true);
      const cancel = h('button.mw-link', { type: 'button', onclick: () => {
        attempt++;
        abortJoin();
        setBusy(false);
        setStatus(null);
      } }, 'Cancel');
      setStatus('busy', `Connecting to room ${roomCode}…`, cancel);
      try {
        const mod = await loadLobby();
        const lobby = await mod.LobbyClient.join({ transport: onlineTransport, roomCode, name, signal: ctrl ? ctrl.signal : undefined });
        if (joinAbort === ctrl) joinAbort = null;
        if (my !== attempt) {
          closeLobby(lobby);
          return;
        }
        dropUrlParam('join');
        sfx.play('select');
        go('lobby', { lobby, role: 'client', transport: onlineTransport });
      } catch (err) {
        if (joinAbort === ctrl) joinAbort = null;
        if (my !== attempt) return;
        setBusy(false);
        if (err && err.type === 'aborted') return setStatus(null); // cancelled: not an error
        setStatus('error', M.friendlyJoinError(err, roomCode));
        sfx.play('error');
      }
    }

    if (error) setStatus('error', M.friendlyJoinError(error, M.cleanRoomCode(code)));
    const el = h('div.mw-center-screen',
      h('section.mw-panel.mw-form-panel.mw-join',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', 'Join Online'), h('span.mw-head-spacer')),
        h('p.mw-panel-sub', 'Enter the 5-character room code or paste an invite link.'),
        titleNotice ? h('p.mw-notice', { role: 'alert' }, titleNotice) : null, // an invite link opened on a phone lands here
        h('label.mw-field', h('span.mw-label', 'Your name'), nameInput),
        h('label.mw-field', h('span.mw-label', 'Room code'), codeInput),
        status,
        h('div.mw-form-actions', joinBtn),
      ),
    );
    return { el, focus: M.isCompleteRoomCode(codeInput.value) ? joinBtn : codeInput, onEscape: back, cleanup: () => { attempt++; abortJoin(); } };
  }

  // ---------------------------------------------------------- rejoin

  /** Back into an online game this browser dropped out of (DESIGN 7), with the ticket the host gave it. */
  function rejoinScreen() {
    const ticket = readTicket();
    let alive = true;
    let ctrl = null;
    const status = h('div.mw-join-status', { role: 'status', 'aria-live': 'polite' });
    const actions = h('div.mw-form-actions');
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => back() }, '‹ Back');
    const retryBtn = h('button.mw-btn.mw-btn--primary', { type: 'button', onclick: () => attempt() }, 'Try Again');

    function back() {
      alive = false;
      if (ctrl) ctrl.abort();
      go('title');
    }

    function show(kind, text, retry) {
      status.className = `mw-join-status is-${kind}`;
      if (kind === 'busy') setChildren(status, h('div.mw-spinner.mw-spinner--small', { 'aria-hidden': 'true' }), h('span', text));
      else setChildren(status, h('span.mw-status-icon', kind === 'error' ? '⚠' : '✦'), h('span', text));
      setChildren(actions, backBtn, retry ? retryBtn : null);
    }

    async function attempt() {
      if (!ticket) return show('error', 'There is no online game to rejoin from this browser.', false);
      if (ctrl) ctrl.abort();
      const my = ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      show('busy', `Rejoining room ${ticket.roomCode}…`, false);
      try {
        // Fetch the game's code before connecting: the host counts every second of silence on the new link.
        await Promise.all([import('../game/game.js'), import('../render/game-renderer.js'), import('../ai/ai.js')]).catch(() => {});
        if (!alive || ctrl !== my) return;
        const mod = await loadLobby();
        if (!mod.LobbyClient || typeof mod.LobbyClient.rejoin !== 'function') throw Object.assign(new Error('Rejoining is not available here.'), { refused: true });
        // Its room, then the heir's; while neither answers the host may be moving the game: keep looking a while.
        const found = await seekGame({
          ticket,
          rejoin: (o) => mod.LobbyClient.rejoin(o),
          signal: my ? my.signal : undefined,
          onWait: () => { if (alive && ctrl === my) show('busy', 'Looking for the game… The host may be handing it to another player.', false); },
        });
        const info = found.info;
        if (!alive || ctrl !== my) {
          info.conn.close('left');
          return;
        }
        alive = false;
        // Found at the heir's: the ticket follows the game there (a later reload goes straight to it).
        if (found.room !== ticket.roomCode) saveTicket({ ...ticket, roomCode: found.room, proof: found.proof, next: null });
        sfx.play('horn');
        onStart({ role: 'client', setup: info.setup, myIndex: info.myIndex, conn: info.conn, lobby: null, rejoin: ticket.token, transport: ticket.transport });
      } catch (err) {
        if (!alive || ctrl !== my || (err && err.type === 'aborted')) return;
        const msg = M.cleanMessage(err && err.message, 'Could not rejoin the game.');
        // The host said no (the game is over, or this browser is not in it), or the room is gone with the host: forget it.
        // (seekGame gave up on a room nobody answers at only after REJOIN_SEEK_MS: `gone`.)
        const gone = !!(err && (err.gone || (err.refused && !err.retry)));
        if (gone) clearTicket(undefined, ticket.token);
        show('error', err && err.gone ? msg : M.friendlyJoinError(err, ticket.roomCode), !gone);
        sfx.play('error');
      }
    }

    attempt();
    const el = h('div.mw-center-screen',
      h('section.mw-panel.mw-form-panel.mw-join.mw-rejoin',
        h('header.mw-panel-head', h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => back() }, '‹ Back'), h('h2.mw-h2', 'Rejoin Match'), h('span.mw-head-spacer')),
        h('p.mw-panel-sub', ticket
          ? `Reclaiming ${ticket.name}'s seat from AI control.`
          : 'No active match to rejoin.'),
        status,
        actions,
      ),
    );
    return { el, focus: backBtn, onEscape: back, cleanup: () => { alive = false; if (ctrl) ctrl.abort(); } };
  }

  // ---------------------------------------------------------- rematch

  /**
   * Into the lobby of an online game's rematch (DESIGN 7): the host has opened its room again, and my token of
   * the last game gives me my seat back there. opts.join: { roomCode, token, transport, name }.
   */
  function rematchScreen({ join = null } = {}) {
    let alive = true;
    let ctrl = null;
    const roomCode = join ? M.cleanRoomCode(join.roomCode) : '';
    const status = h('div.mw-join-status', { role: 'status', 'aria-live': 'polite' });
    const actions = h('div.mw-form-actions');
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => back() }, '‹ Back');
    const retryBtn = h('button.mw-btn.mw-btn--primary', { type: 'button', onclick: () => attempt() }, 'Try Again');

    function back() {
      alive = false;
      if (ctrl) ctrl.abort();
      go('title');
    }

    function show(kind, text, retry) {
      status.className = `mw-join-status is-${kind}`;
      if (kind === 'busy') setChildren(status, h('div.mw-spinner.mw-spinner--small', { 'aria-hidden': 'true' }), h('span', text));
      else setChildren(status, h('span.mw-status-icon', '⚠'), h('span', text));
      setChildren(actions, backBtn, retry ? retryBtn : null);
    }

    async function attempt() {
      if (!roomCode) return show('error', 'There is no rematch to join.', false);
      if (ctrl) ctrl.abort();
      const my = ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      show('busy', `Joining the rematch in room ${roomCode}…`, false);
      try {
        const mod = await loadLobby();
        const lobby = await mod.LobbyClient.join({
          transport: join.transport || onlineTransport, roomCode, name: getSettings().name || join.name, rematch: join.token,
          laterTries: 15, signal: my ? my.signal : undefined,
        });
        if (!alive || ctrl !== my) {
          closeLobby(lobby);
          return;
        }
        alive = false;
        sfx.play('select');
        go('lobby', { lobby, role: 'client', transport: join.transport || onlineTransport });
      } catch (err) {
        if (!alive || ctrl !== my || (err && err.type === 'aborted')) return;
        show('error', M.friendlyJoinError(err, roomCode), true);
        sfx.play('error');
      }
    }

    attempt();
    const el = h('div.mw-center-screen',
      h('section.mw-panel.mw-form-panel.mw-join.mw-rematch',
        h('header.mw-panel-head', h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => back() }, '‹ Back'), h('h2.mw-h2', 'Rematch'), h('span.mw-head-spacer')),
        h('p.mw-panel-sub', 'Returning to the lobby with the same players and rules.'),
        status,
        actions,
      ),
    );
    return { el, focus: backBtn, onEscape: back, cleanup: () => { alive = false; if (ctrl) ctrl.abort(); } };
  }

  // ---------------------------------------------------------- how to play

  function howToScreen() {
    const pages = settingsPages(howToPages(), 'howto');
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
    const el = h('div.mw-center-screen.mw-wide-screen',
      h('section.mw-panel.mw-howto-panel',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', 'How to Play'), h('span.mw-head-spacer')),
        pages.tabs,
        h('div.mw-scroll', h('div.mw-howto', ...pages.pages)),
      ),
    );
    return { el, focus: backBtn, onEscape: () => go('title') };
  }

  // ---------------------------------------------------------- what's new

  function newsScreen() {
    const unread = new Set(unreadNews().map((n) => n.id));
    markNewsSeen(); // the badge goes once the newest update has been opened
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
    const el = h('div.mw-center-screen.mw-wide-screen',
      h('section.mw-panel.mw-howto-panel.mw-news-panel',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', 'What\'s New'), h('span.mw-head-spacer')),
        h('div.mw-scroll', NEWS.map((n, idx) => h('details.mw-news', {
          class: unread.has(n.id) ? 'is-unread' : '',
          open: idx === 0 || unread.has(n.id),
        },
        h('summary.mw-news-head',
          h('h3.mw-news-title', n.title),
          h('span.mw-news-date', n.date),
          unread.has(n.id) ? h('span.mw-new-badge', 'New') : null),
        h('ul.mw-news-list', n.items.map((t) => h('li', t)))))),
      ),
    );
    return { el, focus: backBtn, onEscape: () => go('title') };
  }

  // ---------------------------------------------------------- career

  function careerScreen() {
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
    recordCampaign(chaptersDone()); // chapters finished before their achievements existed
    const progNow = getProgression();
    const maxMastery = Math.max(1, ...Object.entries(progNow.pantheonXp || {}).map(([pid, xp]) => pantheonMastery(pid, xp).level));
    recordProgression({
      upgrades: Object.keys(progNow.upgrades || {}).length,
      stars: totalStars(progNow),
      mastery: maxMastery,
    });
    const c = getCareer();
    const unseen = new Set(c.unseen);
    markSeen(); // the "New" badges show this time only
    const el = h('div.mw-center-screen.mw-wide-screen',
      h('section.mw-panel.mw-howto-panel.mw-career-panel',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', `Career of ${getSettings().name}`), h('span.mw-head-spacer')),
        h('div.mw-scroll', renderCareerContent(c, unseen, onReplay ? renderReplays({ onWatch: (what) => onReplay(what), toast }) : null, {
          onInspectPantheon: (id) => openPantheonPicker({
            host: root,
            current: id,
            title: 'Pantheons',
            activeRealm: showcaseRealm,
            onShowcase: (rid) => setShowcaseRealm(rid),
          }),
        }),
          h('p.mw-hint', 'Saved locally in this browser · Matches count on completion or after 1 min.')),
      ),
    );
    return { el, focus: backBtn, onEscape: () => go('title') };
  }

  // ---------------------------------------------------------- settings

  function settingsScreen() {
    const s = getSettings();
    const nameInput = h('input.mw-input', {
      type: 'text',
      maxLength: 20,
      value: s.name,
      'aria-label': 'Player name',
      onchange: () => {
        nameInput.value = saveSettings({ name: nameInput.value }).name;
      },
    });
    const volValue = h('output.mw-range-value', `${Math.round(s.volume * 100)}%`);
    const volume = h('input.mw-range', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: String(Math.round(s.volume * 100)),
      'aria-label': 'Sound effects volume',
      oninput: () => {
        saveSettings({ volume: Number(volume.value) / 100 });
        volValue.textContent = `${volume.value}%`;
        volume.style.setProperty('--fill', `${volume.value}%`);
      },
    });
    volume.style.setProperty('--fill', `${volume.value}%`);
    // The spoken lines: their own slider, on top of the sound effects (src/audio/sfx.js puts them on a bus of their own).
    const voiceOut = h('output.mw-range-value', `${Math.round(s.voiceVolume * 100)}%`);
    const voiceRange = h('input.mw-range', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: String(Math.round(s.voiceVolume * 100)),
      'aria-label': 'Voices volume',
      oninput: () => {
        saveSettings({ voiceVolume: Number(voiceRange.value) / 100 });
        voiceOut.textContent = `${voiceRange.value}%`;
        voiceRange.style.setProperty('--fill', `${voiceRange.value}%`);
      },
    });
    voiceRange.style.setProperty('--fill', `${voiceRange.value}%`);
    const testSounds = ['horn', 'heal', 'lightning', 'summon_god', 'building_complete'];
    let testIdx = 0;
    const testBtn = h('button.mw-btn.mw-btn--small.mw-silent', { type: 'button', onclick: () => {
      sfx.unlock();
      sfx.setVolume(getSettings().volume);
      const n = testSounds[testIdx++ % testSounds.length];
      if (!sfx.play(n)) setTimeout(() => sfx.play(n), 60);
    } }, '♪ Test sound');

    // The music: its own volume and mute (the sound effects keep theirs), and a way to hear each pantheon's
    // score without starting a match. Leaving Settings goes back to the title music (see go()).
    const musicOut = h('output.mw-range-value');
    const musicRange = h('input.mw-range', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: String(Math.round(s.musicVolume * 100)),
      'aria-label': 'Music volume',
      oninput: () => {
        const v = Number(musicRange.value) / 100;
        // Moving the slider is asking to hear the music: it lifts a mute too.
        saveSettings(v > 0 && getSettings().musicMuted ? { musicVolume: v, musicMuted: false } : { musicVolume: v });
        renderMusic();
      },
    });
    const muteBtn = h('button.mw-btn.mw-btn--small', { type: 'button', onclick: () => {
      saveSettings({ musicMuted: !getSettings().musicMuted });
      renderMusic();
    } });
    const renderMusic = () => {
      const m = getSettings();
      const pct = Math.round(m.musicVolume * 100);
      musicOut.textContent = `${pct}%`;
      musicRange.style.setProperty('--fill', `${pct}%`);
      musicRange.classList.toggle('is-muted', m.musicMuted);
      muteBtn.textContent = m.musicMuted ? 'Unmute' : 'Mute';
      muteBtn.setAttribute('aria-pressed', String(m.musicMuted));
    };
    renderMusic();
    const previewThemes = [['menu', 'Title screen'], ...PANTHEON_LIST.map((p) => [p.id, p.name])];
    let previewIdx = 0;
    let previewMood = -1;
    const previewName = h('span.mw-music-listen-name', previewThemes[0][1]);
    const moodBtns = PREVIEW_MOODS.map(([label], i) => h('button.mw-seg', { type: 'button', dataset: { mood: String(i) }, onclick: () => {
      previewMood = i;
      playPreview();
    } }, label));
    const playPreview = () => {
      previewName.textContent = previewThemes[previewIdx][1];
      moodBtns.forEach((b, i) => b.classList.toggle('is-active', i === previewMood));
      previewMusic(previewThemes[previewIdx][0], PREVIEW_MOODS[Math.max(0, previewMood)][1]);
    };
    const stepPreview = (d) => {
      previewIdx = (previewIdx + previewThemes.length + d) % previewThemes.length;
      playPreview();
    };
    const preview = h('div.mw-music-listen',
      h('span.mw-music-listen-label', 'Listen'),
      h('button.mw-btn.mw-btn--small', { type: 'button', 'aria-label': 'Previous theme', onclick: () => stepPreview(-1) }, '‹'),
      previewName,
      h('button.mw-btn.mw-btn--small', { type: 'button', 'aria-label': 'Next theme', onclick: () => stepPreview(1) }, '›'),
      h('div.mw-segmented', moodBtns));

    const qualities = QUALITY_OPTIONS;
    const qDesc = h('div.mw-field-note');
    const qBtns = qualities.map(([id, label]) => h('button.mw-seg', { type: 'button', dataset: { q: id }, onclick: () => {
      saveSettings({ quality: id });
      renderQ();
    } }, label));
    const renderQ = () => {
      const q = getSettings().quality;
      qBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.q === q));
      qDesc.textContent = qualities.find((x) => x[0] === q)?.[2] || '';
    };
    renderQ();

    const tDesc = h('div.mw-field-note');
    const tBtns = TIME_OF_DAY_OPTIONS.map(([id, label]) => h('button.mw-seg', { type: 'button', dataset: { t: id }, onclick: () => {
      saveSettings({ timeOfDay: id });
      renderT();
    } }, label));
    const renderT = () => {
      const t = getSettings().timeOfDay;
      tBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.t === t));
      tDesc.textContent = timeOfDayNote(t);
    };
    renderT();

    const offs = [];
    // Game speed (matches against the computer) and the size of the in-game interface.
    const segField = (key, options) => {
      const note = h('div.mw-field-note');
      const btns = options.map(([id, label]) => h('button.mw-seg', { type: 'button', dataset: { v: id }, onclick: () => {
        saveSettings({ [key]: id });
        render();
      } }, label));
      const render = () => {
        const v = getSettings()[key];
        btns.forEach((b) => b.classList.toggle('is-active', b.dataset.v === v));
        note.textContent = optionNote(options, v);
      };
      render();
      offs.push(onSettingsChange((_st, changed) => { if (changed.includes(key)) render(); }));
      return [h('div.mw-segmented', btns), note];
    };

    // Alerts (src/game/alerts.js) and what a background tab does about them (src/ui/tab-attention.js).
    const aNote = h('div.mw-field-note');
    const aBtns = ALERT_OPTIONS.map(([id, label]) => h('button.mw-seg', { type: 'button', dataset: { a: id }, onclick: () => {
      saveSettings({ alerts: id });
      renderA();
    } }, label));
    const renderA = () => {
      const a = getSettings().alerts;
      aBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.a === a));
      aNote.textContent = alertNote(a);
    };
    renderA();

    const wNote = h('div.mw-field-note');
    const wBtns = TAB_ALERT_OPTIONS.map(([id, label]) => h('button.mw-seg', { type: 'button', dataset: { w: id }, onclick: async () => {
      const got = await chooseTabAlerts(id); // 'notify' asks the browser for permission first
      if (got !== null) renderW(got !== id ? id : null); // (null: picked again meanwhile, that pick stands)
    } }, label));
    const renderW = (refused = null) => {
      const w = getSettings().tabAlerts;
      wBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.w === w));
      wNote.textContent = refused ? tabAlertNote(refused, notificationState(), true) : tabAlertNote(w);
    };
    renderW();

    const toggle = (key, label, note, invert = false) => {
      const input = h('input', { type: 'checkbox', checked: invert ? !getSettings()[key] : !!getSettings()[key], onchange: () => saveSettings({ [key]: invert ? !input.checked : input.checked }) });
      return h('label.mw-toggle', input, h('span.mw-toggle-track', { 'aria-hidden': 'true' }, h('span.mw-toggle-knob')), h('span.mw-toggle-text', h('span', label), note ? h('small', note) : null));
    };
    const keyPanel = buildKeyPanel(); // the camera and command card keys (src/ui/key-panel.js)
    const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
    const pages = settingsPages([
      ['general', 'General', [
        h('label.mw-field.mw-srow', h('span.mw-label', 'Player name'), h('div.mw-sctrl', nameInput, h('span.mw-field-note', 'Shown in online lobbies.'))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Game speed'), h('div.mw-sctrl', ...segField('gameSpeed', GAME_SPEED_OPTIONS))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Camera speed'), h('div.mw-sctrl', ...segField('scrollSpeed', SCROLL_SPEED_OPTIONS))),
        h('div.mw-field', h('span.mw-label', 'Gameplay'),
          h('div.mw-toggle-grid',
            toggle('edgeScroll', 'Edge scrolling', 'Pan camera at screen edges.'),
            toggle('showAllBars', 'Always show health bars', 'Else hold Alt to reveal.'),
            toggle('tipsDismissed', 'Getting-started tips', 'New-player match checklist.', true),
            toggle('hints', 'Gameplay tips', 'Occasional tactical tips.'),
            toggle('aiChat', 'AI chatter', 'In-match pantheon taunts.'),
            toggle('aiVoices', 'AI voices', 'Spoken AI dialogue.'),
          ),
        ),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Alerts'), h('div.mw-sctrl', h('div.mw-segmented', aBtns), aNote)),
        h('div.mw-field.mw-srow', h('span.mw-label', 'When this tab is in the background'), h('div.mw-sctrl', h('div.mw-segmented', wBtns), wNote)),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Intro film'),
          h('div.mw-sctrl',
            h('div.mw-intro-ctrl',
              toggle('narration', 'Narration', browserSpeech() || sfx.supported ? 'Spoken intro captions.' : 'Captions only in this browser.'),
              onIntro ? h('button.mw-btn.mw-btn--small.mw-silent.mw-intro-watch', { type: 'button', onclick: () => onIntro('settings') }, '▶ Watch it now') : null),
            h('span.mw-field-note', 'Plays on launch · Esc skips anytime.'))),
      ]],
      ['look', 'Graphics', [
        h('div.mw-field.mw-srow', h('span.mw-label', 'Graphics quality'), h('div.mw-sctrl', h('div.mw-segmented', qBtns), qDesc)),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Time of day'), h('div.mw-sctrl', h('div.mw-segmented', tBtns), tDesc)),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Screen shake'), h('div.mw-sctrl', ...segField('screenShake', SCREEN_SHAKE_OPTIONS))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Frame rate limit'), h('div.mw-sctrl', ...segField('frameCap', FRAME_CAP_OPTIONS))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Interface size'), h('div.mw-sctrl', ...segField('uiScale', UI_SCALE_OPTIONS))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Team colours'), h('div.mw-sctrl', ...segField('teamColors', TEAM_COLOR_OPTIONS))),
        h('div.mw-field', h('span.mw-label', 'Display toggles'),
          h('div.mw-toggle-grid',
            toggle('weather', 'Weather', 'Rain, snow, and forest mist.'),
            toggle('liveMenu', 'Live title screen', '3D village diorama behind menus.'),
            toggle('showFps', 'Show frame rate', 'FPS and frame-time readout.'),
          )),
      ]],
      ['sound', 'Audio', [
        h('div.mw-field.mw-srow', h('span.mw-label', 'Sound effects'),
          h('div.mw-sctrl', h('div.mw-range-row', volume, volValue, testBtn))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Voices'),
          h('div.mw-sctrl', h('div.mw-range-row', voiceRange, voiceOut), h('span.mw-field-note', 'Narrator, campaign voice, and AI taunts.'))),
        h('div.mw-field.mw-srow', h('span.mw-label', 'Music'),
          h('div.mw-sctrl', h('div.mw-range-row', musicRange, musicOut, muteBtn), preview, h('span.mw-field-note', 'Adaptive pantheon score · swells in battle.'))),
      ]],
      ['keys', 'Keys', [
        h('div.mw-field.mw-srow', h('span.mw-label', 'Command keys'), h('div.mw-sctrl', ...segField('cardKeys', CARD_KEY_OPTIONS))),
        h('div.mw-field', h('span.mw-label', 'Key bindings'), keyPanel.el),
      ]],
    ]);
    const el = h('div.mw-center-screen',
      h('section.mw-panel.mw-form-panel.mw-settings',
        h('header.mw-panel-head', backBtn, h('h2.mw-h2', 'Settings'), h('span.mw-head-spacer')),
        pages.tabs,
        ...pages.pages,
        h('p.mw-hint.mw-saved-note', '✓ Saved automatically. ',
          h('button.mw-link.mw-restore-defaults', { type: 'button', title: 'Reset settings (keeps player name and key bindings)', onclick: () => {
            confirmModal({
              title: 'Restore Default Settings',
              text: 'Reset all settings to defaults? Your name and key bindings stay unchanged.',
              confirmLabel: 'Restore Defaults',
              onConfirm: () => {
                restoreDefaults();
                go('settings');
                toast('Settings restored to defaults.', 'info', 2600);
              },
            });
          } }, 'Restore defaults')),
      ),
    );
    return { el, focus: backBtn, onEscape: () => go('title'), cleanup: () => { unsubAll(offs); keyPanel.dispose(); } };
  }

  // ------------------------------------------------------------ public

  const menu = {
    root,
    go,
    toast,
    /**
     * Pin a warning to the title and Join screens (null clears it), e.g. when the browser lacks WebGL 2 or the
     * device has only a touch screen (main.js).
     */
    setNotice(text) {
      titleNotice = text || null;
      if (current && (current.name === 'title' || current.name === 'join')) go(current.name, current.opts);
    },
    /** Show a screen. Closes the last match's lobby unless opts.keepLobby. */
    show(screen = 'title', opts = {}) {
      if (launchedLobby && !opts.keepLobby) {
        closeLobby(launchedLobby);
        launchedLobby = null;
      }
      root.hidden = false;
      if (!live.shown) backdrop.start();
      live.start();
      go(screen, opts);
    },
    hide() {
      if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      if (current && current.cleanup) {
        const fn = current.cleanup;
        current.cleanup = null;
        try {
          fn();
        } catch (err) {
          console.warn('[menu] screen cleanup failed', err);
        }
      }
      root.hidden = true;
      backdrop.stop();
      live.stop();
      root.querySelectorAll('.mw-overlay, .mw-popover').forEach((el) => el.remove());
    },
    get screen() {
      return current ? current.name : null;
    },
  };
  instance = menu;

  if (hidden) {
    root.hidden = true;
    return menu;
  }
  const joinCode = params.get('join');
  root.hidden = false;
  backdrop.start();
  live.start();
  if (joinCode) go('join', { code: joinCode });
  else go('title');
  return menu;
}
