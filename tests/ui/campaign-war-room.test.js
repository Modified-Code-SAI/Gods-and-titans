// Wave 4 verification: Saga Lore speakers & 20-entry Mythic Codex, DialogueBanner,
// and Staged Post-Match Reward Ceremony.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, MISSION_BY_ID } from '../../src/data/campaign.js';
import { WAR_COUNCIL_UPGRADES, CHAPTER_RELICS } from '../../src/data/progression.js';
import { CHAPTER_SPEAKERS, CHAPTER_DISPATCHES, CODEX_ENTRIES, dialogueSpeaker, missionDispatch, isCodexUnlocked, codexStats } from '../../src/data/saga-lore.js';
import { claimMatchRewards, resetProgression } from '../../src/game/progression.js';
import { activeEmpireBonuses } from '../../src/ui/menu-war-council.js';

test('CHAPTER_SPEAKERS & CODEX_ENTRIES cover all 10 campaign chapters cleanly', () => {
  assert.equal(CHAPTERS.length, 10);
  for (const ch of CHAPTERS) {
    const sp = CHAPTER_SPEAKERS[ch.id];
    assert.ok(sp && sp.ally && sp.enemy, `missing speakers for ${ch.id}`);
    assert.ok(sp.ally.name && sp.ally.title && sp.ally.icon);
    assert.ok(sp.enemy.name && sp.enemy.title && sp.enemy.icon);
    const entries = CODEX_ENTRIES.filter((e) => e.chapter === ch.id);
    assert.equal(entries.length, 2, `${ch.id} should have Prologue + Secret Chronicle`);
    assert.ok(entries.some((e) => e.kind === 'prologue'));
    assert.ok(entries.some((e) => e.kind === 'chronicle'));
  }
  assert.equal(CODEX_ENTRIES.length, 20);

  const shore = MISSION_BY_ID.shore;
  const allySp = dialogueSpeaker(shore, shore.events[0]);
  assert.equal(allySp.host, 'ally');
  assert.equal(allySp.name, 'Pythia of Delphi');

  const enemySp = dialogueSpeaker(shore, shore.events[1]);
  assert.equal(enemySp.host, 'enemy');
  assert.equal(enemySp.name, 'Jarl Hrolf');
});

test('Codex opens all 10 Chapter Prologues and unseals Secret Chronicles on chapter completion', () => {
  const fresh = { won: {} };
  assert.equal(codexStats(fresh).unlocked, 10, 'all 10 chapter prologues open from the start');
  assert.equal(isCodexUnlocked(CODEX_ENTRIES[0], fresh), true);
  assert.equal(isCodexUnlocked(CODEX_ENTRIES[1], fresh), false);

  const ch1Done = { won: Object.fromEntries(CHAPTERS[0].missions.map((m) => [m.id, { best: 300 }])) };
  assert.equal(isCodexUnlocked(CODEX_ENTRIES[1], ch1Done), true, 'Chapter I Secret Chronicle unsealed');
  assert.equal(codexStats(ch1Done).unlocked, 11);
});

test('claimMatchRewards produces complete staged reward ceremony payload', () => {
  resetProgression();
  const rw = claimMatchRewards({
    result: 'victory',
    time: 400,
    kills: 28,
    buildingsLost: 0,
    pantheon: 'greek',
    campaign: true,
    mission: MISSION_BY_ID.shore,
    bonusDone: true,
    difficulty: 'hard',
  });

  assert.equal(rw.stars.stars, 3);
  assert.equal(rw.stars.criteria.length, 3);
  assert.ok(rw.xpGained > 300, `expected > 300 XP, got ${rw.xpGained}`);
  assert.ok(rw.favorGained > 200, `expected > 200 Favor, got ${rw.favorGained}`);
  assert.ok(rw.newlyUnlockedRelics.some((r) => r.id === 'crelic_aegis_thera'), 'first win unlocks Aegis of Thera');
  assert.ok(rw.unlockedMilestones.some((m) => m.id === 'stars_3'), '3-star win claims First Light milestone chest');
  assert.ok(rw.dispatch && rw.dispatch.tone === 'triumph' && rw.dispatch.name === 'Pythia of Delphi', '3-star win includes chapter triumph dispatch');
  for (const ch of CHAPTERS) {
    const d = CHAPTER_DISPATCHES[ch.id];
    assert.ok(d && d.triumph && d.victory && d.defeat, `complete post-battle dispatches for ${ch.id}`);
    const defD = missionDispatch(ch.missions[0], { won: false, stars: 0 });
    assert.equal(defD.tone, 'defeat');
  }
  resetProgression();
});

test('activeEmpireBonuses accurately represents every War Council upgrade and Chapter Relic', () => {
  const allStars = Object.fromEntries(CHAPTERS.flatMap((ch) => ch.missions.map((m) => [m.id, { stars: 3 }])));
  const base = { missionStars: allStars, pantheonXp: {}, upgrades: {}, equippedRelics: [] };
  for (const up of WAR_COUNCIL_UPGRADES) {
    const chips = activeEmpireBonuses({ ...base, upgrades: { [up.id]: true } });
    assert.ok(chips.length >= 1, `upgrade ${up.id} should produce at least one bonus chip`);
    for (const [, text] of chips) {
      assert.doesNotMatch(text, /NaN|undefined|\+\d{3,}%/, `invalid bonus chip for ${up.id}: ${text}`);
    }
  }
  for (const rel of CHAPTER_RELICS) {
    const chips = activeEmpireBonuses({ ...base, equippedRelics: [rel.id] });
    assert.ok(chips.length >= 1, `relic ${rel.id} should produce at least one bonus chip`);
    for (const [, text] of chips) {
      assert.doesNotMatch(text, /NaN|undefined|\+\d{3,}%/, `invalid bonus chip for ${rel.id}: ${text}`);
    }
  }
  const deep = activeEmpireBonuses({ ...base, upgrades: { wc_deep_carts: true, wc_devout_choir: true, wc_quarried_stone: true, wc_citadel_foundations: true } });
  const labels = deep.map(([, t]) => t);
  assert.ok(labels.includes('+2 Carry'), `expected +2 Carry in ${labels.join(', ')}`);
  assert.ok(labels.includes('+15% Faith Rate'), `expected +15% Faith Rate (not doubled) in ${labels.join(', ')}`);
  assert.ok(labels.includes('+1 Bldg Armor'), `expected +1 Bldg Armor in ${labels.join(', ')}`);
  assert.ok(labels.includes('+450 TC HP'), `expected +450 TC HP in ${labels.join(', ')}`);
});
