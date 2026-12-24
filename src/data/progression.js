// Persistent RPG-RTS progression data & math (pure data, zero DOM, zero Three.js):
// - Commander Leveling (Levels 1..50) with polynomial XP curve and titles
// - Pantheon Mastery (Levels 1..10 per each of the 10 pantheons)
// - Campaign Difficulty Tiers (Story / Standard / Heroic / Mythic) with reward multipliers
// - 3-Star Campaign Mastery (150 stars across 50 missions) + Star Milestone chests
// - The War Council / Divine Forge: 24 persistent campaign upgrades across 4 pillars
// - 10 Legendary Chapter Relics (up to 3 equipped in active campaign slots)
// - Reward payout calculator for missions, skirmishes, daily challenges, and Trial of the Titans
//
// All icons use mapped Emoji from src/ui/icon-map.js. All effects use the upgrade vocabulary of
// src/data/upgrades.js so the deterministic sim and UI read identical numbers.
import { PANTHEON_LIST } from './pantheon-list.js';

export const COMMANDER_MAX_LEVEL = 50;
export const PANTHEON_MAX_LEVEL = 10;
export const MAX_EQUIPPED_RELICS = 3;
export const LEVEL_UP_FAVOR = 50;
export const MASTERY_UP_FAVOR = 35;
export const CHAPTER_CLEAR_FAVOR = 250;

/** Commander titles unlocked across levels 1..50 (lowest level first). */
export const COMMANDER_TITLES = Object.freeze([
  [1, 'Initiate'],
  [3, 'Acolyte'],
  [6, 'Hoplite'],
  [10, 'Centurion'],
  [14, 'Warlord'],
  [19, 'Archon'],
  [24, 'Strategos'],
  [30, 'Mythbreaker'],
  [36, 'Demigod'],
  [42, 'Titanbane'],
  [46, 'Sovereign of Heavens'],
  [50, 'Eternal Immortal'],
]);

/** Pantheon-specific mastery titles earned at Mastery Level 5 & Level 10. */
export const PANTHEON_MASTERY_TITLES = Object.freeze({
  greek: ['Hellenic Champion', 'Voice of Olympus'],
  norse: ['Skald of Asgard', 'Valkyrie Sovereign'],
  egyptian: ['Keeper of the Nile', 'Living Pharaoh'],
  hindu: ['Dharma Guardian', 'Avatar of the Wheel'],
  japanese: ['Blade of Izumo', 'Kami Shogun'],
  chinese: ['Jade Marshal', 'Son of Heaven'],
  aztec: ['Jaguar Warlord', 'Sun Emperor'],
  celtic: ['Tuatha Bard', 'High King of Tara'],
  mesopotamian: ['Scribe of Ur', 'Lord of Four Quarters'],
  west_african: ['Oyo Captain', 'Crown of the Griot'],
});

/**
 * Tangible Pantheon Mastery Perks unlocked at Mastery Levels 2, 4, 6, 8, and 10.
 * Automatically applied in solo Campaign missions whenever commanding that Pantheon!
 */
export const PANTHEON_MASTERY_PERKS = Object.freeze([
  { id: 'pm_lv2', level: 2, icon: '🙏', name: 'Devout Chorus', short: '+5% Prayer Faith',
    effects: [{ type: 'building', building: 'shrine', stat: 'faith', amount: 0.05 }, { type: 'building', building: 'temple', stat: 'faith', amount: 0.05 }],
    description: 'Shrines and Temples generate +5% more Faith.' },
  { id: 'pm_lv4', level: 4, icon: '🐉', name: 'Mythic Bloodline', short: '+6% Creature HP & Relic',
    effects: [{ type: 'unit', classes: ['creature'], stat: 'hp', amount: 0.06 }],
    description: 'Mythical creatures gain +6% health (and unlocks this Pantheon\'s Chapter Relic).' },
  { id: 'pm_lv6', level: 6, icon: '⚡', name: 'Divine Conduit', short: '-8% Ability Cooldown',
    effects: [{ type: 'perk', stat: 'cooldown', amount: 0.08 }],
    description: 'God and Titan abilities recharge 8% faster.' },
  { id: 'pm_lv8', level: 8, icon: '⚔️', name: 'Sacred Steel', short: '+8% Soldier Damage',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged'], stat: 'damage', amount: 0.08 }],
    description: 'Warriors, Archers, and Elites deal +8% damage.' },
  { id: 'pm_lv10', level: 10, icon: '👑', name: 'Sovereign Avatar', short: '+1 God Lv & +5% Speed',
    effects: [{ type: 'godLevel', amount: 1 }, { type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god'], stat: 'speed', amount: 0.05 }],
    description: 'Gods arrive +1 Level higher and your army marches 5% faster.' },
]);

export const PANTHEON_MASTERY_PERK_BY_ID = Object.freeze(Object.fromEntries(PANTHEON_MASTERY_PERKS.map((p) => [p.id, p])));

/** Campaign difficulty tiers with AI scaling and XP/Favor multipliers. */
export const CAMPAIGN_DIFFICULTIES = Object.freeze([
  { id: 'story', name: 'Story', mult: 0.8, icon: '📜', desc: 'A gentler pace to experience the mythic saga (0.8× Favor & XP).' },
  { id: 'normal', name: 'Standard', mult: 1.0, icon: '⚔️', desc: 'Balanced tactical challenge as designed (1.0× Favor & XP).' },
  { id: 'hard', name: 'Heroic', mult: 1.5, icon: '🔥', desc: 'Fiercer foes and sharper sieges — grants +50% Favor & XP and automatic Mastery Star.' },
  { id: 'mythic', name: 'Mythic', mult: 2.0, icon: '👑', desc: 'Brutal, relentless armies — grants double Favor & XP and automatic Mastery Star.' },
]);

export const DIFFICULTY_BY_ID = Object.freeze(Object.fromEntries(CAMPAIGN_DIFFICULTIES.map((d) => [d.id, d])));

/** Polynomial cumulative XP needed to reach Commander level L (1..50). */
export function commanderXpForLevel(level) {
  const lv = Math.max(1, Math.min(COMMANDER_MAX_LEVEL, Math.floor(level || 1)));
  if (lv <= 1) return 0;
  return Math.round(120 * ((lv - 1) ** 1.65));
}

/** Resolve total Commander XP -> { level, title, xp, floor, next, into, need, progress, max }. */
export function commanderRank(totalXp) {
  const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 1;
  while (level < COMMANDER_MAX_LEVEL && xp >= commanderXpForLevel(level + 1)) level++;
  let title = COMMANDER_TITLES[0][1];
  for (const [req, name] of COMMANDER_TITLES) if (level >= req) title = name;
  const floor = commanderXpForLevel(level);
  const max = level >= COMMANDER_MAX_LEVEL;
  const next = max ? floor : commanderXpForLevel(level + 1);
  const into = xp - floor;
  const need = max ? 0 : next - floor;
  return {
    level,
    title,
    xp,
    floor,
    next,
    into,
    need,
    progress: max ? 1 : need > 0 ? Math.min(1, into / need) : 1,
    max,
  };
}

/** Polynomial cumulative XP needed to reach Pantheon Mastery level L (1..10). */
export function pantheonXpForLevel(level) {
  const lv = Math.max(1, Math.min(PANTHEON_MAX_LEVEL, Math.floor(level || 1)));
  if (lv <= 1) return 0;
  return Math.round(110 * ((lv - 1) ** 1.58));
}

/** Resolve total Pantheon Mastery XP -> { level, title, xp, floor, next, into, need, progress, max }. */
export function pantheonMastery(pantheonId, totalXp) {
  const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 1;
  while (level < PANTHEON_MAX_LEVEL && xp >= pantheonXpForLevel(level + 1)) level++;
  const titles = PANTHEON_MASTERY_TITLES[pantheonId] || ['Devoted', 'Ascended'];
  const title = level >= 10 ? titles[1] : level >= 5 ? titles[0] : level >= 3 ? 'Sworn' : 'Initiate';
  const floor = pantheonXpForLevel(level);
  const max = level >= PANTHEON_MAX_LEVEL;
  const next = max ? floor : pantheonXpForLevel(level + 1);
  const into = xp - floor;
  const need = max ? 0 : next - floor;
  return {
    level,
    title,
    xp,
    floor,
    next,
    into,
    need,
    progress: max ? 1 : need > 0 ? Math.min(1, into / need) : 1,
    max,
  };
}

/** Par time (seconds) for a campaign mission's Mastery Star (Star 3). */
export function missionParSeconds(mission) {
  if (!mission) return 900;
  const surv = (mission.objectives || []).find((o) => o.kind === 'survive');
  if (surv && surv.seconds > 0) return surv.seconds + 60;
  const hasLateEvent = (mission.events || []).some((e) => Number.isFinite(e.at) && e.at >= 600);
  if (hasLateEvent) return 1200; // 20:00 for epic titan finales
  return mission.mapSize === 'medium' ? 1020 : 780; // 17:00 medium, 13:00 small
}

/**
 * Evaluate 1..3 stars earned on a won campaign mission.
 * - Star 1: Victory
 * - Star 2: Bonus objective completed (if the mission has one) OR <= 1 non-wall building lost
 * - Star 3: Victory within Par Time OR won on Heroic/Mythic difficulty
 */
export function evaluateMissionStars(mission, { time = 0, buildingsLost = 0, bonusDone = false, difficulty = 'normal' } = {}) {
  const hasBonus = !!(mission && Array.isArray(mission.objectives) && mission.objectives.some((o) => o.optional));
  const star1 = true;
  const star2 = hasBonus ? (!!bonusDone || buildingsLost === 0) : buildingsLost <= 1;
  const par = missionParSeconds(mission);
  const star3 = (Number(time) > 0 && Number(time) <= par) || difficulty === 'hard' || difficulty === 'mythic';
  const stars = (star1 ? 1 : 0) + (star2 ? 1 : 0) + (star3 ? 1 : 0);
  return {
    stars,
    par,
    criteria: [
      { n: 1, earned: star1, label: 'Victory', detail: 'Complete all primary mission objectives.' },
      { n: 2, earned: star2, label: hasBonus ? 'Heroic Deed' : 'Unbroken', detail: hasBonus ? 'Complete the bonus objective or lose no buildings.' : 'Win losing at most 1 building.' },
      { n: 3, earned: star3, label: 'Mastery', detail: `Win within ${Math.floor(par / 60)}:00 or on Heroic / Mythic difficulty.` },
    ],
  };
}

/** Star Milestone reward chests across the 150-star campaign. */
export const STAR_MILESTONES = Object.freeze([
  { id: 'stars_3', stars: 3, favor: 100, icon: '⭐', name: 'First Light', reward: '+100 Divine Favor' },
  { id: 'stars_10', stars: 10, favor: 160, icon: '🌟', name: 'Rising Archon', reward: '+160 Divine Favor' },
  { id: 'stars_25', stars: 25, favor: 240, icon: '🏆', name: 'Conqueror of Realms', reward: '+240 Divine Favor' },
  { id: 'stars_50', stars: 50, favor: 350, icon: '👑', name: 'Bane of Titans', reward: '+350 Divine Favor' },
  { id: 'stars_80', stars: 80, favor: 450, icon: '🌠', name: 'Mythic Legend', reward: '+450 Divine Favor' },
  { id: 'stars_120', stars: 120, favor: 600, icon: '✨', name: 'Master of Ten Heavens', reward: '+600 Divine Favor' },
  { id: 'stars_150', stars: 150, favor: 1000, icon: '💎', name: 'Eternal Pantheon', reward: '+1,000 Divine Favor' },
]);

/** One-time Trial of the Titans endless wave milestone chests. */
export const TRIAL_MILESTONES = Object.freeze([
  { id: 'trial_w3', wave: 3, favor: 120, icon: '🛡️', name: 'First Stand', reward: '+120 Divine Favor' },
  { id: 'trial_w5', wave: 5, favor: 220, icon: '🐉', name: 'Titan Slayer', reward: '+220 Divine Favor' },
  { id: 'trial_w10', wave: 10, favor: 380, icon: '🔥', name: 'Twin Calamity', reward: '+380 Divine Favor' },
  { id: 'trial_w15', wave: 15, favor: 550, icon: '⚡', name: 'Unbroken Bastion', reward: '+550 Divine Favor' },
  { id: 'trial_w20', wave: 20, favor: 900, icon: '👑', name: 'Eternal Sentinel', reward: '+900 Divine Favor' },
]);

/** The four War Council / Divine Forge persistent upgrade branches. */
export const WAR_COUNCIL_BRANCHES = Object.freeze([
  { id: 'warfare', name: 'Warfare', icon: '⚔️', desc: 'Sharpen mortal steel, swift formations, and siege might.' },
  { id: 'economy', name: 'Economy', icon: '💰', desc: 'Richer treasuries, swifter workers, and booming cities.' },
  { id: 'divinity', name: 'Divinity', icon: '⚡', desc: 'Deeper faith wells, immortal gods, and swifter miracles.' },
  { id: 'fortification', name: 'Fortification', icon: '🛡️', desc: 'Unbreakable walls, deadly towers, and rapid mustering.' },
]);

/**
 * 24 persistent campaign upgrades purchased with Divine Favor in the War Council.
 * Each upgrade may optionally name `requires` (another upgrade id in the same branch),
 * `effects` (standard upgrades.js effect array), and/or `startBonus` ({ gold, wood, faith }).
 */
export const WAR_COUNCIL_UPGRADES = Object.freeze([
  // ---- Warfare
  { id: 'wc_forged_bronze', branch: 'warfare', tier: 1, cost: 80, icon: '🗡️', name: 'Forged Bronze',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged'], stat: 'damage', amount: 0.06 }],
    description: 'Warriors, Archers, and Elites deal +6% damage in Campaign & Trial.' },
  { id: 'wc_phalanx_vigor', branch: 'warfare', tier: 1, cost: 110, icon: '🛡️', name: 'Phalanx Vigor',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'support'], stat: 'hp', amount: 0.08 }],
    description: 'Mortal soldiers gain +8% maximum health.' },
  { id: 'wc_quiver_of_dawn', branch: 'warfare', tier: 2, requires: 'wc_forged_bronze', cost: 150, icon: '🏹', name: 'Quiver of Dawn',
    effects: [{ type: 'unit', classes: ['ranged'], stat: 'damage', amount: 0.08 }, { type: 'unit', classes: ['ranged'], stat: 'speed', amount: 0.05 }],
    description: 'Archers deal +8% more damage and move 5% faster.' },
  { id: 'wc_vanguard_stride', branch: 'warfare', tier: 2, requires: 'wc_phalanx_vigor', cost: 165, icon: '👣', name: 'Vanguard Stride',
    effects: [{ type: 'unit', classes: ['infantry', 'creature'], stat: 'speed', amount: 0.06 }],
    description: 'Infantry and mythical creatures march 6% faster.' },
  { id: 'wc_siege_wrights', branch: 'warfare', tier: 3, requires: 'wc_quiver_of_dawn', cost: 210, icon: '💥', name: 'Siege Wrights',
    effects: [{ type: 'unit', classes: ['siege'], stat: 'damage', amount: 0.2 }, { type: 'unit', classes: ['siege'], stat: 'hp', amount: 0.15 }],
    description: 'Battering Rams deal +20% damage and have +15% health.' },
  { id: 'wc_warlord_temper', branch: 'warfare', tier: 3, requires: 'wc_vanguard_stride', cost: 280, icon: '⚔️', name: 'Warlord\'s Temper',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature'], stat: 'armor', amount: 1 }, { type: 'unit', classes: ['infantry', 'ranged', 'creature'], stat: 'damage', amount: 0.08 }],
    description: 'Soldiers and creatures gain +1 armor and +8% damage.' },

  // ---- Economy
  { id: 'wc_royal_treasury', branch: 'economy', tier: 1, cost: 75, icon: '💰', name: 'Royal Treasury',
    startBonus: { gold: 150, wood: 100 }, effects: [],
    description: 'Begin every campaign mission with +150 Gold and +100 Wood.' },
  { id: 'wc_deep_carts', branch: 'economy', tier: 1, cost: 105, icon: '🛒', name: 'Deep Carts',
    effects: [{ type: 'carry', resource: 'g', amount: 2 }, { type: 'carry', resource: 'w', amount: 2 }],
    description: 'Worshippers carry +2 extra Gold and +2 extra Wood per trip.' },
  { id: 'wc_harvest_hymn', branch: 'economy', tier: 2, requires: 'wc_royal_treasury', cost: 145, icon: '🎶', name: 'Hymn of Harvest',
    effects: [{ type: 'work', amount: 0.1 }],
    description: 'Worshippers mine, chop, build, and repair 10% faster.' },
  { id: 'wc_gilded_axes', branch: 'economy', tier: 2, requires: 'wc_deep_carts', cost: 160, icon: '🌲', name: 'Gilded Axes',
    effects: [{ type: 'chop', amount: 0.18 }],
    description: 'Worshippers chop timber 18% faster.' },
  { id: 'wc_grand_hearths', branch: 'economy', tier: 3, requires: 'wc_harvest_hymn', cost: 195, icon: '🏠', name: 'Grand Hearths',
    effects: [{ type: 'building', building: 'house', stat: 'pop', amount: 2 }, { type: 'building', building: 'town_center', stat: 'pop', amount: 4 }],
    description: 'Houses shelter +2 more population and Town Centers +4.' },
  { id: 'wc_imperial_coffers', branch: 'economy', tier: 3, requires: 'wc_gilded_axes', cost: 270, icon: '👑', name: 'Imperial Coffers',
    startBonus: { gold: 250, wood: 150 }, effects: [{ type: 'perk', stat: 'techSpeed', amount: 0.12 }],
    description: 'Start with +250 more Gold, +150 Wood, and +12% faster research & age-ups.' },

  // ---- Divinity
  { id: 'wc_sacred_incense', branch: 'divinity', tier: 1, cost: 80, icon: '🕯️', name: 'Sacred Incense',
    startBonus: { faith: 50 }, effects: [],
    description: 'Begin every campaign mission with +50 Faith.' },
  { id: 'wc_devout_choir', branch: 'divinity', tier: 1, cost: 115, icon: '🙏', name: 'Devout Choir',
    effects: [{ type: 'building', building: 'shrine', stat: 'faith', amount: 0.15 }, { type: 'building', building: 'temple', stat: 'faith', amount: 0.15 }],
    description: 'Shrines and Temples earn +15% more Faith from praying Worshippers.' },
  { id: 'wc_immortal_vigor', branch: 'divinity', tier: 2, requires: 'wc_sacred_incense', cost: 155, icon: '💖', name: 'Immortal Vigor',
    effects: [{ type: 'unit', classes: ['god'], stat: 'regen', amount: 1.5 }, { type: 'unit', classes: ['god'], stat: 'hp', amount: 0.1 }],
    description: 'Your gods gain +10% health and regenerate +1.5 HP/s.' },
  { id: 'wc_quickened_rites', branch: 'divinity', tier: 2, requires: 'wc_devout_choir', cost: 185, icon: '⚡', name: 'Quickened Rites',
    effects: [{ type: 'perk', stat: 'cooldown', amount: 0.1 }],
    description: 'God and Titan abilities recharge 10% faster.' },
  { id: 'wc_covenant_rebirth', branch: 'divinity', tier: 3, requires: 'wc_immortal_vigor', cost: 215, icon: '🌠', name: 'Covenant of Rebirth',
    effects: [{ type: 'perk', stat: 'revive', amount: 0.25 }, { type: 'unit', classes: ['titan'], stat: 'hp', amount: 0.12 }],
    description: 'Fallen gods revive 25% cheaper & faster, and Titans have +12% health.' },
  { id: 'wc_crown_ascension', branch: 'divinity', tier: 3, requires: 'wc_quickened_rites', cost: 320, icon: '🌟', name: 'Crown of Ascension',
    effects: [{ type: 'godLevel', amount: 1 }],
    description: 'Your gods arrive +1 Level higher when summoned or revived.' },

  // ---- Fortification
  { id: 'wc_quarried_stone', branch: 'fortification', tier: 1, cost: 80, icon: '🧱', name: 'Quarried Stone',
    effects: [{ type: 'building', building: '*', stat: 'armor', amount: 1 }],
    description: 'Every building and wall gains +1 armor.' },
  { id: 'wc_watchful_ramparts', branch: 'fortification', tier: 1, cost: 115, icon: '🗼', name: 'Watchful Ramparts',
    effects: [{ type: 'building', building: 'tower', stat: 'damage', amount: 0.15 }, { type: 'building', building: 'tower', stat: 'range', amount: 1 }],
    description: 'Watch Towers deal +15% damage and reach +1 tile farther.' },
  { id: 'wc_master_masons', branch: 'fortification', tier: 2, requires: 'wc_quarried_stone', cost: 150, icon: '⚒️', name: 'Master Masons',
    effects: [{ type: 'perk', stat: 'buildSpeed', amount: 0.18 }],
    description: 'Buildings construct and repair 18% faster.' },
  { id: 'wc_citadel_foundations', branch: 'fortification', tier: 2, requires: 'wc_watchful_ramparts', cost: 180, icon: '🏛️', name: 'Citadel Foundations',
    effects: [{ type: 'building', building: 'town_center', stat: 'hp', amount: 450 }, { type: 'building', building: 'temple', stat: 'hp', amount: 350 }],
    description: 'Town Centers gain +450 health and Temples gain +350 health.' },
  { id: 'wc_mustering_drums', branch: 'fortification', tier: 3, requires: 'wc_master_masons', cost: 205, icon: '🥁', name: 'Mustering Drums',
    effects: [{ type: 'building', building: 'barracks', stat: 'train', amount: 0.18 }],
    description: 'Barracks train soldiers 18% faster.' },
  { id: 'wc_bastion_of_gods', branch: 'fortification', tier: 3, requires: 'wc_citadel_foundations', cost: 275, icon: '🏰', name: 'Bastion of the Gods',
    effects: [{ type: 'building', building: '*', stat: 'armor', amount: 2 }, { type: 'building', building: 'tower', stat: 'damage', amount: 0.2 }],
    description: 'All buildings gain +2 more armor and Watch Towers deal +20% more damage.' },
]);

export const WAR_COUNCIL_BY_ID = Object.freeze(Object.fromEntries(WAR_COUNCIL_UPGRADES.map((u) => [u.id, u])));

/**
 * 10 Legendary Chapter Relics: equip up to 3 in the War Council before launching any Campaign mission.
 * The first relic unlocks after winning your very first campaign mission (immediate dopamine hook!),
 * and the rest unlock by progressing through Chapters I–IX or mastering Pantheons!
 */
export const CHAPTER_RELICS = Object.freeze([
  { id: 'crelic_aegis_thera', chapter: 'long_winter', unlockMissions: 1, pantheon: 'greek', icon: '🛡️', name: 'Aegis of Thera',
    effects: [{ type: 'unit', classes: ['infantry'], stat: 'hp', amount: 0.12 }, { type: 'unit', classes: ['infantry'], stat: 'armor', amount: 1 }],
    description: 'Forged on the shores of Thera: infantry gain +12% HP and +1 armor.' },
  { id: 'crelic_gjallarhorn', chapter: 'wolf_age', unlockChapter: 'long_winter', pantheon: 'norse', icon: '📯', name: 'Echo of Gjallarhorn',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god'], stat: 'speed', amount: 0.08 }, { type: 'perk', stat: 'plunder', amount: 0.12 }],
    description: 'The horn of Asgard: armies move +8% faster and plunder 12% of slain foes\' cost in Gold.' },
  { id: 'crelic_ankh_ra', chapter: 'chaos_sea', unlockChapter: 'wolf_age', pantheon: 'egyptian', icon: '☥', name: 'Sun-Ankh of Ra',
    startBonus: { faith: 60 }, effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature'], stat: 'regen', amount: 0.6 }],
    description: 'Begin with +60 Faith; soldiers and creatures regenerate 0.6 HP/s.' },
  { id: 'crelic_lugh_spear', chapter: 'balor_eye', unlockChapter: 'chaos_sea', pantheon: 'celtic', icon: '✨', name: 'Spear of Lugh',
    effects: [{ type: 'unit', classes: ['god', 'creature'], stat: 'damage', amount: 0.12 }, { type: 'perk', stat: 'cooldown', amount: 0.08 }],
    description: 'Gods and mythical creatures deal +12% damage and recharge abilities 8% faster.' },
  { id: 'crelic_izumo_blade', chapter: 'serpent', unlockChapter: 'balor_eye', pantheon: 'japanese', icon: '🗡️', name: 'Blade of Izumo',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged'], stat: 'damage', amount: 0.12 }],
    description: 'Tempered against Orochi: warriors, archers, and elites deal +12% damage.' },
  { id: 'crelic_fifth_sun', chapter: 'new_fire', unlockChapter: 'serpent', pantheon: 'aztec', icon: '🌞', name: 'Heart of the Fifth Sun',
    effects: [{ type: 'perk', stat: 'sacrifice', amount: 1.5 }, { type: 'unit', classes: ['god'], stat: 'damage', amount: 0.08 }],
    description: 'Slaying enemies grants +1.5 bonus Faith per population, and gods deal +8% damage.' },
  { id: 'crelic_oyo_drums', chapter: 'dragon_swamp', unlockChapter: 'new_fire', pantheon: 'west_african', icon: '🥁', name: 'War Drums of Oyo',
    effects: [{ type: 'building', building: 'barracks', stat: 'train', amount: 0.2 }, { type: 'perk', stat: 'buildSpeed', amount: 0.15 }],
    description: 'Barracks train 20% faster and Worshippers construct buildings 15% faster.' },
  { id: 'crelic_enlil_tablet', chapter: 'tablet', unlockChapter: 'dragon_swamp', pantheon: 'mesopotamian', icon: '📜', name: 'Seal of Enlil',
    startBonus: { gold: 200 }, effects: [{ type: 'perk', stat: 'techSpeed', amount: 0.22 }],
    description: 'Begin with +200 Gold; research and Town Center age-ups finish 22% faster.' },
  { id: 'crelic_jade_dragon', chapter: 'dragon_king', unlockChapter: 'tablet', pantheon: 'chinese', icon: '🐉', name: 'Jade Dragon Seal',
    effects: [{ type: 'unit', classes: ['creature'], stat: 'hp', amount: 0.16 }, { type: 'unit', classes: ['creature'], stat: 'damage', amount: 0.1 }],
    description: 'Mythical creatures gain +16% health and +10% damage.' },
  { id: 'crelic_lotus_amrita', chapter: 'poisoned_river', unlockChapter: 'dragon_king', pantheon: 'hindu', icon: '🕉️', name: 'Lotus of Amrita',
    effects: [{ type: 'unit', classes: ['god'], stat: 'regen', amount: 2.2 }, { type: 'building', building: 'shrine', stat: 'faith', amount: 0.2 }, { type: 'building', building: 'temple', stat: 'faith', amount: 0.2 }],
    description: 'Gods regenerate +2.2 HP/s and prayer earns +20% more Faith.' },
]);

export const CHAPTER_RELIC_BY_ID = Object.freeze(Object.fromEntries(CHAPTER_RELICS.map((r) => [r.id, r])));

/**
 * In-match Oracle Boon Draft catalog (Wave 3 uses the exact same deterministic boon vocabulary!).
 * Kept here so upgrades.js + world.js resolve War Council upgrades, Chapter Relics, and Oracle Boons uniformly.
 */
export const ORACLE_BOONS = Object.freeze([
  { id: 'ob_thunder_steel', tier: 1, icon: '⚡', name: 'Thunderforged Steel', tag: 'Offense',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged'], stat: 'damage', amount: 0.14 }],
    description: 'Warriors, Archers & Elites deal +14% damage for the rest of this battle.' },
  { id: 'ob_aegis_blessing', tier: 1, icon: '🛡️', name: 'Aegis of the Faithful', tag: 'Defense',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'support'], stat: 'armor', amount: 2 }, { type: 'unit', classes: ['infantry', 'ranged'], stat: 'hp', amount: 0.1 }],
    description: 'Soldiers gain +2 armor and +10% health for this battle.' },
  { id: 'ob_golden_harvest', tier: 1, icon: '💰', name: 'Golden Harvest', tag: 'Economy',
    instant: { gold: 250, wood: 150 }, effects: [{ type: 'work', amount: 0.15 }],
    description: 'Immediately receive +250 Gold & +150 Wood, and Worshippers work 15% faster.' },
  { id: 'ob_divine_tide', tier: 1, icon: '✨', name: 'Tide of Devotion', tag: 'Faith',
    instant: { faith: 140 }, effects: [{ type: 'building', building: 'shrine', stat: 'faith', amount: 0.25 }, { type: 'building', building: 'temple', stat: 'faith', amount: 0.25 }],
    description: 'Immediately receive +140 Faith, and Shrines & Temples earn +25% Faith.' },
  { id: 'ob_swift_wings', tier: 1, icon: '🦅', name: 'Wings of Hermes', tag: 'Tempo',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god'], stat: 'speed', amount: 0.12 }],
    description: 'Your entire army marches +12% faster.' },
  { id: 'ob_primal_beasts', tier: 1, icon: '🦁', name: 'Primal Awakening', tag: 'Creatures',
    effects: [{ type: 'unit', classes: ['creature'], stat: 'hp', amount: 0.2 }, { type: 'unit', classes: ['creature'], stat: 'damage', amount: 0.15 }],
    description: 'Mythical creatures gain +20% health and +15% damage.' },
  { id: 'ob_iron_bulwark', tier: 1, icon: '🗼', name: 'Iron Bulwark', tag: 'Defense',
    effects: [{ type: 'building', building: '*', stat: 'armor', amount: 3 }, { type: 'building', building: 'tower', stat: 'damage', amount: 0.3 }],
    description: 'All buildings gain +3 armor and Watch Towers deal +30% damage.' },
  { id: 'ob_sacred_fury', tier: 2, icon: '🔥', name: 'Wrath of the Pantheon', tag: 'Divinity',
    effects: [{ type: 'unit', classes: ['god', 'titan'], stat: 'damage', amount: 0.16 }, { type: 'perk', stat: 'cooldown', amount: 0.15 }],
    description: 'Gods & Titans deal +16% damage and abilities recharge 15% faster.' },
  { id: 'ob_immortal_blood', tier: 2, icon: '💖', name: 'Ichor of Immortals', tag: 'Sustain',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god'], stat: 'regen', amount: 1.2 }],
    description: 'Every soldier, creature, and god regenerates +1.2 health per second.' },
  { id: 'ob_titan_vault', tier: 2, icon: '💎', name: 'Spoils of Olympus', tag: 'Economy',
    instant: { gold: 450, wood: 300, faith: 180 }, effects: [{ type: 'building', building: 'barracks', stat: 'train', amount: 0.25 }],
    description: 'Gain +450 Gold, +300 Wood, +180 Faith, and Barracks train 25% faster.' },
  { id: 'ob_war_spoils', tier: 2, icon: '👑', name: 'Crown of Plunder', tag: 'Offense',
    effects: [{ type: 'perk', stat: 'plunder', amount: 0.25 }, { type: 'perk', stat: 'sacrifice', amount: 2 }],
    description: 'Slaying foes yields 25% Gold plunder and +2 Faith per population.' },
  { id: 'ob_siege_storm', tier: 2, icon: '🌋', name: 'Earthshaker Siege', tag: 'Siege',
    effects: [{ type: 'unit', classes: ['siege', 'titan'], stat: 'damage', amount: 0.25 }, { type: 'unit', classes: ['infantry', 'ranged'], stat: 'damage', amount: 0.1 }],
    description: 'Titans & Siege deal +25% damage and mortal soldiers deal +10% damage.' },
]);

export const ORACLE_BOON_BY_ID = Object.freeze(Object.fromEntries(ORACLE_BOONS.map((b) => [b.id, b])));

/**
 * Optional Solo Skirmish & Trial of the Titans Ascension Mutators:
 * Let players bring their War Council / Relics / Mastery Perks into solo matches
 * and dial up challenge for multiplied post-match Divine Favor & Commander XP.
 */
export const ASCENSION_MUTATORS = Object.freeze([
  {
    id: 'none', icon: '⚔️', name: 'Classic', mult: 1.0, useBoons: false,
    desc: 'Standard balanced rules (1.0× Favor & XP; War Council upgrades stay in Campaign).',
  },
  {
    id: 'war_council', icon: '⚒️', name: 'War Council', mult: 1.0, useBoons: true,
    desc: 'Bring your forged War Council upgrades, equipped Relics & Pantheon Mastery Perks into battle.',
  },
  {
    id: 'oracle_storm', icon: '🔮', name: 'Oracle\'s Crucible', mult: 1.25, useBoons: true, openingBoon: true, enemyBoon: 'mut_iron_foes',
    desc: 'Draft an opening Oracle Blessing at match start while foes gain +15% HP (+25% Favor & XP).',
  },
  {
    id: 'blood_moon', icon: '🌙', name: 'Blood Moon', mult: 1.35, useBoons: true, forceTod: 'night', enemyBoon: 'mut_blood_moon',
    desc: 'Eternal moonlit night! Enemies deal +15% damage while your War Council earns +35% Favor & XP.',
  },
  {
    id: 'wrath_titans', icon: '🔥', name: 'Wrath of Titans', mult: 1.45, useBoons: true, playerBonus: { faith: 100 }, enemyBoon: 'mut_wrath_foes',
    desc: 'Enemies work 25% faster & deal +18% damage; start with +100 Faith and earn +45% Favor & XP!',
  },
]);

export const ASCENSION_MUTATOR_BY_ID = Object.freeze(Object.fromEntries(ASCENSION_MUTATORS.map((m) => [m.id, m])));

const MUTATOR_BOON_BY_ID = Object.freeze({
  mut_iron_foes: {
    id: 'mut_iron_foes',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god', 'titan'], stat: 'hp', amount: 0.15 }],
  },
  mut_blood_moon: {
    id: 'mut_blood_moon',
    effects: [{ type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god', 'titan'], stat: 'damage', amount: 0.15 }],
  },
  mut_wrath_foes: {
    id: 'mut_wrath_foes',
    effects: [
      { type: 'work', amount: 0.25 },
      { type: 'unit', classes: ['infantry', 'ranged', 'creature', 'god', 'titan'], stat: 'damage', amount: 0.18 },
    ],
  },
});

/** Look up any progression boon (War Council upgrade, Chapter Relic, Mastery Perk, Oracle Boon, or Mutator) by id. */
export function getBoon(id) {
  if (typeof id !== 'string') return null;
  return WAR_COUNCIL_BY_ID[id] || CHAPTER_RELIC_BY_ID[id] || PANTHEON_MASTERY_PERK_BY_ID[id] || ORACLE_BOON_BY_ID[id] || MUTATOR_BOON_BY_ID[id] || null;
}

/** Effects array for a boon id (upgrades.js vocabulary), or []. */
export function boonEffects(id) {
  const b = getBoon(id);
  return (b && b.effects) || [];
}

/** Summed starting resource bonuses ({ gold, wood, faith }) from a list of boon ids. */
export function boonStartBonus(boonIds) {
  const out = { gold: 0, wood: 0, faith: 0 };
  if (!Array.isArray(boonIds)) return out;
  const seen = new Set();
  for (const id of boonIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const b = getBoon(id);
    if (!b || !b.startBonus) continue;
    if (b.startBonus.gold > 0) out.gold += b.startBonus.gold;
    if (b.startBonus.wood > 0) out.wood += b.startBonus.wood;
    if (b.startBonus.faith > 0) out.faith += b.startBonus.faith;
  }
  return out;
}

/**
 * Compute transparent XP & Divine Favor payout breakdown for a finished match.
 * @param {object} m match stats { result, time, kills, gathered, buildingsLost, pantheon, campaign, mission, bonusDone, difficulty, daily, wave, prevStars }
 */
export function calculateMatchRewards(m) {
  if (!m) return { xp: 0, pantheonXp: 0, favor: 0, stars: null, lines: [] };
  const won = m.result === 'victory';
  const diff = DIFFICULTY_BY_ID[m.difficulty] || DIFFICULTY_BY_ID.normal;
  const mut = !m.campaign && m.mutator ? ASCENSION_MUTATOR_BY_ID[m.mutator] : null;
  const mult = m.campaign ? diff.mult : (mut ? mut.mult : 1);
  const lines = [];
  let baseXp = won ? 140 : 45;
  let baseFavor = won ? 65 : 20;
  if (m.campaign && won) {
    baseXp = 180;
    baseFavor = 90;
  } else if (m.result === 'survival') {
    const wave = Math.max(0, Math.floor(m.wave || 0));
    baseXp = 40 + wave * 22;
    baseFavor = 15 + wave * 12;
  }
  lines.push({ label: m.campaign ? (won ? 'Mission Victory' : 'Battle Effort') : m.result === 'survival' ? `Trial Wave ${m.wave || 0}` : (won ? 'Skirmish Victory' : 'Match Completed'), xp: baseXp, favor: baseFavor });

  const kills = Math.max(0, Math.floor(m.kills || 0));
  const killXp = Math.min(200, Math.floor(kills * 1.6));
  const killFavor = Math.min(80, Math.floor(kills * 0.6));
  if (killXp > 0 || killFavor > 0) lines.push({ label: `${kills} Enemies Slain`, xp: killXp, favor: killFavor });

  let starResult = null;
  let newStars = 0;
  if (m.campaign && won && m.mission) {
    starResult = evaluateMissionStars(m.mission, {
      time: m.time || 0,
      buildingsLost: m.buildingsLost || 0,
      bonusDone: !!m.bonusDone,
      difficulty: diff.id,
    });
    const prev = Math.max(0, Math.min(3, Math.floor(m.prevStars || 0)));
    newStars = Math.max(0, starResult.stars - prev);
    if (newStars > 0) {
      const sXp = newStars * 75;
      const sFavor = newStars * 55;
      lines.push({ label: `${newStars} New Mission Star${newStars === 1 ? '' : 's'}`, xp: sXp, favor: sFavor });
    }
  }

  if (m.daily && won) {
    const streakBonus = Math.min(100, Math.max(0, (m.daily.streak || 1) - 1) * 15);
    lines.push({ label: 'Daily Challenge Victory', xp: 100, favor: 70 + streakBonus });
  }

  const rawXp = lines.reduce((s, l) => s + l.xp, 0);
  const rawFavor = lines.reduce((s, l) => s + l.favor, 0);
  const xp = Math.max(10, Math.round(rawXp * mult));
  const favor = Math.max(5, Math.round(rawFavor * mult));
  if (m.campaign && mult !== 1) {
    lines.push({ label: `${diff.name} Difficulty (${mult.toFixed(1)}×)`, xp: xp - rawXp, favor: favor - rawFavor });
  } else if (mut && mult !== 1) {
    lines.push({ label: `${mut.name} (${mult.toFixed(2)}×)`, xp: xp - rawXp, favor: favor - rawFavor });
  }
  const pantheonXp = m.pantheon && PANTHEON_LIST.some((p) => p.id === m.pantheon) ? Math.round(xp * 0.85) : 0;
  return { xp, pantheonXp, favor, stars: starResult, newStars, lines, difficulty: diff.id };
}
