// The after-game chronicle screen (src/ui/hud-chronicle.js, src/ui/hud-overlays.js): tabs,
// awards and the timeline chart. Fake DOM, fake game.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Overlays } from '../../src/ui/hud-overlays.js';
import { Chronicle } from '../../src/game/chronicle.js';
import { chronicleView, niceStep } from '../../src/ui/hud-chronicle.js';
import { installFakeDom } from './fake-dom.js';

before(installFakeDom);

const stats = (o) => ({ gathered: 0, gold: 0, wood: 0, faith: 0, unitsTrained: 0, kills: 0, losses: 0, buildings: 0, razed: 0, killValue: 0, lostValue: 0, army: 0, ...o });

function view(time = 600) {
  return {
    myIndex: 0,
    myTeam: 1,
    time,
    gameOver: { winningTeam: 1 },
    players: [
      { i: 0, name: 'Austin', team: 1, pantheon: 'greek', color: '#d63a3a', tier: 3, up: ['a'], stats: stats({ kills: 30, gathered: 5000, gold: 3000, wood: 2000, razed: 4, killValue: 2500, army: 40 }) },
      { i: 1, name: 'AI', team: 2, pantheon: 'norse', color: '#3a78d6', tier: 2, up: [], defeated: true, stats: stats({ kills: 9, gathered: 6000, faith: 300, killValue: 400, lostValue: 2500 }) },
    ],
  };
}

function chronicleOf(vs) {
  const c = new Chronicle();
  for (let t = 0; t <= vs.time; t += 30) {
    c.observe({ time: t, players: vs.players.map((p) => ({ ...p, stats: { ...p.stats, army: Math.round(p.stats.army * t / vs.time), kills: Math.round(p.stats.kills * t / vs.time) } })), gameOver: null });
  }
  return c;
}

test('the victory screen opens on the summary with the score and the awards', () => {
  const vs = view();
  const game = { viewState: vs, chronicle: chronicleOf(vs), quitToMenu() {} };
  const root = document.createElement('div');
  const ov = new Overlays(root, game);
  ov.showGameOver({ result: 'victory', winningTeam: 1 });
  assert.equal(ov.name, 'gameover');
  assert.ok(root.find('hud-chronicle'));
  assert.match(root.textContent, /Score/);
  const awards = root.findAll('hud-ch-award');
  const ids = awards.map((a) => a.dataset.award);
  assert.ok(ids.includes('warlord') && ids.includes('treasurer'), ids.join());
  const warlord = awards.find((a) => a.dataset.award === 'warlord');
  assert.ok(warlord.className.includes('is-mine'), 'my award is lit');
  assert.match(warlord.textContent, /Austin/);
});

test('the tabs swap the body: economy, military and the timeline chart', () => {
  const vs = view();
  const node = chronicleView(vs, 1, chronicleOf(vs));
  node.button('Economy').click();
  assert.match(node.textContent, /Gold/);
  assert.match(node.textContent, /3,000/);
  node.button('Military').click();
  assert.match(node.textContent, /Razed/);
  assert.match(node.textContent, /Largest army/);
  node.button('Timeline').click();
  const paths = node.all('path');
  assert.equal(paths.length, 2, 'a line per player');
  assert.equal(paths[0].getAttribute('stroke'), '#d63a3a');
  assert.ok(paths[0].getAttribute('class').includes('is-mine'));
  assert.ok(paths[0].getAttribute('d').startsWith('M'));
  const before = paths[0].getAttribute('d');
  node.button('Kills').click();
  assert.notEqual(node.all('path')[0].getAttribute('d'), before, 'another metric, another line');
});

test('without a chronicle the timeline says why it is empty and nothing breaks', () => {
  const node = chronicleView(view(20), 1, null);
  node.button('Timeline').click();
  assert.equal(node.all('path').length, 0);
  assert.match(node.textContent, /every 30 seconds/);
});

test('a hostile colour from the host never reaches the chart', () => {
  const vs = view();
  vs.players[1].color = 'url(javascript:alert(1))';
  const node = chronicleView(vs, 1, chronicleOf(vs));
  node.button('Timeline').click();
  assert.equal(node.all('path')[1].getAttribute('stroke'), '#888888');
});

test('axis steps are whole numbers, so no two grid labels read the same', () => {
  for (const max of [1, 2, 3, 7, 9, 10, 23, 99, 640, 5249]) {
    const step = niceStep(max);
    assert.ok(Number.isInteger(step) && step >= 1, `${max} -> ${step}`);
  }
  assert.equal(niceStep(10), 3, 'a 2.5 step rounds up');
  assert.equal(niceStep(100), 25);
});

test('Play Again leads the game-over buttons only when the game offers it', () => {
  const vs = view();
  let rematched = 0;
  const game = { viewState: vs, chronicle: null, quitToMenu() {}, canRematch: () => true, rematch: () => rematched++ };
  const root = document.createElement('div');
  new Overlays(root, game).showGameOver({ result: 'victory', winningTeam: 1 });
  root.button('Play Again').click();
  assert.equal(rematched, 1);
  const root2 = document.createElement('div');
  new Overlays(root2, { ...game, canRematch: () => false }).showGameOver({ result: 'defeat', winningTeam: 2 });
  assert.equal(root2.button('Play Again'), null, 'an online game has no Play Again');
  assert.ok(root2.button('Return to Menu'));
});

test('number columns draw each player against the leader, and the leader is marked', () => {
  const vs = view();
  const node = chronicleView(vs, 1, chronicleOf(vs));
  node.button('Economy').click();
  const best = node.findAll('is-best').map((td) => td.textContent);
  assert.ok(best.includes('3,000'), `the most gold is marked: ${best.join()}`);
  assert.ok(best.includes('300'), 'the most faith, the other player\'s, is marked');
  const bars = node.findAll('has-bar');
  assert.ok(bars.length > 0);
  assert.ok(bars.every((td) => { const v = Number(td.style.getPropertyValue('--share')); return v >= 0 && v <= 1; }));
  node.button('Military').click();
  const aiRow = node.findAll('is-defeated')[0];
  const lost = aiRow.children[5]; // Player, Kills, Losses, Razed, Destroyed, Lost
  assert.equal(lost.textContent, '2,500');
  assert.equal(lost.className, 'has-bar', 'the most lost is drawn but never marked as a lead');
});

test('a column where everyone ties marks no leader', () => {
  const vs = view();
  vs.players.forEach((p) => { p.up = ['a']; });
  const node = chronicleView(vs, 1, chronicleOf(vs));
  node.button('Economy').click();
  const rows = node.findAll('is-defeated');
  assert.equal(rows[0].children[6].className, 'has-bar', 'Research: both have one, so nobody leads');
});

test('timeline chart renders milestone event pins without altering player curve paths', () => {
  const vs = view();
  const ch = chronicleOf(vs);
  ch.viewState = { time: 180 };
  ch.noteEvent({ type: 'tierUp', player: 0, tier: 2 });
  ch.viewState = { time: 360 };
  ch.noteEvent({ type: 'spawn', o: 0, t: 'greek_zeus' });
  ch.viewState = { time: 480 };
  ch.noteEvent({ type: 'boonChosen', player: 0, boon: 'ob_thunder_steel' });
  assert.equal(ch.milestones.length, 3);
  const node = chronicleView(vs, 1, ch);
  node.button('Timeline').click();
  assert.equal(node.all('path').length, 2, 'still one curve path per player');
  assert.equal(node.all('circle').length, 3, 'three milestone pins rendered on the timeline');
  const chips = node.findAll('hud-ch-ms-chip');
  assert.equal(chips.length, 3, 'turning points strip shows each milestone');
  const legBtns = node.findAll('hud-ch-leg-btn');
  assert.equal(legBtns.length, 2, 'interactive legend button per player');
  legBtns[1].click();
  const pathsAfter = node.all('path');
  assert.ok(pathsAfter[1].getAttribute('class').includes('is-focus'), 'clicked player curve spotlighted');
  assert.ok(pathsAfter[0].getAttribute('class').includes('is-dim'), 'rival curve dimmed when pinned');
  assert.ok(legBtns[1].className.includes('is-pinned'), 'legend pill reflects pinned state');
  // switching metric preserves pinned spotlight
  node.button('Army').click();
  assert.ok(node.all('path')[1].getAttribute('class').includes('is-focus'), 'pinned spotlight persists across metric switch');
  legBtns[1].click();
  assert.ok(!node.all('path')[0].getAttribute('class').includes('is-dim'), 'clicking again clears pin');
});
