// Game controller (DESIGN 11): builds the session (HostSession with the World
// and AIs, or ClientSession), the 3D renderer, the HUD and the input
// controller; runs the frame loop; turns view-state events into sounds and HUD
// messages; handles waiting for the host, pause in single player, game over,
// the host leaving, chat, and a full teardown back to the menu. The host records
// the match (src/game/replay.js) and keeps it at the end; a replay plays in a Game
// of its own, built on a ReplaySession instead of a live one (DESIGN 9.5).
//
//   const game = new Game({ launch, settings, onExit });   // launch from the menu
//   await game.ready;                                      // view is up
//   game.quitToMenu();                                     // teardown + onExit()
import { HostSession, ClientSession } from '../net/session.js';
import { createWorld } from '../sim/world.js';
import { getSettings, onSettingsChange } from '../settings.js';
import { SHAKE_SCALE } from '../ui/speed-options.js';
import { sfx } from '../audio/sfx.js';
import { GameAudio, hearingScale, effectSound, playCombatSound, updateWorldAmbience, playAmbientWorkerSound } from './game-audio.js';
import { GAME_SPEEDS, PEACE_NAME, UI_SCALES } from '../config.js';
import { edgeName } from '../sim/survival.js';
import { UNITS, BUILDINGS, buildingIcon, getPantheon } from '../data/index.js';
import { LANDSCAPES } from '../data/landscapes.js';
import { POWERS, isHarmfulPower } from '../data/powers.js';
import { MARKS, MARK_SEND_RATE } from '../data/marks.js';
import { Hud } from '../ui/hud.js';
import { Overlays } from '../ui/hud-overlays.js';
import { el } from '../ui/hud-dom.js';
import { InputController } from '../ui/input.js';
import { Selection } from '../ui/hud-selection.js';
import { tierName, RESOURCE_ICONS, underAttackText } from '../ui/hud-data.js';
import { loadingHint, hintParts } from '../ui/hint-data.js';
import { TabAttention } from '../ui/tab-attention.js';
import { AlertEngine } from './alerts.js';
import { MomentumTracker } from './momentum.js';
import { getBoon, ASCENSION_MUTATOR_BY_ID } from '../data/progression.js';
import { dialogueSpeaker } from '../data/saga-lore.js';
import { claimMatchRewards, getProgression, totalStars } from './progression.js';
import { pantheonMastery } from '../data/progression.js';
import { recordBountyProgress } from './bounties.js';
import { Chronicle } from './chronicle.js';
import { MusicDirector } from './music-director.js';
import { music } from '../audio/music.js';
import { MSG, REASONS, RateLimiter, sanitizeName, sanitizeReason, makeRoomCode } from '../net/protocol.js';
import { TeamMarks } from './team-marks.js';
import { readTicket, saveTicket, clearTicket, saveTally, saveView, readView, saveNext } from '../net/rejoin-ticket.js';
import { CareerTracker } from './career-tracker.js';
import { getCareer } from './career.js';
import { recordTutorial, recordCampaign, recordProgression } from './career.js';
import { TutorialDirector } from './tutorial.js';
import { SlowFrameWatch } from './slow-hint.js';
import { isSoftwareGl, afterDraw } from '../render/software-gl.js';
import { FrameCap, FpsMeter, FRAME_CAP_MS } from './frame-pace.js';
import { PhotoMode, PHOTO_TIMES, PHOTO_WEATHERS, saveCanvas } from '../ui/photo-mode.js';
import { isTutorial } from '../sim/tutorial.js';
import { recordDaily, dailyChallenge } from './daily.js';
import { scoreOf } from '../data/score.js';
import { medalFor } from '../data/medals.js';
import { missionOf } from '../sim/campaign.js';
import { nextMission } from '../data/campaign.js';
import { CampaignVoice } from './campaign-voice.js';
import { recordMission, chaptersDone } from './campaign-progress.js';
import { ReplayRecorder, sanitizeReplay, MAX_HANDOFF_REPLAY_COMMANDS } from './replay.js';
import { saveReplay } from './replay-store.js';
import { ReplaySession } from './replay-session.js';
import { ReplayBar } from '../ui/hud-replay.js';
import { MatchSaver, loadSaveGame, isSettled, packView, restoreView, settleMatch } from './game-saves.js';
import { AUTO_SLOT } from './save-store.js';
import { buildMatchup, buildMissionCard, missionCardSpec, buildTutorialCard } from '../ui/match-loading.js';
import { FallTracker, endingWords, ENDING_MS, ENDING_DISTANCE } from './match-end.js';

export { hearingScale, effectSound };

const BREACH_MESSAGE_MS = 6000; // between two "wall breached" messages
const MAX_DT = 0.1;
const MAX_ERRORS = 20; // frame faults kept in game.errors (a fault that repeats every frame must not pile up)

/**
 * `?tod=night` (or golden, day, dusk, dawn, cycle, or an hour such as 18.5) on the page's
 * address holds that time of day for this page load, whatever the setting says: for screenshots
 * and for looking at one light on purpose. Null when absent.
 */
export function queryTimeOfDay() {
  try {
    const v = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('tod') : null;
    return v ? v.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Each match draws on a new copy of the page's canvas, so it starts with a fresh
 * WebGL context (the old one is freed when its renderer is disposed).
 */
function freshCanvas(old) {
  if (!old || typeof old.cloneNode !== 'function' || typeof old.replaceWith !== 'function') return old;
  const canvas = old.cloneNode(false);
  old.replaceWith(canvas);
  return canvas;
}

// In a browser, fetch the renderer's code (Three.js and the models, about 3 MB) in an idle
// moment once this module is in (main.js loads it while the player is in the menu), so Start
// does not sit on an empty screen waiting for it. A failure is ignored: init() asks again.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const warm = () => import('../render/game-renderer.js').catch(() => {});
  if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 4000 });
  else setTimeout(warm, 1500);
}

const GRAPHICS_FAILURE = /webgl|rendering context|getcontext|shader|framebuffer/i;
const LOADING_FAILURE = /dynamically imported module|importing a module script|failed to fetch|networkerror|load failed/i;

/**
 * What the player sees when a match cannot start: a sentence in plain words
 * and the raw message (one short line, for bug reports).
 * @returns {{ text: string, detail: string }}
 */
export function describeStartFailure(err) {
  const detail = sanitizeReason(err && err.message ? err.message : err, '');
  let text = 'Something went wrong while setting up the match. Go back to the menu and try again; if it keeps happening, reload the page.';
  if (GRAPHICS_FAILURE.test(detail)) text = 'Your browser could not start 3D graphics. Check that hardware acceleration is on, or try another browser.';
  else if (LOADING_FAILURE.test(detail)) text = 'Some of the game files could not be loaded. Check your internet connection and reload the page.';
  return { text, detail };
}

/**
 * The loading screen's matchup line: the sides by team ("Greek & Hindu vs Norse & Celtic"), then the landscape.
 * Empty for a campaign mission or the guided first match (they have their own briefings).
 */
export function matchupLine(setup) {
  if (!setup || !Array.isArray(setup.players) || !setup.players.length || typeof setup.campaign === 'string' || setup.tutorial) return '';
  const teams = new Map();
  for (const p of setup.players) {
    const key = p.team ?? `solo${p.index}`;
    const pan = p.pantheon ? getPantheon(p.pantheon) : null;
    if (!teams.has(key)) teams.set(key, []);
    teams.get(key).push(pan && pan.name ? pan.name : 'Unknown');
  }
  const sides = [...teams.values()].map((names) => names.join(' & ')).join(' vs ');
  const land = LANDSCAPES.find((l) => l.id === (setup.landscape || 'classic'));
  return land ? `${sides} · ${land.name}` : sides;
}

/** The loading screen's tip: "Tip: …" with the keys drawn as <kbd>. */
function loadingTip(text) {
  const p = document.createElement('p');
  p.style.cssText = 'max-width:36em;margin:0;padding:0 1em;text-align:center;font:italic 400 16px/1.5 var(--mw-font-body);'
    + 'letter-spacing:0;text-transform:none;color:var(--mw-ink-dim)';
  p.append('Tip: ', ...hintParts(text).map((part) => {
    if (typeof part === 'string') return part;
    const key = document.createElement('kbd');
    key.textContent = part.key;
    return key;
  }));
  return p;
}

/** AI players that never move: for clients, which run no AI, and the fallback when the AI module is missing. */
const idleAI = () => ({ tick() {} });

/** The AI module's { createAI, createVoices }, or null when src/ai/ai.js cannot be loaded. */
async function loadAI() {
  try {
    const mod = await import('../ai/ai.js');
    if (typeof mod.createAI === 'function') return { createAI: mod.createAI, createVoices: typeof mod.createVoices === 'function' ? mod.createVoices : null };
    console.warn('[game] src/ai/ai.js has no createAI; AI players will stand still.');
  } catch (err) {
    console.warn('[game] AI module unavailable; AI players will stand still.', err && err.message ? err.message : err);
  }
  return null;
}

/** Is a chat line shown? An AI's in-character line (DESIGN 10.1) only while the AI chatter setting is on. */
export function showChatLine(line) {
  return !(line && line.voice) || getSettings().aiChat !== false;
}

/** A single-player match: this machine hosts it and no other human seat exists in the match. */
function isSolo(s) {
  // (A new host after a migration, still waiting for the others to reconnect, is not alone: DESIGN 7.)
  if (!s || !s.isHost || !s.ticker || s.stopped) return false;
  if (s.waiting && s.waiting.size) return false;
  if (s.clients && s.clients.size > 0) return false;
  const players = s.setup && Array.isArray(s.setup.players) ? s.setup.players : null;
  if (players && players.some((p, i) => p && p.kind === 'human' && (p.index ?? i) !== s.myIndex)) return false;
  return true;
}

/** Game seconds into a match before closing the tab asks first: a match just begun has nothing to lose. */
export const LEAVE_ASK_AFTER = 30;

/**
 * Should closing the tab (or going back) ask "Leave site?" first? While a match is being played: not a replay, not
 * over for this player, past its first LEAVE_ASK_AFTER seconds. (A solo match is also autosaved as the page goes.)
 */
export function leaveNeedsAsking(game) {
  if (!game || game.disposed || game.ended || game.replay) return false;
  const vs = game.viewState;
  if (!vs || vs.gameOver || (vs.me && vs.me.defeated)) return false;
  return Number.isFinite(vs.time) && vs.time >= LEAVE_ASK_AFTER;
}

/** Let the browser paint once (a timer covers a hidden tab, where frames do not run). */
function nextPaint() {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, 100);
    if (typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() => {
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0);
    });
  });
}

/** The career's id of an online game this client can rejoin (its token), or null. */
export function rejoinMatchId(launch) {
  return launch && launch.role === 'client' && launch.rejoin ? `rejoin:${launch.rejoin}` : null;
}

/** Forget the rejoin ticket of a client's game (DESIGN 7): it is over, or cannot be rejoined. */
function dropTicket(launch) {
  if (launch && launch.role === 'client' && launch.rejoin) clearTicket(undefined, launch.rejoin);
}

/** Forget the ticket a host keeps into its heir's room (DESIGN 7): the game ended, or nobody carries it on. */
function dropHostTicket(token) {
  if (token) clearTicket(undefined, token);
}

/**
 * The ending (match-end.js): the camera glides to where the match was decided and the result is carved
 * across the screen, then `show` brings the game-over screen. Without a HUD that can play it (tests, a
 * replay) the screen follows after a short pause for the last explosions.
 */
function startEnding(game, info, show) {
  const hud = game.hud;
  if (!hud || typeof hud.showEnding !== 'function') {
    setTimeout(show, 1200);
    return;
  }
  const cam = game.renderer && game.renderer.camera;
  const at = game.falls ? game.falls.focus(info.result, game.viewState.myTeam) : null;
  if (cam && at) {
    cam.centerOn(at.x, at.y, true);
    if (cam.goalDistance > ENDING_DISTANCE) cam.setDistance(ENDING_DISTANCE);
  }
  if (game.selection && typeof game.selection.set === 'function') game.selection.set([]); // no rings or panel over the moment
  game.ending = hud.showEnding(endingWords(info), info.result, ENDING_MS, show);
}

export class Game {
  /**
   * @param {object} o
   * @param {object} [o.launch] from the menu: { role: 'host'|'client', setup, myIndex, conns | conn, lobby }
   * @param {object} [o.session] an already built HostSession / ClientSession (instead of launch)
   * @param {object} [o.settings] getSettings()
   * @param {(info?: { notice?: string }) => void} [o.onExit] called after teardown (main.js shows the menu, and `notice` as a toast)
   * @param {() => void} [o.onRematch] Play Again: starts a new game with the same lobby (games against the computer only)
   * @param {(to: object) => void} [o.onRematchOnline] an online game's Rematch (DESIGN 7), after this Game is torn down: the
   *   host goes to its room's lobby ({ lobby }), a client joins it ({ join: { roomCode, token, transport, name } }) (main.js)
   * @param {() => void} [o.onStepUp] a game against Easy computer players only: Play on Normal, the same lobby on Normal (main.js)
   * @param {() => void} [o.onPlayVsAI] the guided first match's next step: a Play vs AI lobby on Easy (main.js)
   * @param {(id: string) => void} [o.onNextMission] a campaign mission won: open the next one's briefing (main.js)
   * @param {() => void} [o.onRejoin] a client that lost its link: leave this Game and connect to the room again (main.js)
   * @param {object} [o.replay] play a replay instead of a match: { record (sanitizeReplay), startAt?, viewer?, speed?, camera? }
   * @param {(record: object, opts?: object) => void} [o.onReplay] watch a replay (main.js tears this Game down and
   *   builds the replay's): the game-over screen's Watch Replay, and a replay going back in time
   * @param {(slot: string, leave: (launch: object) => void) => Promise<void>} [o.onLoad] the F10 menu's Load Game
   *   (main.js): reads the slot (rejecting with a message to show), calls leave(launch) and starts the loaded game
   * @param {HTMLElement} [o.root] #game-root (with #game-canvas and #hud-root)
   * @param {Function} [o.createAI] override the AI factory (tests)
   * @param {Function} [o.createVoices] the AIs' chat lines with that override (tests; src/ai/voice.js)
   * @param {Function} [o.Renderer] override the renderer class (tests)
   */
  constructor({ launch = null, session = null, settings = null, onExit = null, onRematch = null, onRematchOnline = null, onStepUp = null, onPlayVsAI = null, onNextMission = null, onWarCouncil = null, onRejoin = null, onLoad = null, replay = null, onReplay = null, root = null, createAI = null, createVoices = null, Renderer = null } = {}) {
    this.launch = launch;
    this.replay = replay && replay.record ? replay : null;
    this.onReplay = onReplay;
    this.recorder = null; // ReplayRecorder: this match, kept for a replay at its end (the host only)
    this.replayRecord = null; // the finished recording
    this.replayBar = null;
    this.session = session;
    this.settings = settings || getSettings();
    this.onExit = onExit;
    this.onRematch = onRematch;
    this.onRematchOnline = onRematchOnline;
    this.onPlayVsAI = onPlayVsAI;
    this.onStepUp = onStepUp;
    this.rematchRoom = null; // a client: the room the host opened again for the rematch
    this.rematchAsked = false; // a client asked the host for a rematch and waits for its room
    this.rematchClosed = false; // a client: the host left without a rematch
    this.onNextMission = onNextMission;
    this.onWarCouncil = onWarCouncil;
    this.onRejoin = onRejoin;
    this.myBuildingsLost = 0;
    this.myGodsSummoned = 0;
    this.myBoonsChosen = 0;
    this.myRelicsHoused = 0;
    this.onLoad = onLoad;
    this.root = root || document.getElementById('game-root');
    this.canvas = freshCanvas(this.root.querySelector('#game-canvas') || this.root.querySelector('canvas'));
    this.hudRoot = this.root.querySelector('#hud-root');
    this.renderer = null;
    this.hud = null;
    this.input = null;
    this.selection = null;
    this.viewState = null;
    this.marks = new TeamMarks(); // the pings and markers standing on this screen (mine and my teammates')
    this.markLimit = new RateLimiter(...MARK_SEND_RATE);
    this.raf = 0;
    this.softwareGl = false;
    this.cancelAfterDraw = null;
    this.lastFrame = 0;
    this.disposed = false;
    this.paused = false;
    this.keyPaused = false; // paused with the Pause key against the computer (toggleKeyPause): the camera stays free
    this.netPause = null; // an online game paused for everyone (session.pause), or null
    this.sessionOffs = []; // listeners on the current session (a new host replaces it, DESIGN 7)
    this.handoffLobby = null; // the room this browser opened after taking the game over from its host
    this.keepLobby = false; // true when handing launch.lobby back to the menu on online rematch
    this.migrating = false; // following the game to its new host
    this.migrateAbort = null; // AbortController for an in-flight host migration
    this.leaving = false; // the host is handing the game over before it goes back to the menu
    this.myToken = (launch && launch.rejoin) || null; // this browser's rejoin token of an online game (DESIGN 7)
    this.solo = false; // a match against the computer, so the game speed applies (set at start)
    this.speed = 1; // game seconds per real second (applySpeed)
    this.showAllBarsHeld = false;
    this.overShown = false;
    this.ended = false;
    this.defeatSounded = false;
    this.loadingEl = null;
    this.fadingLoadingEl = null;
    this.recentChatKeys = [];
    this.recentMarkKeys = [];
    this.dedupUntil = 0;
    this.failed = false;
    this.bareHud = false;
    this.tab = null; // TabAttention: the flashing title of a tab left in the background
    this.alerts = null; // AlertEngine
    this.momentum = null; // MomentumTracker: combat killstreak & heroic feat callouts
    this.chronicle = null; // Chronicle: the match's numbers over time, for the game-over screen
    this.director = null; // MusicDirector: the match's tension, as the music's intensity
    this.career = null; // CareerTracker: this match's facts for the career and the achievements
    this.dailyCounted = false; // a daily challenge's score is kept once (countDaily)
    this.tutorial = null; // TutorialDirector: the objectives of the guided first match (src/game/tutorial.js)
    this.mission = null; // the campaign mission this match plays (src/data/campaign.js), its objectives run in the sim
    this.voice = null; // CampaignVoice: the mission's narrator
    this.saver = null; // MatchSaver: Save Game, Save & Quit and the autosave of a solo match (src/game/game-saves.js)
    this.offs = [];
    this.lastAmbient = 0;
    this.lastBreach = -BREACH_MESSAGE_MS;
    this.stats = { frames: 0, cpuMs: 0, maxMs: 0, renderMs: 0, hudMs: 0, last: [] };
    this.errors = [];
    if (typeof window !== 'undefined') window.__game = this;
    this.ready = this.init({ createAI, createVoices, Renderer }).catch((err) => {
      console.error('[game] failed to start', err);
      this.fail(err);
      throw err;
    });
    this.ready.catch(() => {});
  }

  get myIndex() {
    return this.session ? this.session.myIndex : -1;
  }

  get setup() {
    return this.session ? this.session.setup : null;
  }

  // ---------------------------------------------------------------- startup

  async init({ createAI, createVoices, Renderer }) {
    this.root.hidden = false;
    this.setLoading(true);
    // Only a launch that runs the match here needs the AI module (a client's host runs the AIs).
    const needsAI = !createAI && !this.session && !this.replay && !(this.launch && this.launch.role === 'client');
    const resume = (!this.session && this.launch && this.launch.resume) || null; // a saved game to carry on (DESIGN 9.4)
    const [loadedAI, RendererClass, saveGame] = await Promise.all([
      createAI ? Promise.resolve({ createAI, createVoices }) : needsAI ? loadAI() : Promise.resolve({ createAI: idleAI, createVoices: null }),
      Renderer ? Promise.resolve(Renderer) : import('../render/game-renderer.js').then((m) => m.GameRenderer),
      resume ? loadSaveGame() : null,
    ]);
    if (this.disposed) return;
    const aiFailed = needsAI && !loadedAI;
    let resumed = null; // the loaded save's extras
    const aiFactory = (loadedAI && loadedAI.createAI) || idleAI;
    const voiceFactory = (loadedAI && loadedAI.createVoices) || null;

    if (!this.session && this.replay) {
      const r = this.replay;
      this.session = new ReplaySession({ record: r.record, createWorld, startAt: r.startAt || 0, viewer: r.viewer ?? -1, speed: r.speed || 1, keyframes: r.keyframes || null });
      if (r.paused) this.session.userPaused = true;
      this.session.onRestart = (tick) => this.replayFrom(tick);
    }
    if (!this.session) {
      const l = this.launch;
      if (!l || !l.setup) throw new Error('Game needs a launch or a session.');
      if (l.role === 'client') this.session = new ClientSession({ setup: l.setup, myIndex: l.myIndex, conn: l.conn });
      else if (resume) {
        // The world and the computer players' minds come from the save; a missing mind starts afresh.
        const loaded = saveGame.unpackMatch(resume);
        resumed = loaded.extra;
        this.session = new HostSession({
          setup: loaded.world.setup, myIndex: l.myIndex ?? 0, conns: new Map(), resumed: true, createVoices: voiceFactory,
          createWorld: () => loaded.world,
          createAI: (world, index, difficulty, opts) => loaded.ais.get(index) || aiFactory(world, index, difficulty, opts),
        });
      } else this.session = new HostSession({ setup: l.setup, myIndex: l.myIndex ?? 0, conns: l.conns || new Map(), createWorld, createAI: aiFactory, createVoices: voiceFactory });
    }
    const session = this.session;
    // An online host takes back players who dropped out (DESIGN 7): the lobby checks their token, the session seats them.
    const lobby = this.launch && this.launch.lobby;
    if (session.isHost && lobby && typeof lobby.setRejoinHandler === 'function' && typeof session.rejoin === 'function') {
      lobby.setRejoinHandler((index, conn) => session.rejoin(index, conn));
      this.offs.push(() => lobby.setRejoinHandler(null));
      // ...and should this browser leave, the game goes on in another player's (host migration).
      if (lobby.online && lobby.started && typeof lobby.gameTokens === 'function' && lobby.hostToken) {
        this.myToken = lobby.hostToken;
        this.prepareHandoff(session, lobby.gameTokens(), lobby.roomCode);
      }
    }
    this.viewState = session.viewState;
    this.selection = new Selection(this.viewState);
    // The guided first match (DESIGN 9.2): its objectives, read from the view and the selection; the HUD shows them.
    if (isTutorial(session.setup) && session.isHost && !this.replay) {
      this.tutorial = new TutorialDirector({ viewState: this.viewState, getSelection: () => this.selection.ids, onStep: (next, i, done) => this.onTutorialStep(next, done) });
    }

    // A campaign mission (DESIGN 5.16): the sim runs its objectives; the HUD shows them and the narrator says its lines.
    this.mission = missionOf(session.setup);
    if (this.mission) {
      this.voice = new CampaignVoice({ mission: this.mission, parts: ['victory', 'events'] });
      this.offs.push(() => this.voice.stop());
    }
    // Event audio, ambience, and AI taunts (src/game/game-audio.js; disposed in Game.dispose).
    this.audio = new GameAudio(this);
    this.taunts = this.audio.taunts;
    this.audio.preloadTaunts(session.setup, this.viewState);

    this.hud = new Hud({ root: this.hudRoot, game: this });
    // Photo mode (src/ui/photo-mode.js): the interface and the overlays out of the picture, P saves it,
    // T / W cycle Time-of-Day & Weather live and restore cleanly when leaving Photo Mode.
    this._photoSavedLook = null;
    this.photo = new PhotoMode({
      root: this.hudRoot,
      onShot: () => this.takePhoto(),
      onTime: () => this.cyclePhotoTime(),
      onWeather: () => this.cyclePhotoWeather(),
      onChange: (on) => {
      const r = this.renderer;
      if (r && typeof r.setPhotoMode === 'function') r.setPhotoMode(on);
      if (on && r) {
        const tod = r.timeOfDay;
        const w = r.weather;
        this._photoSavedLook = {
          time: tod ? (tod.mode === 'hour' ? tod.hour : tod.mode) : (this.settings ? this.settings.timeOfDay : 'cycle'),
          weather: w ? w.mode : (this.settings && this.settings.weather === false ? 'off' : 'auto'),
        };
      } else if (!on && this._photoSavedLook) {
        if (r && typeof r.setTimeOfDay === 'function') r.setTimeOfDay(this._photoSavedLook.time);
        if (r && typeof r.setWeather === 'function') r.setWeather(this._photoSavedLook.weather);
        this._photoSavedLook = null;
      }
      this.needsRender = true;
    } });
    this.applyUiScale();
    if (this.replay) {
      this.replayBar = new ReplayBar({ root: this.hudRoot, game: this, onSeekBack: (tick) => this.replayFrom(tick) });
      let speed = session.speed;
      this.offs.push(session.onChange(() => {
        if (session.speed === speed) return;
        speed = session.speed;
        this.applySpeed();
      }));
    }
    if (session.mapMismatch) this.hud.setMapMismatch(true);
    this.listenTo(session);
    this.offs.push(() => this.listenTo(null));
    this.offs.push(this.viewState.on('*', (ev) => this.onEvent(ev)));
    // A replay is watched, not played: no alerts, chronicle, career or recording of its own.
    if (!this.replay) {
      // Reminders and warnings beyond the events above (src/game/alerts.js), and the tab flash for a player who looked away.
      this.tab = new TabAttention();
      this.alerts = new AlertEngine({ viewState: this.viewState, notify: (alert) => this.onAlert(alert) }).attach();
      this.momentum = new MomentumTracker({ viewState: this.viewState, onCallout: (c) => this.onMomentum(c) }).attach();
      // Score, army, resources and kills every 30 s of game time, for the game-over screen's timeline (src/game/chronicle.js).
      this.chronicle = new Chronicle({ viewState: this.viewState }).attach();
      this.offs.push(() => {
        this.alerts.dispose();
        this.momentum.dispose();
        this.chronicle.dispose();
        this.tab.dispose();
      });
    } else this.offs.push(() => this.replayBar && this.replayBar.dispose());
    // The host keeps a replay of the match (src/game/replay.js): every command the World takes, with its tick.
    // A game carried on from a save records on from the recording the save carried (a replay plays from the
    // setup); a save without one (an older build's, or a game too long to carry) gets no replay.
    if (!this.replay && !this.tutorial && session.isHost && session.world) {
      if (!resumed) this.recorder = new ReplayRecorder({ world: session.world, setup: session.setup, myIndex: session.myIndex });
      else if (resumed.replay) this.recorder = ReplayRecorder.resume({ world: session.world, carried: resumed.replay });
    }
    if (this.recorder) this.hookRecorder(session);
    // The career and achievements on this device (src/game/career-tracker.js): nothing goes over the wire.
    // The guided first match is not a game of the career: its medal is kept instead (checkEnd); nor is a
    // campaign mission, whose wins and best times the campaign keeps (src/game/campaign-progress.js).
    // A loaded game the career has already counted (quit as a loss, then carried on from a save) counts nothing more.
    // Likewise a rejoined online game already counted when the player quit it (rejoinMatchId).
    const settled = !!(resumed && isSettled(resumed.matchId)) || isSettled(rejoinMatchId(this.launch));
    if (settled) this.dailyCounted = true;
    if (!this.tutorial && !this.mission && !this.replay && !settled) {
      this.career = new CareerTracker({ viewState: this.viewState, setup: session.setup, onUnlock: (list) => this.onAchievements(list) }).attach();
      this.offs.push(() => this.career.dispose());
      if (rejoinMatchId(this.launch)) this.keepTally();
    }
    if (rejoinMatchId(this.launch)) {
      this.keepView();
      this.keepNext();
    }
    // The score of the player's pantheon, calm while building and rising with the fighting (src/game/music-director.js).
    this.director = new MusicDirector({ viewState: this.viewState, music }).attach();
    this.offs.push(() => this.director.dispose());
    this.offs.push(onSettingsChange((s, changed) => this.onSettings(s, changed)));
    for (const line of session.chatLog || []) if (showChatLine(line) && !line.voice) this.hud.chat(line);
    // A campaign mission is not saved: carrying one on would lose its chapter screen, Retry and Next Mission.
    if (session.isHost && !this.tutorial && !this.replay && !this.mission) {
      this.saver = new MatchSaver(this, { resume: resumed });
      if (resumed) this.saver.restore(resumed);
      // Preload save-game.js so visibilitychange/pagehide autosaves do not stall on a dynamic import.
      if (this.saver.canSave()) loadSaveGame().catch(() => {});
    }
    // The daily challenge (DESIGN 9.3): its twist, said once at the start and kept on a chip in the top bar.
    if (this.launch && this.launch.daily) {
      const tw = dailyChallenge(this.launch.daily).twist;
      this.hud.showTwist(tw);
      if (!resumed) this.hud.message(`Daily challenge: ${tw.name}. ${tw.desc}`, 'info', { icon: tw.icon });
    }
    const activeMut = session.setup && typeof session.setup.mutator === 'string' ? ASCENSION_MUTATOR_BY_ID[session.setup.mutator] || null : null;
    if (activeMut && activeMut.id !== 'none' && !resumed) {
      this.hud.message(`Ascension — ${activeMut.name}: ${activeMut.desc}`, 'good', { icon: activeMut.icon || '🔥' });
    }
    session.start();
    // Only a match against the computer can run faster or slower: nobody else has to keep up.
    this.solo = !this.replay && isSolo(session);
    this.applySpeed();

    // Clients wait for the first full snapshot.
    if (!session.isHost && !this.viewState.snapshot) {
      this.setLoading(false);
      this.hud.overlays.showWaiting();
      await new Promise((resolve) => {
        if (typeof session.onReady === 'function') session.onReady(resolve);
        else session.ready.then(resolve);
        this.offs.push(session.onEnd(() => resolve()));
      });
      if (this.disposed || this.ended) return;
      this.hud.overlays.hideWaiting();
      this.setLoading(true);
    }

    // The renderer builds its scene in one synchronous go (shader compile, models):
    // let the loading text reach the screen first.
    if (this.loadingEl) await nextPaint();
    if (this.disposed) return;
    const tr = performance.now();
    const mutTod = activeMut && activeMut.forceTod ? activeMut.forceTod : null;
    this.renderer = new RendererClass(this.canvas, { viewState: this.viewState, setup: session.setup, quality: this.settings.quality, timeOfDay: queryTimeOfDay() || mutTod || this.settings.timeOfDay, weather: this.settings.weather === false ? 'off' : 'auto' });
    this.stats.rendererInitMs = performance.now() - tr;
    const gl = this.renderer && this.renderer.renderer && typeof this.renderer.renderer.getContext === 'function' ? this.renderer.renderer.getContext() : null;
    this.softwareGl = isSoftwareGl(gl);
    // A match that keeps running slowly above Low quality says once (per device) where to lower it (src/game/slow-hint.js).
    this.slowWatch = this.replay ? null : new SlowFrameWatch();
    this.setLoading(false, true);
    this.resize();
    this.applyShowAllBars();
    this.applyShake();
    this.applyFps();
    this.applySpeed();
    if (!(this.saver && this.saver.restoreCamera())) this.centerOnStart();
    if (resumed) this.hud.message('Saved game loaded.', 'system', { icon: '💾' });
    if (this.replay && this.replay.camera) this.restoreCamera(this.replay.camera);
    this.input = new InputController({ game: this, canvas: this.canvas, overlayRoot: this.hudRoot });
    this.selection.onChange(() => this.renderer && this.renderer.setSelection(this.selection.ids));

    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    this.offs.push(() => window.removeEventListener('resize', onResize));
    this.watchPixelRatio();
    this.watchVisibility();
    if (aiFailed) this.hud.showBanner('The AI failed to load: computer players will not move.', 'danger');
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * "Preparing the battlefield…" over the empty canvas while the renderer's code loads and its scene builds.
   * Off with `fade`, the veil dissolves over the first frames of the match (0.8 s) instead of cutting away.
   */
  setLoading(on, fade = false) {
    if (!on) {
      if (!fade && this.fadingLoadingEl) {
        this.fadingLoadingEl.remove();
        this.fadingLoadingEl = null;
      }
      const node = this.loadingEl;
      this.loadingEl = null;
      if (!node) return;
      const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!fade || reduced || !node.style || typeof requestAnimationFrame !== 'function') return node.remove();
      if (this.fadingLoadingEl) this.fadingLoadingEl.remove();
      this.fadingLoadingEl = node;
      node.style.pointerEvents = 'none';
      node.style.transition = 'opacity 0.8s ease';
      requestAnimationFrame(() => {
        node.style.opacity = '0';
      });
      setTimeout(() => {
        node.remove();
        if (this.fadingLoadingEl === node) this.fadingLoadingEl = null;
      }, 900);
      return;
    }
    const root = this.root;
    if (this.loadingEl || typeof document === 'undefined' || !root || typeof root.appendChild !== 'function') return;
    const node = document.createElement('div');
    node.setAttribute('role', 'status');
    node.style.cssText = 'position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.6em;'
      + 'font:700 18px/1.4 var(--mw-font-display);letter-spacing:0.3em;text-transform:uppercase;color:var(--mw-gold);'
      + 'background:radial-gradient(ellipse at 50% 40%,#121a33,#05070d 70%)';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:0.9em';
    row.className = 'mw-ld-status';
    const spin = document.createElement('span');
    spin.className = 'hud-spinner';
    const text = document.createElement('span');
    text.textContent = 'Preparing the battlefield…';
    row.append(spin, text);
    const setup = this.launch && this.launch.setup;
    const line = matchupLine(setup);
    const versus = line ? buildMatchup(setup, this.launch.myIndex ?? 0) : null;
    if (versus) {
      node.className = 'mw-loading';
      node.style.background = ''; // the painted backdrop and the sides' glows come from style.css
      node.setAttribute('aria-label', `Preparing the battlefield: ${line}`);
      node.append(versus);
    }
    const mission = versus ? null : buildMissionCard(setup);
    if (mission) {
      node.className = 'mw-loading';
      node.style.background = '';
      const spec = missionCardSpec(setup);
      node.setAttribute('aria-label', `Preparing the battlefield: ${spec.kicker}, ${spec.title}, ${spec.place}`);
      node.append(mission);
    }
    const lesson = versus || mission ? null : buildTutorialCard(setup);
    if (lesson) {
      node.className = 'mw-loading';
      node.style.background = '';
      node.setAttribute('aria-label', 'Preparing the battlefield: Learn to Play, your first battle');
      node.append(lesson);
    }
    node.append(row);
    const tip = getSettings().hints ? loadingHint() : null;
    if (tip) node.append(loadingTip(tip.text));
    root.appendChild(node);
    this.loadingEl = node;
  }

  /**
   * Startup failed: tell the other players at once, then say why in plain words
   * (no results table: no match was played) with a way back to the menu.
   */
  fail(err) {
    this.errors.push(err);
    this.setLoading(false);
    if (this.disposed) return;
    this.releasePlayers();
    try {
      if (!this.hud && this.viewState) this.hud = new Hud({ root: this.hudRoot, game: this });
      const overlays = this.hud ? this.hud.overlays : this.bareOverlays();
      const { text, detail } = describeStartFailure(err);
      const back = el('button', 'mw-btn hud-obtn mw-btn--primary', 'Return to Menu');
      back.type = 'button';
      back.addEventListener('click', (e) => {
        e.stopPropagation();
        sfx.play('click');
        this.quitToMenu();
      });
      const raw = detail ? el('div', 'hud-ohint hud-startfail-raw', detail) : null;
      if (raw) raw.style.userSelect = 'text'; // the HUD is not selectable; this line is for copying into a bug report
      const node = overlays.panel('Could not start the game', text, raw, el('div', 'hud-obtns', back));
      overlays.show('ended', node, null); // 'ended' also keeps F10 from opening the game menu over it
    } catch {
      this.quitToMenu();
    }
  }

  /**
   * A failed start must not leave the other players waiting: stop the session
   * (hosts tell their clients the game is over; a client leaves, so an AI takes
   * over its army) or, if it was never built, close the lobby connections the
   * launch handed over. Closing twice is harmless.
   */
  releasePlayers() {
    if (this.failed) return;
    this.failed = true;
    try {
      if (this.session) {
        this.session.stop();
        return;
      }
      const l = this.launch;
      if (!l) return;
      const hosting = l.role !== 'client';
      const conns = [l.conn, ...(l.conns && typeof l.conns.values === 'function' ? l.conns.values() : [])];
      for (const conn of conns) {
        if (!conn || typeof conn.close !== 'function') continue;
        try {
          if (hosting && typeof conn.send === 'function') conn.send({ t: MSG.END, reason: REASONS.HOST_QUIT });
        } catch {
          // already gone
        }
        try {
          conn.close(hosting ? 'end' : 'quit');
        } catch {
          // already gone
        }
      }
    } catch (err) {
      console.warn('[game] releasing the other players failed', err);
    }
  }

  /** Overlays for a failure before the HUD could be built (no view state yet). */
  bareOverlays() {
    const layer = el('div', 'hud-overlays');
    this.hudRoot.classList.add('hud');
    this.hudRoot.appendChild(layer);
    this.bareHud = true;
    return new Overlays(layer, this);
  }

  centerOnStart() {
    const vs = this.viewState;
    const who = this.replay ? (vs.myIndex >= 0 ? vs.myIndex : this.replay.record.pov) : vs.myIndex;
    let best = null;
    for (const e of vs.entities.values()) {
      if (e.o !== who) continue;
      if (e.k === 'b' && e.t === 'town_center') {
        best = e;
        break;
      }
      if (!best) best = e;
    }
    if (best && this.renderer) this.renderer.camera.centerOn(best.x, best.y + (best.k === 'b' ? 1.5 : 0));
  }

  /** Moving the window to a screen with another devicePixelRatio fires no resize: watch for it. */
  watchPixelRatio() {
    if (typeof window.matchMedia !== 'function') return;
    let mq = null;
    const onChange = () => {
      this.resize();
      listen();
    };
    const listen = () => {
      if (mq) mq.removeEventListener('change', onChange);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
      else mq = null;
    };
    listen();
    this.offs.push(() => mq && mq.removeEventListener('change', onChange));
  }

  /**
   * A single-player match has nobody to wait for, but its ticker runs in a Worker and so
   * keeps simulating in a hidden tab, where the HUD and the alerts stand still: open the
   * game menu (which pauses) when the tab is hidden.
   */
  watchVisibility() {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const onChange = () => {
      if (!document.hidden || this.disposed || this.ended || !this.hud) return;
      // A phone may drop a hidden tab: a solo match is autosaved as it goes out of sight (Continue brings it back).
      if (this.saver) this.saver.saveOnLeave();
      if (this.paused) return;
      const vs = this.viewState;
      if (!isSolo(this.session) || vs.gameOver || (vs.me && vs.me.defeated) || this.hud.overlays.open) return;
      this.hud.overlays.openMenu();
    };
    document.addEventListener('visibilitychange', onChange);
    this.offs.push(() => document.removeEventListener('visibilitychange', onChange));
    // Closing the tab or going back by mistake in the middle of a match: the browser asks first ("Leave site?").
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onLeave = (e) => {
        if (!leaveNeedsAsking(this)) return;
        if (this.saver) this.saver.saveOnLeave();
        e.preventDefault();
        e.returnValue = ''; // older browsers show the dialog only with a returnValue
      };
      window.addEventListener('beforeunload', onLeave);
      this.offs.push(() => window.removeEventListener('beforeunload', onLeave));
      const onPageHide = () => {
        if (!this.disposed && !this.ended && this.saver) this.saver.saveOnLeave();
      };
      window.addEventListener('pagehide', onPageHide);
      this.offs.push(() => window.removeEventListener('pagehide', onPageHide));
    }
    onChange(); // the tab may already be hidden: the player switched away while the match was loading
  }

  resize() {
    if (!this.renderer) return;
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    this.renderer.resize(w, h);
    this.needsRender = true;
  }

  // ---------------------------------------------------------------- loop

  frame(now) {
    if (this.disposed) return;
    if (!this.softwareGl) this.raf = requestAnimationFrame((t) => this.frame(t));
    // The Frame rate limit setting (frame-pace.js): an animation frame off the limit's beat draws nothing.
    if (this.frameCap && !this.frameCap.due(now, FRAME_CAP_MS[this.settings.frameCap] || 0)) {
      if (this.softwareGl) this.scheduleSoftwareNext();
      return;
    }
    if (this.fpsMeter) {
      const text = this.fpsMeter.frame(now);
      if (text !== null && this.fpsEl) this.fpsEl.textContent = text;
    }
    const dt = Math.min(MAX_DT, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    const t0 = performance.now();
    // Each stage has its own guard: a fault in one (the renderer choking on an odd
    // entity, say) must not freeze the HUD or hold back the victory / defeat screen.
    try {
      // Paused (single player, F10 menu): the world is frozen, so the last
      // picture stays on the canvas; redraw only after a resize or option change.
      if (!this.paused || this.keyPaused || this.needsRender) {
        this.needsRender = false;
        this.viewState.update(now);
        this.selection.prune();
        this.input.update(dt);
        this.renderer.update(this.paused || this.netPause ? 0 : dt);
        if (this.renderer.setPortrait) {
          const hidePortrait = this.ended || this.overShown || Boolean(this.photo && this.photo.on);
          this.renderer.setPortrait(this.hud && this.hud.infoView && !hidePortrait ? this.hud.infoView.portraitTarget : null);
        }
        this.renderer.render(now);
        if (this.wantShot) {
          // read in the same task as the frame that drew it (a WebGL canvas keeps it only until then)
          this.wantShot = false;
          saveCanvas(this.canvas, undefined, (ok) => {
            if (!this.photo) return;
            if (ok) this.photo.flashShutter();
            this.photo.showTip(ok ? 'Picture saved to your downloads.' : 'The picture could not be saved here.');
          });
        }
        const capMs = FRAME_CAP_MS[this.settings.frameCap] || 0;
        const slow = this.slowWatch ? this.slowWatch.frame(now, this.settings.quality, capMs) : null;
        if (slow && this.hud) this.hud.message(slow, 'system', { icon: '🐢' });
      }
    } catch (err) {
      this.frameFault(err);
    }
    const t1 = performance.now();
    try {
      this.hud.update(now);
      if (this.replayBar) this.replayBar.update();
    } catch (err) {
      this.frameFault(err);
    }
    try {
      this.checkEnd();
      if (this.saver) this.saver.tick();
    } catch (err) {
      this.frameFault(err);
    }
    try {
      const cam = this.renderer.camera;
      if (cam && cam.target) sfx.setListener(cam.target.x, cam.target.y, hearingScale(cam));
      this.ambientSounds(now);
      this.updateAmbience(now, cam);
    } catch (err) {
      this.frameFault(err);
    }
    try {
      if (this.director) this.director.update(dt);
    } catch (err) {
      this.frameFault(err);
    }
    const t2 = performance.now();
    const st = this.stats;
    const cpu = t2 - t0;
    st.frames++;
    st.cpuMs += cpu;
    st.renderMs += t1 - t0;
    st.hudMs += t2 - t1;
    if (cpu > st.maxMs) st.maxMs = cpu;
    st.last.push(cpu);
    if (st.last.length > 120) st.last.shift();
    if (this.softwareGl && !this.disposed) this.scheduleSoftwareNext();
  }

  /** Pace the next frame behind the software WebGL fence so input and compositing stay responsive. */
  scheduleSoftwareNext() {
    if (this.disposed) return;
    if (this.cancelAfterDraw) {
      this.cancelAfterDraw();
      this.cancelAfterDraw = null;
    }
    const r = this.renderer && this.renderer.renderer;
    const gl = r && typeof r.getContext === 'function' ? r.getContext() : null;
    this.cancelAfterDraw = afterDraw(gl, () => {
      this.cancelAfterDraw = null;
      if (!this.disposed) this.frame(performance.now());
    }, 80);
  }

  /** Keep a frame fault for the play-test (the first few go to the console too). */
  frameFault(err) {
    if (this.errors.length < MAX_ERRORS) this.errors.push(err);
    if (this.errors.length <= 5) console.error('[game] frame failed', err);
  }

  /** Frame timing summary (play-test). */
  timing() {
    const st = this.stats;
    const n = Math.max(1, st.frames);
    const recent = [...st.last].sort((a, b) => a - b);
    return {
      frames: st.frames,
      avgCpuMs: st.cpuMs / n,
      avgRenderMs: st.renderMs / n,
      avgHudMs: st.hudMs / n,
      maxCpuMs: st.maxMs,
      rendererInitMs: st.rendererInitMs || 0,
      p95RecentMs: recent.length ? recent[Math.floor(recent.length * 0.95)] : 0,
    };
  }

  // ---------------------------------------------------------------- actions

  /** Send a command for the local player. */
  command(cmd) {
    if (this.disposed || !this.session || this.ended) return;
    const me = this.viewState && this.viewState.me;
    if (me && me.defeated) return;
    this.session.sendCommand(cmd);
  }

  /** A chat line to everyone, or with { team: true } to my allies only (DESIGN 7, "Team chat"). */
  sendChat(text, opts) {
    if (this.session && !this.ended) this.session.sendChat(text, opts);
  }

  /**
   * Ping or mark a spot for my team (DESIGN 9). The session shows it here at once and, when I have
   * teammates, tells only them. Returns false when it was not sent: too many in a row (the same pace
   * the host would drop at, so a mark I see is a mark my team sees), or the match is over.
   * @param {string} kind a key of MARKS
   * @param {number} x tile
   * @param {number} y tile
   */
  sendMark(kind, x, y) {
    const s = this.session;
    if (this.disposed || !s || this.ended || typeof s.sendMark !== 'function' || !Object.hasOwn(MARKS, kind)) return false;
    if (!this.markLimit.take()) {
      if (this.hud) this.hud.message('Slow down: too many pings.', 'error');
      return false;
    }
    return !!s.sendMark({ kind, x, y });
  }

  surrender() {
    this.command({ type: 'surrender' });
  }

  /** Pause the simulation (single player only). Returns true if the game is paused. */
  setPaused(on) {
    const s = this.session;
    if (this.replay) {
      // The menu holds a replay still; the picture keeps drawing, so the camera stays free.
      if (s && typeof s.hold === 'function') s.hold(on);
      return !!on;
    }
    if (!isSolo(s) && !(this.paused && !on)) return false; // (a pause taken alone always ends, even if someone joined since)
    // The game menu takes over a Pause-key pause: closing the menu then goes on, as it does from a menu pause.
    if (on && this.keyPaused) this.endKeyPause();
    if (on && !this.paused) {
      s.ticker.stop();
      this.paused = true;
    } else if (!on && this.paused) {
      this.paused = false;
      // Sim time stood still while local time ran on: re-anchor the playback clock, or
      // the view would render ahead of its newest snapshot (no interpolation) for a while.
      if (this.viewState) this.viewState.resetClock();
      if (!s.stopped) s.ticker.start();
    }
    return this.paused;
  }

  /** Alt held (or the setting) shows every health bar. */
  setShowAllBars(held) {
    this.showAllBarsHeld = !!held;
    this.applyShowAllBars();
  }

  /** Photo mode's P: the next drawn frame is saved as a PNG (drawn now even when paused). */
  takePhoto() {
    if (!this.photo || !this.photo.on) return false;
    this.wantShot = true;
    this.needsRender = true;
    return true;
  }

  /** Photo mode's T: cycle Time-of-Day presets live (restored cleanly on exit). */
  cyclePhotoTime() {
    if (!this.photo || !this.photo.on || !this.renderer || typeof this.renderer.setTimeOfDay !== 'function') return false;
    const cur = this.renderer.timeOfDay ? this.renderer.timeOfDay.mode : 'cycle';
    const idx = PHOTO_TIMES.findIndex((t) => t.id === cur);
    const next = PHOTO_TIMES[(idx + 1) % PHOTO_TIMES.length];
    this.renderer.setTimeOfDay(next.id);
    this.needsRender = true;
    this.photo.setLookLabels({ time: next.label });
    this.photo.showTip(`Photo mode · Time: ${next.label} · T time · W weather · P saves a picture`);
    return true;
  }

  /** Photo mode's W: cycle Weather presets live (restored cleanly on exit). */
  cyclePhotoWeather() {
    if (!this.photo || !this.photo.on || !this.renderer || typeof this.renderer.setWeather !== 'function') return false;
    const cur = this.renderer.weather ? this.renderer.weather.mode : 'auto';
    const idx = PHOTO_WEATHERS.findIndex((w) => w.id === cur);
    const next = PHOTO_WEATHERS[(idx + 1) % PHOTO_WEATHERS.length];
    this.renderer.setWeather(next.id);
    this.needsRender = true;
    this.photo.setLookLabels({ weather: next.label });
    this.photo.showTip(`Photo mode · Weather: ${next.label} · T time · W weather · P saves a picture`);
    return true;
  }

  /** The Show frame rate setting: the corner counter (frame-pace.js FpsMeter) on or off. */
  applyFps() {
    if (!this.frameCap) this.frameCap = new FrameCap();
    const on = !!(this.settings && this.settings.showFps);
    if (!on) {
      this.fpsMeter = null;
      if (this.fpsEl) this.fpsEl.remove();
      this.fpsEl = null;
      return;
    }
    if (!this.fpsMeter) this.fpsMeter = new FpsMeter();
    if (!this.fpsEl && this.hudRoot && typeof document !== 'undefined') {
      this.fpsEl = document.createElement('div');
      this.fpsEl.className = 'hud-fps';
      this.fpsEl.setAttribute('aria-hidden', 'true');
      this.fpsEl.textContent = '… fps';
      this.hudRoot.appendChild(this.fpsEl);
    }
  }

  /** The Screen shake setting: how far the renderer lets blasts shake the camera (and a controller rumble). */
  applyShake() {
    const r = this.renderer;
    if (r) r.shakeScale = SHAKE_SCALE[getSettings().screenShake] ?? 1;
  }

  applyShowAllBars() {
    const r = this.renderer;
    if (!r) return;
    const on = this.showAllBarsHeld || !!getSettings().showAllBars;
    if (typeof r.setShowAllBars === 'function') r.setShowAllBars(on);
    else r.showAllBars = on;
    this.needsRender = true;
  }

  /**
   * The game speed setting (DESIGN 9), for a match against the computer only: the ticker runs more or fewer
   * ticks a second, the view plays back at the same pace, and the renderer's animations follow.
   */
  applySpeed() {
    if (this.replay) {
      // A replay's own speed (the replay bar) runs its ticker and clock; the animations follow it here.
      const r = this.renderer;
      if (r && typeof r.setSpeed === 'function' && this.session) r.setSpeed(this.session.speed);
      return;
    }
    const m = (this.solo && GAME_SPEEDS[this.settings.gameSpeed]) || 1;
    this.speed = m;
    const s = this.session;
    if (s && s.ticker) s.ticker.setSpeed(m);
    if (this.viewState) this.viewState.setRate(m);
    if (this.renderer && typeof this.renderer.setSpeed === 'function') this.renderer.setSpeed(m);
  }

  /** The interface size setting: a factor on the HUD's base font size (hud.css), which every panel is sized in. */
  applyUiScale() {
    if (this.hudRoot && this.hudRoot.style) this.hudRoot.style.setProperty('--hud-scale', String(UI_SCALES[this.settings.uiScale] || 1));
  }

  onSettings(s, changed) {
    this.settings = s;
    if (changed.includes('gameSpeed')) this.applySpeed();
    if (changed.includes('uiScale')) this.applyUiScale();
    if (changed.includes('showAllBars')) this.applyShowAllBars();
    if (changed.includes('quality') && this.renderer && typeof this.renderer.setQuality === 'function') {
      this.renderer.setQuality(s.quality);
      this.needsRender = true;
    }
    if (changed.includes('timeOfDay') && this.renderer && typeof this.renderer.setTimeOfDay === 'function') {
      this.renderer.setTimeOfDay(s.timeOfDay);
      this.needsRender = true;
    }
    // (the renderer rebuilt its models in the new team colours when the palette changed, src/team-colors.js)
    if (changed.includes('screenShake')) this.applyShake();
    if (changed.includes('showFps')) this.applyFps();
    if (changed.includes('weather') && this.renderer && typeof this.renderer.setWeather === 'function') this.renderer.setWeather(s.weather === false ? 'off' : 'auto');
    if (changed.includes('teamColors')) this.needsRender = true;
  }

  // ---------------------------------------------------------------- events

  onChat(line) {
    if (!this.hud || !showChatLine(line)) return;
    // A player muted from the player list says nothing more to me, in chat or as a taunt.
    if (!line.system && this.hud.isMuted(line.from)) return;
    const key = `${line.from}|${line.system ? 1 : 0}|${line.voice ? 1 : 0}|${line.text}`;
    if (this.recentChatKeys) {
      if (Date.now() < this.dedupUntil && this.recentChatKeys.includes(key)) return;
      this.recentChatKeys.push(key);
      if (this.recentChatKeys.length > 40) this.recentChatKeys.shift();
    }
    // A computer player's line (DESIGN 10.1) is a taunt at the top centre with a snarl of drums and brass.
    if (line.voice && !line.system) {
      if (this.hud.showTaunt(line)) {
        sfx.play('taunt');
        const vs = this.viewState;
        const p = Number.isInteger(line.from) ? (vs && vs.players[line.from]) || (this.setup && this.setup.players[line.from]) : null;
        if (p && this.taunts) this.taunts.say(line, p.pantheon);
      }
      return;
    }
    this.hud.chat(line); // which plays another player's pluck itself
  }

  /**
   * A ping or marker from my team (or my own, echoed by the session): stand it up and chime. A teammate's
   * marker also says its words in the message area, in their colour, for a player with the sound off.
   */
  onMark(mark) {
    if (this.disposed || !this.hud || !mark) return;
    const key = `${mark.from}|${mark.kind}|${Math.round((mark.x || 0) * 10)}|${Math.round((mark.y || 0) * 10)}`;
    if (this.recentMarkKeys) {
      if (Date.now() < this.dedupUntil && this.recentMarkKeys.includes(key)) return;
      this.recentMarkKeys.push(key);
      if (this.recentMarkKeys.length > 24) this.recentMarkKeys.shift();
    }
    const placed = this.marks.add(mark);
    if (!placed) return;
    const def = MARKS[placed.kind];
    const own = placed.from === this.myIndex;
    sfx.play(def.urgent ? 'ping_urgent' : 'ping', { volume: own ? 0.5 : 1 });
    if (!own && def.id !== 'ping') this.hud.chat({ from: placed.from, name: mark.name, text: def.text });
  }

  onEnd({ reason, handoff = null } = {}) {
    if (this.disposed) return;
    // The host left a game still being played: it goes on with the heir (DESIGN 7).
    if (handoff && !this.overShown && !this.replay && !this.leaving) {
      this.migrate(reason, handoff);
      return;
    }
    this.ended = true;
    this.setLoading(false);
    // Only a lost link can be rejoined, not a game the host closed. (Taken over by another window: that one keeps the ticket.)
    if (reason === REASONS.REPLACED) this.replaced = true;
    else if (reason !== REASONS.HOST_LEFT) dropTicket(this.launch);
    if (!this.hud) return;
    if (this.overShown && (reason === 'game-over' || reason === 'host-quit')) {
      if (this.rematchRoom) return; // the host went to the rematch's lobby, and said so
      this.rematchClosed = true;
      // The game-over panel covers the message line: it says so itself while open.
      this.hud.message('The host has closed the game.', 'system');
      this.hud.overlays.refreshGameOver();
      this.hud.overlays.noteEnded('The host has closed the game.');
      return;
    }
    this.hud.overlays.showEnded(reason);
  }

  checkEnd() {
    const vs = this.viewState;
    if (this.replay) return; // the replay bar says when it is over
    if (vs.gameOver && !this.overShown) {
      if (this.photo) this.photo.set(false); // the result is not hidden behind photo mode
      this.overShown = true;
      const wt = vs.gameOver.winningTeam;
      const survival = typeof vs.survivalActive === 'function' && vs.survivalActive();
      const result = survival ? 'survival' : wt === null || wt === undefined ? 'draw' : wt === vs.myTeam ? 'victory' : 'defeat';
      // Trial of the Titans: the score is the wave reached; the career keeps the best (best.wave) for players who took part.
      const wave = survival ? (Number.isInteger(vs.gameOver.wave) ? vs.gameOver.wave : (vs.survival() || {}).wave || 0) : 0;
      const previous = survival ? getCareer().best.wave : 0;
      if (this.input) this.input.cancelMode();
      if (this.saver) this.saver.onGameOver();
      dropTicket(this.launch);
      dropHostTicket(this.myToken);
      // A daily challenge is counted first: its streak feeds the career's daily achievements.
      const daily = this.launch && this.launch.daily ? this.countDaily(result === 'victory') : null;
      const extra = { how: vs.gameOver.how || null };
      if (survival) extra.wave = wave;
      if (daily) extra.daily = { streak: daily.streak };
      let unlocked = this.career ? this.career.finish(result, extra) : null;
      const record = survival && unlocked ? { best: Math.max(previous, wave), previous, isNew: wave > previous } : null;
      // The guided first match: a victory earns a medal by its game time, kept with the career.
      const medal = this.tutorial && result === 'victory' ? medalFor(vs.time) : null;
      if (medal) unlocked = recordTutorial(medal.rank);
      if (this.recorder) this.keepReplay(result, wt);
      // A campaign mission: a win is kept (and opens the next one), and the narrator says how the story goes on.
      const mission = this.mission ? { m: this.mission, record: null, next: null } : null;
      if (mission && result === 'victory') {
        mission.record = recordMission(this.mission.id, vs.time);
        const told = recordCampaign(chaptersDone());
        if (told.length) unlocked = [...(unlocked || []), ...told];
        mission.next = nextMission(this.mission.id);
        if (this.voice) setTimeout(() => !this.disposed && this.voice.say(this.mission.victory), 1600);
      }
      // Persistent Commander XP, Pantheon Mastery, 3-Star Mission Mastery, Divine Favor, Relics & Mythic Bounties.
      let rewards = null;
      if (!this.tutorial && !this.replay && vs.me && vs.myIndex >= 0) {
        const cp = vs.snapshot && vs.snapshot.cp;
        const bonusDone = !!(this.mission && cp && Array.isArray(cp.o) && this.mission.objectives.some((o, i) => o.optional && cp.o[i] && cp.o[i][0] === 1));
        const st = vs.me.stats || {};
        const diff = (this.setup && this.setup.campaignDiff) || 'normal';
        rewards = claimMatchRewards({
          result,
          time: vs.time || 0,
          kills: st.kills || 0,
          buildingsLost: this.myBuildingsLost || 0,
          pantheon: vs.me.pantheon,
          campaign: !!this.mission,
          mission: this.mission || null,
          bonusDone,
          difficulty: diff,
          mutator: (this.setup && this.setup.mutator) || null,
          daily: daily || null,
          wave,
        });
        const bRes = recordBountyProgress({
          result,
          campaign: !!this.mission,
          difficulty: diff,
          kills: st.kills || 0,
          razed: st.razed || 0,
          buildingsBuilt: st.buildings || 0,
          goldGathered: st.gold || 0,
          buildingsLost: this.myBuildingsLost || 0,
          peakTier: vs.me.tier || 1,
          godsSummoned: this.myGodsSummoned || 0,
          boonsChosen: this.myBoonsChosen || 0,
          relicsHoused: this.myRelicsHoused || 0,
        });
        if (rewards && bRes) {
          rewards.bountiesCompleted = bRes.completedNow;
          rewards.bountiesReady = bRes.readyCount;
        }
        const progNow = getProgression();
        const maxMastery = Math.max(1, ...Object.entries(progNow.pantheonXp || {}).map(([pid, xp]) => pantheonMastery(pid, xp).level));
        const pAch = recordProgression({
          upgrades: Object.keys(progNow.upgrades || {}).length,
          stars: totalStars(progNow),
          mastery: maxMastery,
        });
        if (pAch.length) unlocked = [...(unlocked || []), ...pAch];
      }
      // (A defeat already heard when the local player fell is not played again.)
      if (result === 'victory') sfx.play(rewards && rewards.chapterCleared ? 'chapter' : 'victory');
      else if (!this.defeatSounded) sfx.play('defeat');
      const show = () => {
        this.ending = null;
        if (!this.disposed) this.hud.overlays.showGameOver({ result, winningTeam: wt, unlocked, how: vs.gameOver.how, medal, tutorial: !!this.tutorial, wave, record, daily, mission, rewards });
      };
      startEnding(this, { result, how: vs.gameOver.how, wave, mission: !!mission, tutorial: !!this.tutorial }, show);
    } else if (!vs.gameOver && vs.me && vs.me.defeated && !this.hud.overlays.defeatShown) {
      if (this.input) this.input.cancelMode();
      this.defeatSounded = true;
      sfx.play('defeat');
      this.hud.overlays.showDefeated();
    }
  }

  /** A campaign mission's scripted line: painted character dialogue portrait, log entry, and narrator voice. */
  onCampaignSay(ev) {
    const e = this.mission && this.mission.events[ev.e];
    if (!e || !e.say) return;
    const hud = this.hud;
    const threat = e.spawn && e.spawn.owner !== this.myIndex;
    const speaker = dialogueSpeaker(this.mission, e);
    if (typeof hud.showDialogue === 'function') hud.showDialogue({ ...speaker, text: e.say });
    if (threat) {
      hud.showBanner(e.say, 'danger');
      sfx.play('horn', { volume: 0.7 });
    } else hud.message(`${speaker.name}: ${e.say}`, 'info', { icon: speaker.icon || '📜' });
    if (this.voice) this.voice.say(e.say);
  }

  /** A campaign objective was finished, failed, or shown for the first time. */
  onObjective(ev) {
    const o = this.mission && this.mission.objectives[ev.i];
    if (!o) return;
    const hud = this.hud;
    if (ev.s === 1) {
      hud.message(`${o.optional ? 'Bonus objective' : 'Objective'} complete: ${o.text}.`, 'good', { icon: '✅' });
      sfx.play('tier_up', { volume: 0.55 });
    } else if (ev.s === 2) {
      hud.message(`Objective failed: ${o.text}.`, 'alert', { icon: '❌' });
    } else {
      hud.message(`New objective: ${o.text}.`, 'info', { icon: o.icon || '📜' });
    }
  }

  /** This browser's rejoin ticket for this game, when it is a client of one (DESIGN 7). */
  rejoinTicket() {
    const l = this.launch;
    const t = l && l.role === 'client' && l.rejoin ? readTicket() : null;
    return t && t.token === l.rejoin ? t : null;
  }

  /**
   * A client of a game it can rejoin (DESIGN 7) keeps the career's running tally with its ticket, every few
   * seconds and when it leaves: a rejoined Game carries on from it (buildings lost, gods summoned, …), so that
   * a reload neither forgets progress nor earns an achievement the match did not.
   */
  keepTally() {
    const token = this.launch.rejoin;
    const t = this.rejoinTicket();
    const career = this.career;
    if (t && t.tally) Object.assign(career.m, t.tally);
    let last = 0;
    // (A window whose seat another window took back writes nothing more: that one keeps the tally now.)
    const keep = () => !this.replaced && saveTally(token, career.m);
    this.offs.push(this.viewState.on('snapshot', () => {
      const ms = Date.now();
      if (ms - last < 3000) return;
      last = ms;
      keep();
    }));
    this.offs.push(keep);
  }

  /**
   * A client of a game it can rejoin keeps with its ticket where the game goes if the host leaves (the heir's
   * room and its seat's proof there, from the host's PLAN), so that a reload while the host moves finds the game
   * at the heir's (DESIGN 7, seekGame). Not when it is the heir itself (nobody else could open that room), nor
   * once it hosts (prepareHandoff keeps its ticket then).
   */
  keepNext() {
    const token = this.launch.rejoin;
    let last = 0;
    const keep = () => {
      const s = this.session;
      if (this.replaced || !s || s.isHost) return;
      const plan = s.plan;
      saveNext(token, plan && plan.heir !== this.myIndex ? { room: plan.room, proof: plan.proof } : null);
    };
    this.offs.push(this.viewState.on('snapshot', () => {
      const ms = Date.now();
      if (ms - last < 2000) return;
      last = ms;
      keep();
    }));
  }

  /**
   * A client of a game it can rejoin keeps what it has seen (the fog explored, enemy buildings and mines
   * as last seen) with its ticket every few seconds and when it leaves; a rejoined Game starts from it
   * instead of a black map (DESIGN 7).
   */
  keepView() {
    const token = this.launch.rejoin;
    const vs = this.viewState;
    const kept = readView(token);
    if (kept) {
      try {
        restoreView(vs, JSON.parse(kept));
      } catch (err) {
        console.warn('[game] the rejoin view could not be restored', err);
      }
    }
    let last = 0;
    const keep = () => {
      if (this.replaced) return;
      try {
        saveView(token, JSON.stringify(packView(vs)));
      } catch {
        // too big or storage refused: a rejoin starts from what the side sees now
      }
    };
    this.offs.push(vs.on('snapshot', () => {
      const ms = Date.now();
      if (ms - last < 10000) return;
      last = ms;
      keep();
    }));
    this.offs.push(keep);
  }

  /** Rejoin on the Game Ended screen: leave this Game and connect to the room again. */
  rejoin() {
    if (typeof this.onRejoin !== 'function' || this.disposed || !this.rejoinTicket()) return;
    const go = this.onRejoin;
    this.dispose();
    go();
  }

  /** Next Mission on the game-over screen: leave this match and open the next mission's briefing. */
  nextMission() {
    const next = this.mission ? nextMission(this.mission.id) : null;
    if (!next || typeof this.onNextMission !== 'function' || this.disposed) return;
    const go = this.onNextMission;
    this.dispose();
    go(next.id);
  }

  /** Open War Council (or Bounties tab) directly from the post-match reward ceremony. */
  openWarCouncil(tab = 'council') {
    if (typeof this.onWarCouncil !== 'function' || this.disposed) return;
    const go = this.onWarCouncil;
    this.dispose();
    go(tab);
  }

  /** A step of the guided first match was finished: say so, chime, and ping the next objective on the minimap. */
  onTutorialStep(next, done) {
    if (this.disposed || !this.hud) return;
    if (done) this.hud.message(`Done: ${done.title}.`, 'good', { icon: '✅' });
    sfx.play('tier_up', { volume: 0.55 });
    const t = next && this.tutorial ? this.tutorial.target() : null;
    if (t) this.hud.minimap.ping(t.x, t.y, '#ffd66e');
  }

  entityPos(id) {
    const e = id ? this.viewState.entities.get(id) : null;
    return e ? { x: e.ix ?? e.x, y: e.iy ?? e.y, e } : null;
  }

  /** World sound only if the spot is visible to the local player. */
  worldSound(name, x, y, volume = 1) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!this.viewState.isVisibleAt(x, y)) return;
    sfx.play(name, { x, y, volume });
  }

  playerName(i) {
    if (!Number.isInteger(i) || i < 0) return 'A player';
    const p = this.viewState.players[i] || (this.setup && this.setup.players[i]);
    return sanitizeName(p && p.name, `Player ${i + 1}`);
  }

  onEvent(ev) {
    if (this.disposed || !this.hud) return;
    if (this.chronicle && typeof this.chronicle.noteEvent === 'function') this.chronicle.noteEvent(ev);
    const vs = this.viewState;
    if (ev.type === 'death' && ev.k === 'b' && typeof vs.teamOf === 'function') {
      if (!this.falls) this.falls = new FallTracker();
      this.falls.note(ev, (o) => vs.teamOf(o), vs.time);
    }
    const me = vs.myIndex;
    const hud = this.hud;
    switch (ev.type) {
      case 'error':
        if (ev.player === me) {
          hud.message(ev.message, 'error');
          sfx.play('error');
        }
        break;
      case 'underAttack': {
        if (ev.player !== me) break;
        hud.message(`${underAttackText(vs.entities.get(ev.id))}  [[Space]]`, 'alert', { icon: '⚔️', at: ev });
        if (typeof hud.pulseDanger === 'function') hud.pulseDanger();
        sfx.play('horn');
        hud.minimap.ping(ev.x, ev.y, '#ff3a2a');
        if (this.input) this.input.noteAlert(ev.x, ev.y);
        break;
      }
      case 'titanSummoning': {
        const t = UNITS[ev.t];
        const name = t ? t.name : 'A Titan';
        if (ev.player === me) {
          hud.showBanner(`${name} is being summoned!`, 'titan');
          sfx.play('summon_god', { volume: 0.8 });
        } else {
          hud.showBanner(`${name} is being summoned by ${this.playerName(ev.player)}!`, vs.isAlly(ev.player) ? 'titan' : 'danger');
          // Not the horn: an under-attack horn a moment earlier would lock this warning out.
          sfx.play('summon_titan', { volume: 0.7 });
        }
        break;
      }
      case 'levelUp': {
        const e = vs.entities.get(ev.id);
        if (!e || e.o !== me) break;
        const t = UNITS[e.t];
        hud.message(`${t ? t.name : 'Your god'} reached level ${ev.level}!`, 'good', { icon: t && t.icon });
        sfx.play('tier_up', { volume: 0.55 });
        break;
      }
      case 'rankUp': {
        // Soldiers are promoted all through a fight: a soft chime (no message line), the rank shows over the unit.
        const e = vs.entities.get(ev.id);
        if (e && e.o === me) sfx.play('tier_up', { volume: 0.3 });
        break;
      }
      case 'spawn': {
        if (ev.o !== me) {
          const t = UNITS[ev.t];
          if (t && t.class === 'titan') {
            this.worldSoundAt(ev.id, 'summon_titan');
            // In the Trial of the Titans the wave's own card names the boss.
            if (ev.o >= 0 && !vs.isAlly(ev.o) && !(vs.setup && vs.setup.survival)) hud.showArrival(t, { foe: this.playerName(ev.o) });
          }
          break;
        }
        const t = UNITS[ev.t];
        if (!t) break;
        if (t.class === 'god') {
          this.myGodsSummoned++;
          hud.message(`${t.name}, ${t.title || 'god'}, answers your call!`, 'good', { icon: t.icon });
          hud.showArrival(t, { id: ev.id });
          sfx.play('summon_god');
        } else if (t.class === 'titan') {
          if (!hud.showArrival(t, { id: ev.id })) hud.showBanner(`${t.name} has risen!`, 'titan');
          sfx.play('summon_titan');
        } else if (t.class !== 'minion') {
          sfx.play('train', { volume: t.class === 'worker' ? 0.6 : 0.9 });
        } else this.worldSoundAt(ev.id, 'magic', 0.6);
        break;
      }
      case 'construction':
        if (ev.o === me) this.worldSoundAt(ev.id, 'build');
        break;
      case 'buildingComplete':
        if (ev.o === me && Array.isArray(ev.from) && this.selection) this.selection.replaceMerged(ev.from, ev.id); // a Manor stands where selected Houses were
        if (ev.o === me) {
          const b = BUILDINGS[ev.t];
          hud.message(`${b ? b.name : 'Building'} completed.`, 'info', { icon: b && buildingIcon(ev.t, vs.me && vs.me.pantheon) });
          sfx.play('building_complete');
        }
        break;
      case 'tierUp':
        if (ev.player === me) {
          if (!hud.showAge(ev.tier)) hud.showBanner(`Your ${tierName(ev.tier - 1)} has grown into a ${tierName(ev.tier)}!`, 'good');
          sfx.play('tier_up');
        } else if (ev.player >= 0) {
          // Another side's settlement grows: the news every player of the old RTS games heard, a rival's age a warning.
          const who = this.playerName(ev.player);
          const age = tierName(ev.tier);
          if (vs.isAlly(ev.player)) hud.message(`Your ally ${who} has grown into a ${age}.`, 'good', { icon: '🏛️' });
          else hud.message(`${who} has grown into a ${age}.`, vs.isEnemy(ev.player) ? 'alert' : 'system', { icon: '🏛️' });
        }
        break;
      case 'trade': {
        const what = `${ev.got} ${ev.res}`;
        if (ev.to === me) {
          hud.message(`${this.playerName(ev.from)} sent you ${what}.`, 'good', { icon: RESOURCE_ICONS[ev.res] });
          sfx.play('mine', { volume: 0.8 });
        } else if (ev.from === me) hud.message(`Sent ${what} to ${this.playerName(ev.to)} (the market kept ${ev.amt - ev.got}).`, 'info', { icon: '⚖️' });
        break;
      }
      case 'playerDefeated':
        if (ev.player !== me) hud.message(`${this.playerName(ev.player)} has been defeated.`, 'system', { icon: '🏳️' });
        break;
      case 'campaignSay':
        this.onCampaignSay(ev);
        break;
      case 'objective':
        this.onObjective(ev);
        break;
      case 'waveFront':
        // My share of the wave (it comes just before the 'wave' event): where it comes from, for the banner.
        if (ev.player === vs.myIndex) this.myFront = { n: ev.n, count: ev.count, x: ev.x, y: ev.y };
        break;
      case 'wave': {
        // Trial of the Titans: a wave comes out of the map's edges, a share of it at each player.
        const mine = this.myFront && this.myFront.n === ev.n ? this.myFront : null;
        const at = mine || ev;
        const from = edgeName(vs.width, vs.height, at.x, at.y);
        const boss = ev.boss ? UNITS[ev.boss] : null;
        if (boss) {
          if (!hud.showArrival(boss, { wave: ev.n, count: ev.count })) hud.showBanner(ev.count > 1 ? `Wave ${ev.n}: ${boss.name} leads ${ev.count - 1} monsters!` : `Wave ${ev.n}: ${boss.name} comes!`, 'titan');
          sfx.play('summon_titan', { volume: 0.8 });
        } else {
          hud.showBanner(`Wave ${ev.n}: ${ev.count} monsters!`, 'danger');
          sfx.play('horn', { volume: 0.7 });
        }
        if (mine && mine.count < ev.count) hud.message(`${mine.count} of them come at you from the ${from}.`, 'alert', { icon: '🐉', at });
        else hud.message(`They come from the ${from}.`, 'alert', { icon: '🐉', at });
        hud.minimap.ping(at.x, at.y, boss ? '#ffc840' : '#ff3a2a');
        if (this.input) this.input.noteAlert(at.x, at.y);
        break;
      }
      case 'waveCleared':
        if (vs.me && !vs.me.defeated) {
          hud.message(`Wave ${ev.n} is beaten! The gods reward you with ${ev.gold} gold.`, 'good', { icon: '🐉' });
          sfx.play('tier_up', { volume: 0.6 });
        }
        break;
      case 'peaceEnd':
        hud.showBanner(`The ${PEACE_NAME} is over: war begins!`, 'danger');
        sfx.play('horn');
        break;
      case 'bounty':
        // The renderer shows the floating "+N" gold (or faith).
        if (ev.player === me) this.worldSound('mine', ev.x, ev.y, ev.res === 'f' ? 0.5 : 0.7);
        break;
      case 'resourceDepleted': {
        // The mine has already left the view: where it was comes from the view's memory.
        const m = vs.mineMemory.get(ev.id);
        if (m && vs.isExplored(m.x, m.y)) hud.message('A gold mine has collapsed.', 'info', { icon: '⛏️' });
        break;
      }
      case 'death': {
        // Once defeated, the whole army dies at once: no list of losses under the defeat screen.
        if (ev.o === me && !(vs.me && vs.me.defeated)) {
          const t = ev.k === 'b' ? BUILDINGS[ev.t] : UNITS[ev.t];
          // A wall falls piece by piece: one message for the breach, not one per segment.
          if (ev.k === 'b' && t && t.wall) this.noteBreach(hud);
          else if (ev.k === 'b' && t) {
            this.myBuildingsLost++;
            hud.message(`Your ${t.name} was destroyed.`, 'alert', { icon: '💥' });
          } else if (t && t.class === 'god') hud.message(`${t.name} has fallen! Revive them at a Temple.`, 'alert', { icon: '💀' });
          else if (t && t.class === 'titan') hud.message(`${t.name} has fallen!`, 'alert', { icon: '💀' });
        } else if (ev.k === 'u' && ev.o >= 0 && ev.o !== me && vs.isVisibleAt(ev.x, ev.y)) {
          // Another player's god or Titan falls where my team can see it: good news for a foe's, a warning for an ally's.
          const t = UNITS[ev.t];
          if (t && (t.class === 'god' || t.class === 'titan')) {
            if (vs.isEnemy(ev.o)) hud.message(`${this.playerName(ev.o)}'s ${t.name} has fallen!`, 'good', { icon: '⚔️' });
            else if (vs.isAlly(ev.o)) hud.message(`Your ally ${this.playerName(ev.o)} has lost ${t.name}.`, 'alert', { icon: '💀' });
          }
        }
        playCombatSound(this, ev);
        break;
      }
      case 'attack':
      case 'projectile':
      case 'hit':
      case 'effect':
        playCombatSound(this, ev);
        break;
      case 'godPower': {
        const pw = Object.hasOwn(POWERS, ev.power) ? POWERS[ev.power] : null;
        if (!pw) break;
        const harm = isHarmfulPower(pw);
        if (ev.player === me) {
          hud.message(`${pw.name}!`, 'good', { icon: pw.icon });
          if (pw.tier >= 2 && typeof hud.showPower === 'function') hud.showPower(pw);
          sfx.play('summon_god', { volume: 0.6 });
        } else if (vs.isAlly(ev.player)) {
          hud.message(`${this.playerName(ev.player)} calls on ${pw.name}.`, 'info', { icon: pw.icon });
          if (harm) hud.minimap.ping(ev.x, ev.y, '#ffd84a');
        } else if (harm) {
          // An enemy's strike or cataclysm: everyone hears of it, and sees where it fell.
          if (pw.tier >= 3 && typeof hud.showPower === 'function') hud.showPower(pw, { foe: this.playerName(ev.player) });
          else if (pw.tier >= 3) hud.showBanner(`${this.playerName(ev.player)} unleashes ${pw.name}!`, 'danger');
          else hud.message(`${this.playerName(ev.player)} unleashes ${pw.name}!`, 'alert', { icon: pw.icon, at: ev });
          hud.minimap.ping(ev.x, ev.y, '#ff3a2a');
          if (this.input) this.input.noteAlert(ev.x, ev.y);
        } else hud.message(`${this.playerName(ev.player)} calls on ${pw.name}.`, 'info', { icon: pw.icon });
        break;
      }
      case 'boonOffer':
        if (ev.player === me) {
          hud.message('The Oracle offers a Blessing! Choose one above the console (Alt+1–3).', 'good', { icon: '🔮' });
          sfx.play('milestone', { volume: 0.72 });
        }
        break;
      case 'boonChosen':
        if (ev.player === me) {
          this.myBoonsChosen++;
          const b = getBoon(ev.boon);
          hud.message(b ? `Oracle's Blessing claimed: ${b.name}!` : 'Oracle\'s Blessing claimed!', 'good', { icon: (b && b.icon) || '🔮' });
          sfx.play('boon');
        }
        break;
      case 'relic':
        if (ev.ev === 'house' && ev.player === me) this.myRelicsHoused++;
        break;
      default:
        break;
    }
  }

  /** Combat momentum & killstreak callout ribbon + rising audio cue. */
  onMomentum(callout) {
    if (this.disposed || !this.hud || !callout) return;
    if (this.hud.showMomentum(callout)) sfx.play('streak', { volume: 0.72 });
  }

  /** Achievements unlocked while the match runs: one line each, with a chime. */
  onAchievements(list) {
    if (this.disposed || !this.hud) return;
    for (const a of list) this.hud.message(`Achievement unlocked: ${a.name}`, 'good', { icon: a.icon });
    sfx.play('tier_up', { volume: 0.7 });
  }

  /**
   * Leaving before the game-over screen counts in the career as a loss: a player already defeated
   * (whose allies fought on), or one who quits a running match after its first minute. A match the
   * host ended, or one left in its first minute, is not counted.
   */
  countLeave() {
    if (this.recorder) this.keepReplay(null);
    const vs = this.viewState;
    if (!this.career || !vs || vs.gameOver) return;
    const defeated = !!(vs.me && vs.me.defeated);
    if (defeated || (!this.ended && (vs.time || 0) >= 60)) {
      try {
        // A Trial of the Titans left early counts as a trial that reached its current wave, not a loss.
        const sv = typeof vs.survival === 'function' ? vs.survival() : null;
        if (sv) this.career.finish('survival', { wave: sv.wave });
        else this.career.finish('defeat');
      } catch (err) {
        console.warn('[game] career record failed', err);
      }
      this.countDaily(false);
      if (this.saver) this.saver.onGameOver(); // counted: its autosave would bring it back to count again
      settleMatch(rejoinMatchId(this.launch)); // and so would rejoining it (DESIGN 7)
      if (this.myToken) settleMatch(`rejoin:${this.myToken}`); // a host's too: it can rejoin the game its heir carries on
    }
  }

  /**
   * A daily challenge (DESIGN 9.3) counts once, like the career: its chronicle score as a try at today's
   * best, and the day for the streak. Returns what the game-over screen shows, or null for another game.
   */
  countDaily(won) {
    const vs = this.viewState;
    const day = this.launch && this.launch.daily;
    if (!day || this.dailyCounted || !vs || vs.myIndex < 0) return null;
    this.dailyCounted = true;
    try {
      return { ...recordDaily(day, scoreOf(vs.players[vs.myIndex]).total, won), day, won: !!won, time: vs.time }; // day, won, time: for Copy result
    } catch (err) {
      console.warn('[game] daily record failed', err);
      return null;
    }
  }

  /** "Your wall was breached!" at most once every few seconds while segments fall. */
  noteBreach(hud) {
    const now = performance.now();
    if (now - this.lastBreach < BREACH_MESSAGE_MS) return;
    this.lastBreach = now;
    hud.message('Your wall was breached!', 'alert', { icon: '🧱' });
  }

  /**
   * An alert from the AlertEngine (src/game/alerts.js), already cut down to what the settings allow:
   * its HUD line, sound, minimap ping, the spot Space jumps to, and the flash of a tab left behind.
   */
  onAlert(a) {
    const hud = this.hud;
    if (this.disposed || !hud) return;
    if (a.text) hud.message(a.text, a.kind, a.jump ? { icon: a.icon, at: a.jump } : { icon: a.icon }); // a spot: the card links to it
    if (a.sound) sfx.play(a.sound, { volume: a.volume });
    if (a.ping) hud.minimap.ping(a.ping.x, a.ping.y, a.ping.color);
    if (a.jump && this.input) this.input.noteAlert(a.jump.x, a.jump.y);
    if (a.attention && this.tab) this.tab.attention(a.attention);
    // No tip while the player is under pressure (a warning that the settings silenced was never shown).
    if (a.kind === 'alert' && (a.text || a.sound || a.ping || a.jump)) hud.holdHints();
  }

  worldSoundAt(id, name, volume = 1) {
    const p = this.entityPos(id);
    if (p) this.worldSound(name, p.x, p.y, volume);
  }

  /** The world's ambience (src/game/game-audio.js). */
  updateAmbience(now, cam) {
    updateWorldAmbience(this, now, cam);
  }

  /** Occasional chop / mine / hammer / prayer sounds from own workers working near the camera. */
  ambientSounds(now) {
    playAmbientWorkerSound(this, now);
  }

  // ---------------------------------------------------------------- teardown

  /** Stop everything and free the DOM, listeners, the renderer and the session. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.migrateAbort) {
      this.migrateAbort.abort();
      this.migrateAbort = null;
    }
    if (this.audio) this.audio.dispose();
    cancelAnimationFrame(this.raf);
    if (this.cancelAfterDraw) {
      this.cancelAfterDraw();
      this.cancelAfterDraw = null;
    }
    if (this.photo) this.photo.dispose();
    if (this.ending) this.ending.dispose();
    this.ending = null;
    this.setLoading(false);
    for (const off of this.offs.splice(0)) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    try {
      if (this.session) this.session.stop();
    } catch (err) {
      console.warn('[game] session.stop failed', err);
    }
    if (this.handoffLobby) this.handoffLobby.close();
    this.handoffLobby = null;
    if (!this.keepLobby && this.launch && this.launch.lobby && typeof this.launch.lobby.close === 'function') this.launch.lobby.close();
    try {
      if (this.input) this.input.dispose();
    } catch (err) {
      console.warn('[game] input.dispose failed', err);
    }
    try {
      if (this.renderer) this.renderer.dispose();
    } catch (err) {
      console.warn('[game] renderer.dispose failed', err);
    }
    try {
      if (this.hud) this.hud.dispose();
    } catch (err) {
      console.warn('[game] hud.dispose failed', err);
    }
    if (this.hudRoot) this.hudRoot.textContent = '';
    if (this.bareHud && this.hudRoot.classList) this.hudRoot.classList.remove('hud');
    if (this.canvas) this.canvas.className = '';
    this.root.hidden = true;
    sfx.setListener(NaN, NaN);
    this.renderer = null;
    this.input = null;
    if (typeof window !== 'undefined' && window.__game === this) window.__game = null;
  }

  // ---------------------------------------------------------------- replays

  /**
   * Keep this match's replay (once): at the game-over screen with how it ended, or on leaving
   * (result null) when it ran long enough. The save is in the background; the record stays here for
   * Watch Replay.
   */
  keepReplay(result, winningTeam = null) {
    const rec = this.recorder;
    if (!rec || rec.done) return this.replayRecord;
    let record = null;
    try {
      record = rec.finish({ result, winningTeam });
    } catch (err) {
      console.warn('[game] the replay could not be finished', err);
    }
    this.replayRecord = record;
    if (record) saveReplay(record).catch(() => {});
    // The guests get it too, so they can watch it (only when the game ended, not when the host leaves early).
    if (record && result && this.session && typeof this.session.sendReplay === 'function') {
      try {
        this.session.sendReplay(record);
      } catch (err) {
        console.warn('[game] the replay could not be sent', err);
      }
    }
    return record;
  }

  /** Feed the recorder: every snapshot (for its checksums) and chat line, until the Game goes. */
  hookRecorder(session) {
    const rec = this.recorder;
    rec.attach();
    this.offs.push(this.viewState.on('snapshot', () => rec.sample()));
    this.offs.push(session.onChat((line) => rec.chat(line)));
    this.offs.push(() => rec.detach());
  }

  /** The heir now hosts (adopt): record on from the replay the old host's copy carried, seen through my own eyes. */
  recordOn(session, carried) {
    const rec = ReplayRecorder.resume({ world: session.world, carried });
    if (!rec) return;
    rec.myIndex = this.myIndex;
    this.recorder = rec;
    this.hookRecorder(session);
  }

  /** Can the game-over screen offer Watch Replay? */
  canWatchReplay() {
    return !!this.replayRecord && typeof this.onReplay === 'function' && !this.disposed;
  }

  /** Watch this match's replay from its start (the game-over screen). */
  watchReplay() {
    if (!this.canWatchReplay()) return;
    const record = this.replayRecord;
    const next = this.onReplay;
    this.countLeave();
    this.dispose();
    next(record, {});
  }

  /** A replay going back: start it over at `tick`, keeping the speed, the eyes and the camera. */
  replayFrom(tick) {
    if (!this.replay || this.disposed || typeof this.onReplay !== 'function') return;
    const s = this.session;
    const record = this.replay.record;
    const opts = { startAt: tick, viewer: s.myIndex, speed: s.speed, paused: !!s.userPaused && !s.ended, camera: this.cameraState(), keyframes: s.keyframes };
    const next = this.onReplay;
    this.dispose();
    next(record, opts);
  }

  cameraState() {
    const c = this.renderer && this.renderer.camera;
    return c ? { x: c.goal.x, y: c.goal.y, distance: c.goalDistance, yaw: c.yaw || 0, tilt: c.tilt || 0 } : null;
  }

  restoreCamera(st) {
    const c = this.renderer && this.renderer.camera;
    if (!c || !st) return;
    c.yaw = Number.isFinite(st.yaw) ? st.yaw : 0;
    c.tilt = Number.isFinite(st.tilt) ? st.tilt : 0;
    if (Number.isFinite(st.distance)) c.setDistance(st.distance, true);
    c.centerOn(st.x, st.y);
  }

  /** True when the game-over screen may offer Play Again (a game against the computer) or Rematch (online). */
  canRematch() {
    return !this.disposed && (typeof this.onRematch === 'function' || this.onlineRematch() !== null);
  }

  /**
   * An online game's rematch (DESIGN 7), once it is over: 'host' when this browser hosts a room that can be a
   * lobby again (its own, or the one it opened taking the game over), 'client' while the host has not left
   * without one; else null.
   */
  onlineRematch() {
    const s = this.session;
    const vs = this.viewState;
    if (typeof this.onRematchOnline !== 'function' || this.replay || this.disposed || this.leaving || this.migrating || !s || !vs || !vs.gameOver) return null;
    if (s.isHost) return this.rematchLobby() ? 'host' : null;
    return this.myToken && !this.rematchClosed && (this.rematchRoom || typeof s.askRematch === 'function') ? 'client' : null;
  }

  /** The room that becomes the rematch's lobby: an online LobbyHost of this started game, or null. */
  rematchLobby() {
    const l = this.handoffLobby || (this.launch && this.launch.lobby);
    return l && typeof l.reopen === 'function' && l.online && l.started && !l.closed ? l : null;
  }

  /** The game-over button's words: Play Again, or online Rematch (Join Rematch once the host's room is open, Waiting… after asking). */
  rematchLabel() {
    if (this.onlineRematch() !== 'client') return this.onlineRematch() === 'host' ? 'Rematch' : 'Play Again';
    if (this.rematchRoom) return 'Join Rematch';
    return this.rematchAsked ? 'Waiting for the host…' : 'Rematch';
  }

  /** A client that asked for a rematch waits for the host's room: the button says so and does nothing meanwhile. */
  get rematchWaiting() {
    return this.onlineRematch() === 'client' && this.rematchAsked && !this.rematchRoom;
  }

  /**
   * Rematch online. The host turns its room back into the lobby (same players, sides and settings), tells the
   * players still here and goes there. A client joins that room once it is open; before that it asks the host
   * for one and goes as soon as the host opens it.
   */
  rematchOnline(kind) {
    const s = this.session;
    const go = this.onRematchOnline;
    if (kind === 'host') {
      const lobby = this.rematchLobby();
      if (!lobby.reopen({ setup: s.setup, myIndex: s.myIndex, name: this.settings.name })) return this.quitToMenu();
      s.inviteRematch(lobby.roomCode);
      if (this.handoffLobby === lobby) this.handoffLobby = null; // the lobby lives on in the menu
      else if (this.launch && this.launch.lobby === lobby) this.keepLobby = true;
      this.countLeave();
      this.dispose();
      go({ lobby });
      return;
    }
    if (!this.rematchRoom) {
      if (this.rematchAsked) return;
      this.rematchAsked = true;
      if (!s.askRematch()) {
        this.rematchAsked = false;
        if (this.hud) this.hud.message('The host has left: there is no rematch to join.', 'system');
        return;
      }
      if (this.hud) {
        this.hud.message('You asked for a rematch. You go to the lobby when the host opens it.', 'system', { icon: '⚔' });
        this.hud.overlays.refreshGameOver();
      }
      return;
    }
    const join = { roomCode: this.rematchRoom, token: this.myToken, transport: this.netTransport(), name: s.playerName(s.myIndex) };
    this.countLeave();
    this.dispose();
    go({ join });
  }

  /** The session's word on a rematch: on a client, the host's room is open again (on the host the chat says who asked). */
  onNetRematch(info) {
    if (this.disposed || !info || !info.room || this.session.isHost) return;
    this.rematchRoom = info.room;
    if (this.rematchAsked) return this.rematch();
    if (!this.hud) return;
    this.hud.message('The host is back in the lobby for a rematch.', 'good', { icon: '⚔' });
    this.hud.overlays.refreshGameOver(true);
  }

  /** Play Again: leave this match (counted like Return to Menu) and start the same lobby anew. */
  rematch() {
    if (!this.canRematch()) return;
    const online = this.onlineRematch();
    if (online) return this.rematchOnline(online);
    const next = this.onRematch;
    this.countLeave();
    this.dispose();
    next();
  }

  /** Can the game-over screen offer Play on Normal? A won game against Easy computer players only, played here alone. */
  canStepUp() {
    const vs = this.viewState;
    return !this.disposed && typeof this.onStepUp === 'function' && !!(vs && vs.gameOver) && vs.gameOver.winningTeam === vs.myTeam;
  }

  /** Play on Normal: leave this match (counted like Return to Menu) and start the same lobby with its AIs on Normal. */
  stepUp() {
    if (!this.canStepUp()) return;
    const next = this.onStepUp;
    this.countLeave();
    this.dispose();
    next();
  }

  /** The guided first match's Play vs AI (Easy): leave the lesson (counted like Return to Menu) for a Play vs AI lobby. */
  playVsAI() {
    const next = this.onPlayVsAI;
    if (this.disposed || typeof next !== 'function') return;
    this.countLeave();
    this.dispose();
    next();
  }

  /** Can the match be saved now (F10 menu)? A solo match against the computer that is still being played. */
  canSave() {
    return !!(this.saver && this.saver.canSave());
  }

  /** Save to a slot ('1'..'3', or the autosave). Resolves with the slot's info; rejects with a message to show. */
  saveGame(slot) {
    if (!this.saver) return Promise.reject(new Error('This game cannot be saved.'));
    return this.saver.save(slot);
  }

  /**
   * Save & Quit: keep the match in the autosave slot (Continue on the title screen) and leave. The
   * match is not counted in the career yet: it counts when it ends, after it is carried on.
   */
  async saveAndQuit() {
    if (this.disposed) return;
    await this.saveGame(AUTO_SLOT);
    if (this.disposed) return;
    this.dispose();
    if (this.onExit) this.onExit();
  }

  /** Can the F10 menu load a saved game here? A solo match against the computer (the matches that can be saved). */
  canLoad() {
    return typeof this.onLoad === 'function' && this.canSave();
  }

  /** Is this saved game's info (save-store listSaves) a save of this very match? */
  isOwnSave(info) {
    return !!(info && this.saver && info.matchId && info.matchId === this.saver.matchId);
  }

  /**
   * Load Game from the F10 menu (DESIGN 9.4): leave this match for a saved one. Leaving counts like Quit to
   * Menu (a loss after the first minute), except when the save is of this very match: then nothing is counted.
   * Rejects with a message to show when the slot cannot be read (the match goes on).
   */
  loadSave(slot) {
    if (this.disposed || !this.canLoad()) return Promise.reject(new Error('A saved game cannot be loaded now.'));
    return this.onLoad(slot, (launch) => this.leaveForLoad(launch));
  }

  /** The saved game was read: count this match unless the save is of it, and tear it down (no onExit: the loaded game follows). */
  leaveForLoad(launch) {
    if (this.disposed) return;
    const extra = launch && launch.resume && launch.resume.extra;
    const own = !!(extra && this.saver && extra.matchId && extra.matchId === this.saver.matchId);
    if (!own) this.countLeave();
    this.dispose();
  }

  /** Leave the match and go back to the title screen. */
  quitToMenu() {
    if (this.disposed || this.leaving) return;
    const s = this.session;
    // The heir records on from the replay so far (prepareHandoff): keep it before countLeave finishes it.
    if (s && s.isHost && s.canHandOff && this.recorder && !this.recorder.done && this.recorder.cmds.length <= MAX_HANDOFF_REPLAY_COMMANDS) this.quitCarry = this.recorder.carry();
    this.countLeave();
    // A host with other players hands the game over first (DESIGN 7): it goes on in the heir's browser.
    if (s && s.isHost && s.canHandOff && s.clients && s.clients.size) {
      this.leaving = true;
      const heir = s.playerName(s.heir);
      if (this.hud) this.hud.overlays.showWaiting(`Handing the game to ${heir}…`, 'Leaving');
      let carried = false;
      s.handOff().then((ok) => {
        carried = !!ok;
      }, (err) => console.warn('[game] hand-over failed', err)).finally(() => {
        if (this.disposed) return;
        this.dispose();
        // The title screen says where the game went (and that Rejoin takes the seat back).
        if (this.onExit) this.onExit(carried ? { notice: `${heir} now hosts the game. Rejoin Online Game takes your seat back.` } : undefined);
      });
      return;
    }
    if (s && s.isHost && !s.canHandOff) dropHostTicket(this.myToken);
    this.dispose();
    if (this.onExit) this.onExit();
  }

  // ---------------------------------------------------------------- online: pause and host migration (DESIGN 7)

  /** Follow this session's chat, marks, end and pauses (and stop following the one before). */
  listenTo(session) {
    for (const off of this.sessionOffs.splice(0)) off();
    if (!session) return;
    this.sessionOffs.push(session.onChat((line) => this.onChat(line)));
    if (typeof session.onMark === 'function') this.sessionOffs.push(session.onMark((mark) => this.onMark(mark)));
    this.sessionOffs.push(session.onEnd((info) => this.onEnd(info)));
    if (typeof session.onRematch === 'function') this.sessionOffs.push(session.onRematch((info) => this.onNetRematch(info)));
    if (typeof session.onPause === 'function') this.sessionOffs.push(session.onPause((p) => this.onNetPause(p)));
    if (typeof session.onReplayRecord === 'function') this.sessionOffs.push(session.onReplayRecord((rec) => this.onHostReplay(rec)));
  }

  /**
   * A guest's copy of the match's replay, sent by the host when the game is over (DESIGN 9.5): checked, seen from
   * my seat and with my result, kept with my replays, and offered as Watch Replay on the game-over screen.
   */
  onHostReplay(raw) {
    if (this.disposed || this.replay || this.replayRecord) return;
    const clean = sanitizeReplay(raw);
    if (!clean) return;
    const vs = this.viewState;
    const me = vs ? vs.myIndex : -1;
    const wt = vs && vs.gameOver ? vs.gameOver.winningTeam : clean.winningTeam;
    const result = clean.result === 'survival' ? 'survival' : me < 0 ? null : wt === null || wt === undefined ? 'draw' : wt === vs.myTeam ? 'victory' : 'defeat';
    this.replayRecord = { ...clean, pov: me, result };
    saveReplay(this.replayRecord).catch(() => {});
    if (this.hud && this.hud.overlays) this.hud.overlays.refreshGameOver();
  }

  /** Is this an online game, which pauses for everyone (not a match against the computer only)? */
  get online() {
    const s = this.session;
    return !!(s && !this.replay && typeof s.sendPause === 'function' && (!s.isHost || (s.clients && s.clients.size > 0) || this.handoffLobby || (this.launch && this.launch.lobby && this.launch.lobby.online)))
      && !isSolo(s);
  }

  /** Pause the online game for everyone, or resume it (the Pause key, the game menu, the pause bar). */
  togglePause() {
    const s = this.session;
    if (!this.online) return this.toggleKeyPause();
    if (this.ended || this.disposed) return false;
    const vs = this.viewState;
    if (vs && vs.gameOver && !s.pause) return false;
    // A fallen player watches: the host takes neither a pause nor a resume from them (HostSession.setPause).
    if (vs && vs.me && vs.me.defeated) return false;
    s.sendPause(!s.pause);
    return true;
  }

  /**
   * The Pause key against the computer (DESIGN 9, "Pause"): the match stops, the pause bar says so, and
   * the camera stays free to look around (orders given now are carried out when it goes on). The key
   * again, or the bar's Resume, goes on. Not in a replay (its own Space), at the end, or under an overlay.
   */
  toggleKeyPause() {
    if (this.replay || this.ended || this.disposed || !this.viewState) return false;
    if (this.keyPaused) {
      this.endKeyPause();
      this.setPaused(false);
      sfx.play('select', { volume: 0.6 });
      return true;
    }
    if (this.viewState.gameOver || this.paused || (this.hud && this.hud.overlays && this.hud.overlays.open)) return false;
    if (!this.setPaused(true)) return false;
    this.keyPaused = true;
    if (this.hud && typeof this.hud.setPause === 'function') this.hud.setPause({ solo: true });
    sfx.play('click', { volume: 0.6 });
    return true;
  }

  endKeyPause() {
    this.keyPaused = false;
    if (this.hud && typeof this.hud.setPause === 'function') this.hud.setPause(null);
  }

  onNetPause(p) {
    this.netPause = p ? { ...p } : null;
    if (!p && this.viewState) this.viewState.resetClock();
    if (this.hud && typeof this.hud.setPause === 'function') this.hud.setPause(this.netPause);
    sfx.play(p ? 'click' : 'select', { volume: 0.6 });
  }

  /** How this browser reaches the other players: the lobby's transport ('peer', or 'local' between tabs). */
  netTransport() {
    const l = this.launch || {};
    return l.transport || (l.lobby && l.lobby.transport) || (readTicket() || {}).transport || 'peer';
  }

  /**
   * As host of an online game, keep an heir ready (DESIGN 7): the session sends them the whole game every
   * few seconds. This browser keeps a ticket into the heir's room, so that after a reload it can take its seat back there.
   */
  async prepareHandoff(session, tokens, here) {
    const humans = session.setup.players.filter((p) => p.kind === 'human').length;
    if (humans < 2 || isTutorial(session.setup) || this.mission) return;
    let mods;
    try {
      mods = await Promise.all([loadSaveGame(), import('../net/handoff.js')]);
    } catch (err) {
      console.warn('[game] host migration is not available', err);
      return;
    }
    if (this.disposed || session !== this.session || session.stopped) return;
    const [saveGame, net] = mods;
    const room = makeRoomCode();
    // The replay so far rides along (not past MAX_HANDOFF_REPLAY_COMMANDS: the copy goes out every few seconds),
    // so the heir keeps recording and everyone still gets Watch Replay at the end.
    // (A host quitting through the menu has finished its own copy first, countLeave: the last copy goes with what
    // it had then, quitCarry, as the world has not moved since.)
    const extra = (world) => {
      const r = this.recorder;
      if (!r) return {};
      if (r.done) return this.quitCarry && this.quitCarry.tick === world.tickCount ? { replay: this.quitCarry } : {};
      return r.cmds.length <= MAX_HANDOFF_REPLAY_COMMANDS ? { replay: r.carry() } : {};
    };
    session.enableHandoff({ room, here, tokens, pack: (world, ais) => net.encodeState(JSON.stringify(saveGame.packMatch(world, ais, extra(world)))) });
    if (this.myToken) saveTicket({ roomCode: room, token: this.myToken, myIndex: session.myIndex, name: session.playerName(session.myIndex), transport: this.netTransport(), proof: session.proofs.get(session.myIndex) });
  }

  /**
   * The host left: carry the game on (DESIGN 7). The heir builds it from the copy the host sent and opens the
   * planned room; everyone else connects there with their token. The view, the HUD and the renderer stay:
   * only the session under them changes. If that fails, the game ends as it always did.
   */
  async migrate(reason, { plan, backup }) {
    const old = this.session;
    const mine = plan.heir === this.myIndex;
    this.migrating = true;
    if (this.migrateAbort) this.migrateAbort.abort();
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.migrateAbort = ac;
    const signal = ac ? ac.signal : null;
    this.netPause = null;
    if (this.hud) {
      if (typeof this.hud.setPause === 'function') this.hud.setPause(null);
      if (this.input) this.input.cancelMode();
      this.hud.overlays.showWaiting(mine ? 'The host has left. You take the game over…' : `The host has left. ${old.playerName(plan.heir)} takes the game over…`, 'Host Left');
    }
    const transport = this.netTransport();
    const name = old.playerName(this.myIndex);
    try {
      const net = await import('../net/handoff.js');
      let session;
      let lobby = null;
      let carried = null; // the replay so far, from the host's copy (prepareHandoff)
      // Only my own link may have gone: if the host takes me back, nothing moves (a split game would be worse).
      // (A host who quit through the menu said it hands over: no need to ask.)
      const back = reason === REASONS.HOST_QUIT ? null : await net.reachHost({ plan, token: this.myToken, name, transport, signal });
      if (this.disposed) {
        if (back) back.conn.close('left');
        return;
      }
      // If what follows does not work out, Rejoin (and the title screen's) tries the new room.
      if (!back && this.myToken && !mine) saveTicket({ roomCode: plan.room, token: this.myToken, myIndex: this.myIndex, name, transport, proof: plan.proof });
      if (back) {
        session = new ClientSession({ setup: back.setup, myIndex: back.myIndex, conn: back.conn, mapData: old.mapData, viewState: this.viewState });
      } else if (mine) {
        const [ai, saveGame] = await Promise.all([loadAI(), loadSaveGame()]);
        const aiFactory = (ai && ai.createAI) || idleAI;
        ({ session, lobby } = await net.takeOver({
          plan, backup, transport,
          makeSession: (save) => {
            const loaded = saveGame.unpackMatch(save);
            carried = loaded.extra.replay || null;
            return new HostSession({
              setup: loaded.world.setup, myIndex: this.myIndex, conns: new Map(), resumed: true, viewState: this.viewState,
              createWorld: () => loaded.world,
              createAI: (world, index, difficulty, opts) => loaded.ais.get(index) || aiFactory(world, index, difficulty, opts),
              createVoices: (ai && ai.createVoices) || null,
            });
          },
        }));
      } else {
        const info = await net.followHeir({ plan, token: this.myToken, name, transport, signal });
        session = new ClientSession({ setup: info.setup, myIndex: info.myIndex, conn: info.conn, mapData: old.mapData, viewState: this.viewState });
      }
      if (this.disposed) {
        session.stop();
        if (lobby) lobby.close();
        return;
      }
      this.adopt(session, lobby, !!back, carried);
    } catch (err) {
      console.warn('[game] the game could not move to a new host', err);
      this.migrating = false;
      if (this.disposed) return;
      if (this.hud) this.hud.overlays.hideWaiting();
      // The heir may still carry the game on (it may just be slow to open its room): a player who could not
      // follow keeps the ticket into that room and is offered Rejoin, as after a lost link, even when the host
      // quit through the menu (whose 'host-quit' would drop the ticket and say the game was closed).
      this.onEnd({ reason: mine ? reason : REASONS.HOST_LEFT });
    } finally {
      if (this.migrateAbort === ac) this.migrateAbort = null;
    }
  }

  /**
   * Carry on with the session of the game's new host (DESIGN 7): this browser's own, or the heir's (or the old host's, reached again).
   * An heir that now hosts records on from the replay the old host's copy carried (none: no replay of this match).
   */
  adopt(session, lobby, reconnected = false, carried = null) {
    this.dedupUntil = Date.now() + 2000;
    this.listenTo(session);
    this.session = session;
    if (this.handoffLobby) this.handoffLobby.close();
    this.handoffLobby = lobby;
    this.migrating = false;
    this.ended = false;
    // The game went back a few seconds: the units' motion history is of a future that will not happen.
    this.viewState.resetMotion();
    const t = this.viewState.time || 0;
    if (this.alerts && typeof this.alerts.resetTime === 'function') this.alerts.resetTime(t);
    if (this.chronicle && typeof this.chronicle.resetTime === 'function') this.chronicle.resetTime(t);
    if (this.career && typeof this.career.resetTime === 'function') this.career.resetTime(t);
    session.start();
    if (session.isHost && carried && !this.recorder && !this.replay && session.world) this.recordOn(session, carried);
    if (this.hud) {
      this.hud.overlays.hideWaiting();
      if (reconnected) this.hud.message('Reconnected to the host.', 'system', { icon: '🔁' });
      else this.hud.message(session.isHost ? 'You now host the game. It goes on from a few seconds before the host left.' : 'The game goes on with its new host, from a few seconds before the host left.', 'system', { icon: '🔁' });
      if (typeof this.hud.setPause === 'function') this.hud.setPause(session.pause);
    }
    this.netPause = session.pause ? { ...session.pause } : null;
    // A new host keeps an heir ready in turn (and a ticket into that heir's room).
    if (session.isHost && lobby) this.prepareHandoff(session, lobby.gameTokens(), lobby.roomCode);
  }

}
