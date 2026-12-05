// Unit tests for PR 3: WASD camera preset, 64-unit combat-priority box selection,
// Manor 2x2 House snap, Esc pause menu, touch own-building selection & card toggle chip,
// gamepad hover/select/minimap/alert/Y-button/lazy MenuPad, input-aware tutorial/tips,
// and ARIA modal/tablist/focus/select-menu accessibility.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { WASD_PRESET, isWasdPreset, cleanBindings, bindingsOf } from '../../src/ui/key-bindings.js';
import { buildKeyPanel } from '../../src/ui/key-panel.js';
import { getSettings, saveSettings } from '../../src/settings.js';
import { Selection, MAX_SELECTION } from '../../src/ui/hud-selection.js';
import { snapHouseToManor, manorOriginAt } from '../../src/game/placement.js';
import { tapButton } from '../../src/ui/touch-input.js';
import { CardView } from '../../src/ui/hud-card.js';
import { GamepadInput, MenuPad, PAD } from '../../src/ui/gamepad-input.js';
import { optionPages, Overlays } from '../../src/ui/hud-overlays.js';
import { tutorialFooterText } from '../../src/ui/hud-tutorial.js';
import { tipSteps } from '../../src/ui/hud-tips.js';
import { ViewState } from '../../src/game/view-state.js';
import { makeWorld, place, spawn } from '../sim/helpers.js';

before(installFakeDom);

test('WASD_PRESET binds WASD camera and conflict-free Grid card keys in one click', () => {
  const cleaned = cleanBindings(WASD_PRESET);
  assert.equal(isWasdPreset(cleaned), true);
  const full = bindingsOf(cleaned);
  assert.equal(new Set(Object.values(full)).size, Object.keys(full).length, 'every action has a unique key');
  saveSettings({ cardKeys: 'classic', keyBindings: {} });
  const panel = buildKeyPanel({ win: null });
  const wasdBtn = panel.el.find('mw-key-wasd');
  assert.ok(wasdBtn, 'WASD Camera Preset button exists');
  assert.equal(wasdBtn.disabled, false);
  wasdBtn.click();
  assert.equal(getSettings().cardKeys, 'grid');
  assert.equal(isWasdPreset(getSettings().keyBindings), true);
  assert.equal(wasdBtn.disabled, true);
  panel.dispose();
  saveSettings({ cardKeys: 'classic', keyBindings: {} });
});

test('MAX_SELECTION is 64', () => {
  assert.equal(MAX_SELECTION, 64);
});

test('snapHouseToManor aligns a House onto a 2x2 Manor grid and detects completing a Manor', () => {
  const w = makeWorld();
  place(w, 0, 'house', 16, 16);
  place(w, 0, 'house', 18, 16);
  place(w, 0, 'house', 16, 18);
  const vs = new ViewState({ setup: w.setup, mapData: w.mapData, myIndex: 0 });
  vs.pushSnapshot(w.getSnapshot(), 50);
  vs.explored.fill(1);
  vs.visible.fill(1);
  // Cursor 1 tile off the 4th corner (19, 19) snaps cleanly to (18, 18) and flags completesManor.
  const s = snapHouseToManor(vs, 0, 19, 19);
  assert.deepEqual(s, { tx: 18, ty: 18, snapped: true, completesManor: true });
  assert.deepEqual(manorOriginAt(vs, 0, 18, 18), { tx: 16, ty: 16, size: 4 });
  assert.equal(manorOriginAt(vs, 0, 24, 24), null);
});

test('touch tapButton selects own completed buildings while preserving worker repair, build, and Shrine pray', () => {
  const mk = ({ units = [1], workers = [], under = null } = {}) => ({
    mode: { kind: 'normal' },
    sel: { ownUnitIds: () => units },
    ownWorkers: () => workers,
    vs: { myIndex: 0 },
    canvasPoint: (x, y) => ({ x, y }),
    pick: () => under,
  });
  // Combat unit selected + tap own TC -> select TC (0)
  assert.equal(tapButton(mk({ units: [1], workers: [], under: { k: 'b', o: 0, t: 'town_center', bp: 1, hp: 1500, mhp: 1500 } }), 5, 5), 0);
  // Worshipper selected + tap own full-HP Barracks -> select Barracks (0)
  assert.equal(tapButton(mk({ units: [1], workers: [1], under: { k: 'b', o: 0, t: 'barracks', bp: 1, hp: 900, mhp: 900 } }), 5, 5), 0);
  // Worshipper selected + tap own damaged building -> repair (2)
  assert.equal(tapButton(mk({ units: [1], workers: [1], under: { k: 'b', o: 0, t: 'barracks', bp: 1, hp: 400, mhp: 900 } }), 5, 5), 2);
  // Worshipper selected + tap own unfinished site -> build (2)
  assert.equal(tapButton(mk({ units: [1], workers: [1], under: { k: 'b', o: 0, t: 'barracks', bp: 0.4, hp: 400, mhp: 900 } }), 5, 5), 2);
  // Worshippers only + tap own completed Shrine -> pray (2)
  assert.equal(tapButton(mk({ units: [1], workers: [1], under: { k: 'b', o: 0, t: 'shrine', bp: 1, hp: 700, mhp: 700 } }), 5, 5), 2);
  // Combat unit selected + tap own completed Shrine -> select Shrine (0)
  assert.equal(tapButton(mk({ units: [2], workers: [], under: { k: 'b', o: 0, t: 'shrine', bp: 1, hp: 700, mhp: 700 } }), 5, 5), 0);
});

test('CardView exposes touch-tappable autocast/repeat toggle chip without firing activation', () => {
  const grid = document.createElement('div');
  const tip = document.createElement('div');
  const activated = [];
  const toggled = [];
  const cv = new CardView(grid, tip, { onActivate: (b) => activated.push(b.id), onToggle: (b) => toggled.push(b.id) });
  const card = new Array(12).fill(null);
  card[0] = { id: 'train:warrior', title: 'Train Warrior', icon: '⚔️', keyLabel: 'W', state: 'ready', queued: 0, autocast: false, toggle: { kind: 'repeat' } };
  cv.render(card);
  const chip = cv.slots[0].toggle;
  assert.equal(chip.hidden, false);
  chip.click();
  assert.deepEqual(toggled, ['train:warrior']);
  assert.deepEqual(activated, [], 'tapping the toggle chip does not also activate the button');
});

test('GamepadInput supports hover tooltips, custom select mousedown, PAD.Y autocast/attack-move, and lazy MenuPad', () => {
  const gp = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const press = (b, on = true) => { gp.buttons[b] = { pressed: on, value: on ? 1 : 0 }; };
  const selEl = document.createElement('select');
  const events = [];
  selEl.addEventListener('mouseenter', () => events.push('enter'));
  selEl.addEventListener('mousedown', () => events.push('mousedown'));
  selEl.addEventListener('contextmenu', () => events.push('contextmenu'));
  const canvas = document.createElement('canvas');
  let over = selEl;
  const doc = { body: document.createElement('div'), createElement: (t) => document.createElement(t), elementFromPoint: () => over, addEventListener() {}, removeEventListener() {} };
  const modes = [];
  const input = {
    canvas,
    mode: { kind: 'normal' },
    mx: 100,
    my: 100,
    ownUnits: () => [1],
    setMode: (m) => modes.push(m),
    sel: { clear() {} },
    hud: { overlays: { open: null }, message() {} },
    renderer: { camera: { goalDistance: 30, setDistance() {} } },
    disposed: false,
    onMouseDown() {},
    onMouseMove() {},
    onMouseUp() {},
  };
  const ctl = new GamepadInput(input, { nav: { getGamepads: () => [gp] }, doc });
  press(PAD.A, true);
  ctl.update(0.016);
  press(PAD.A, false);
  assert.ok(events.includes('enter'), 'hovering a UI element fires mouseenter for tooltips');
  assert.ok(events.includes('mousedown'), 'PAD.A over <select> dispatches mousedown for select-menu');
  press(PAD.Y, true);
  ctl.update(0.016);
  press(PAD.Y, false);
  assert.ok(events.includes('contextmenu'), 'PAD.Y over HUD dispatches contextmenu to toggle auto');
  over = canvas;
  ctl.update(0.016);
  press(PAD.Y, true);
  ctl.update(0.016);
  assert.deepEqual(modes, [{ kind: 'target', order: 'attack' }], 'PAD.Y over map enters Attack-Move');
  ctl.dispose();

  // Lazy MenuPad does not start rAF until a gamepad connects.
  let rafCalls = 0;
  const listeners = new Map();
  const win = { addEventListener: (k, fn) => listeners.set(k, fn), removeEventListener: (k) => listeners.delete(k) };
  let connected = false;
  const mp = new MenuPad({ nav: { getGamepads: () => (connected ? [gp] : []) }, doc });
  mp.startLazy(win, () => { rafCalls++; });
  assert.equal(rafCalls, 0, 'idle desktop does not spin rAF');
  connected = true;
  listeners.get('gamepadconnected')();
  assert.equal(rafCalls, 1, 'starts polling on gamepadconnected');
  mp.dispose();
});

test('optionPages supports ArrowLeft/ArrowRight tab switching and Overlays sets ARIA dialog attributes', () => {
  const pages = optionPages([['a', 'First', []], ['b', 'Second', []]]);
  const [t0, t1] = pages.tabs.children;
  assert.equal(t0.tabIndex, 0);
  assert.equal(t1.tabIndex, -1);
  t0.fire('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(t1.getAttribute('aria-selected'), 'true');
  assert.equal(t1.tabIndex, 0);
  assert.equal(t0.tabIndex, -1);

  const root = document.createElement('div');
  const ov = new Overlays(root, {});
  const wrap = ov.show('menu', document.createElement('div'));
  assert.equal(wrap.getAttribute('role'), 'dialog');
  assert.equal(wrap.getAttribute('aria-modal'), 'true');
  ov.hide();
});

test('tutorialFooterText and tipSteps adapt to touch, WASD, and Grid modes', () => {
  assert.match(tutorialFooterText({ touch: true, wasd: false }), /one finger/);
  assert.match(tutorialFooterText({ touch: false, wasd: true }), /WASD/);
  assert.match(tutorialFooterText({ touch: false, wasd: false }), /arrow keys/);

  const w = makeWorld();
  const vs = new ViewState({ setup: w.setup, mapData: w.mapData, myIndex: 0 });
  vs.pushSnapshot(w.getSnapshot(), 50);
  const touchSteps = tipSteps(vs, { touch: true });
  assert.match(touchSteps[0].text, /Hold and drag/);
  const gridSteps = tipSteps(vs, { grid: true });
  assert.deepEqual(gridSteps[1].keys, []);
  const classicSteps = tipSteps(vs);
  assert.deepEqual(classicSteps[1].keys, ['B', 'H']);

  // Selection combat-priority sanity: Selection accepts up to 64 units
  for (let i = 0; i < 40; i++) spawn(w, 0, 'warrior', 14 + (i % 8), 14 + Math.floor(i / 8));
  vs.pushSnapshot(w.getSnapshot(), 100);
  const sel = new Selection(vs);
  const allIds = [...vs.entities.values()].filter((e) => e.k === 'u' && e.o === 0).map((e) => e.id);
  sel.set(allIds);
  assert.ok(sel.size > 24 && sel.size <= MAX_SELECTION);
});
