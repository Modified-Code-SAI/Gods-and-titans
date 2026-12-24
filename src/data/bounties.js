// Repeatable Mythic Bounties / Contracts catalog (pure data, zero DOM, zero Three.js):
// Gives players 3 active dopamine-loop goals across Combat, Divinity, Economy, and Mastery
// that progress in every match (Campaign, Skirmish, Daily, Trial) and pay out Divine Favor + XP.
// Every icon is registered in src/ui/icon-map.js.

export const ACTIVE_BOUNTY_COUNT = 3;

export const BOUNTY_CATEGORIES = Object.freeze({
  combat: { id: 'combat', name: 'Combat', icon: '⚔️' },
  divinity: { id: 'divinity', name: 'Divinity', icon: '⚡' },
  economy: { id: 'economy', name: 'Economy', icon: '💰' },
  mastery: { id: 'mastery', name: 'Mastery', icon: '👑' },
});

export const MYTHIC_BOUNTIES = Object.freeze([
  // Starter trio (indices 0, 1, 2 cover Combat + Divinity + Economy so a player progresses on match 1)
  {
    id: 'b_slayer_25', category: 'combat', icon: '⚔️', name: 'Blood of the Vanguard',
    desc: 'Slay 25 enemy units across battles.',
    metric: 'kills', target: 25, favor: 85, xp: 120,
  },
  {
    id: 'b_gods_3', category: 'divinity', icon: '⚡', name: 'Herald of the Immortals',
    desc: 'Summon 3 Gods onto the battlefield.',
    metric: 'godsSummoned', target: 3, favor: 105, xp: 145,
  },
  {
    id: 'b_build_15', category: 'economy', icon: '🔨', name: 'Master Architect',
    desc: 'Construct 15 buildings across battles.',
    metric: 'buildingsBuilt', target: 15, favor: 90, xp: 125,
  },
  {
    id: 'b_victories_2', category: 'mastery', icon: '🏆', name: 'Conqueror\'s Laurel',
    desc: 'Claim 2 victories in any game mode.',
    metric: 'wins', target: 2, favor: 130, xp: 185,
  },
  {
    id: 'b_boons_3', category: 'divinity', icon: '🔮', name: 'Oracle\'s Chosen',
    desc: 'Claim 3 Oracle Blessings in battle.',
    metric: 'boonsChosen', target: 3, favor: 100, xp: 140,
  },
  {
    id: 'b_gold_3000', category: 'economy', icon: '💰', name: 'Treasury of Croesus',
    desc: 'Gather 3,000 total Gold across battles.',
    metric: 'goldGathered', target: 3000, favor: 100, xp: 140,
  },
  {
    id: 'b_siege_8', category: 'combat', icon: '🎯', name: 'Wallbreaker\'s Oath',
    desc: 'Raze 8 enemy buildings.',
    metric: 'razed', target: 8, favor: 110, xp: 150,
  },
  {
    id: 'b_city_1', category: 'economy', icon: '🏛️', name: 'Ascendant Metropolis',
    desc: 'Grow a settlement to a City (Tier 3).',
    metric: 'citiesReached', target: 1, favor: 95, xp: 135,
  },
  {
    id: 'b_relics_2', category: 'divinity', icon: '✨', name: 'Keeper of Relics',
    desc: 'House 2 Relics inside your Temples.',
    metric: 'relicsHoused', target: 2, favor: 115, xp: 160,
  },
  {
    id: 'b_slayer_60', category: 'combat', icon: '🔥', name: 'Scourge of Pantheons',
    desc: 'Slay 60 enemy units across battles.',
    metric: 'kills', target: 60, favor: 155, xp: 210,
  },
  {
    id: 'b_unbroken_1', category: 'mastery', icon: '🛡️', name: 'Aegis Unbroken',
    desc: 'Win a match without losing any non-wall building.',
    metric: 'unbrokenWins', target: 1, favor: 150, xp: 200,
  },
  {
    id: 'b_heroic_1', category: 'mastery', icon: '👑', name: 'Trial by Fire',
    desc: 'Win a Campaign mission on Heroic or Mythic difficulty.',
    metric: 'heroicWins', target: 1, favor: 180, xp: 240,
  },
]);

export const MYTHIC_BOUNTY_BY_ID = Object.freeze(Object.fromEntries(MYTHIC_BOUNTIES.map((b) => [b.id, b])));

/** Compute how much progress one finished match adds to a given bounty contract. */
export function bountyDelta(def, t) {
  if (!def || !t || typeof t !== 'object') return 0;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const won = t.result === 'victory';
  switch (def.metric) {
    case 'kills': return n(t.kills);
    case 'razed': return n(t.razed);
    case 'godsSummoned': return n(t.godsSummoned);
    case 'boonsChosen': return n(t.boonsChosen);
    case 'relicsHoused': return n(t.relicsHoused);
    case 'buildingsBuilt': return n(t.buildingsBuilt);
    case 'goldGathered': return n(t.goldGathered);
    case 'citiesReached': return n(t.peakTier) >= 3 ? 1 : 0;
    case 'wins': return won ? 1 : 0;
    case 'unbrokenWins': return won && n(t.buildingsLost) === 0 ? 1 : 0;
    case 'heroicWins': return won && t.campaign && (t.difficulty === 'hard' || t.difficulty === 'mythic') ? 1 : 0;
    default: return 0;
  }
}
