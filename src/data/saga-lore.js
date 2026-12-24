// Saga narrative speakers & unlockable Mythic Codex (Wave 4).
// Pure data (zero DOM / Three.js): maps every campaign chapter to its voiced character
// portraits for in-mission dialogue banners and provides 20 unlockable lore chronicles
// tying all 10 chapters into the overarching War of the Ten Heavens.
import { CHAPTERS, chapterOf } from './campaign.js';
import { chapterUnlocked, wonCount } from '../game/campaign-progress.js';

export const CHAPTER_SPEAKERS = Object.freeze({
  long_winter: {
    ally: { name: 'Pythia of Delphi', title: 'Oracle of Olympus', icon: '🏛️', accent: '#e3b84f' },
    enemy: { name: 'Jarl Hrolf', title: 'Raider of the Long Winter', icon: '⚔️', accent: '#ff7052' },
  },
  wolf_age: {
    ally: { name: 'Völva of Hordaland', title: 'Seeress of Asgard', icon: '⚡', accent: '#7ec8f2' },
    enemy: { name: 'Loki\'s Herald', title: 'Voice of the Unbound Wolf', icon: '🔥', accent: '#ff7052' },
  },
  chaos_sea: {
    ally: { name: 'Imhotep\'s Scribe', title: 'Vizier of the Two Lands', icon: '☥', accent: '#f0c458' },
    enemy: { name: 'Priest of Tiamat', title: 'Servant of the Salt Sea', icon: '🌊', accent: '#ff7052' },
  },
  balor_eye: {
    ally: { name: 'Bard of Tara', title: 'Herald of the Tuatha Dé', icon: '🌿', accent: '#80d88a' },
    enemy: { name: 'Balor\'s Captain', title: 'Warlord of the Fomorians', icon: '👁️', accent: '#ff7052' },
  },
  serpent: {
    ally: { name: 'Miko of Izumo', title: 'Keeper of the Eight Shrines', icon: '⛩️', accent: '#f28b82' },
    enemy: { name: 'Orochi Cultist', title: 'Voice of the Eight Heads', icon: '🐉', accent: '#ff7052' },
  },
  new_fire: {
    ally: { name: 'Tlamacazqui', title: 'Fire-Priest of Tenochtitlan', icon: '🌞', accent: '#f5b841' },
    enemy: { name: 'Cipactli Acolyte', title: 'Herald of the Dark Sun', icon: '🌋', accent: '#ff7052' },
  },
  dragon_swamp: {
    ally: { name: 'Babaláwo of Oyo', title: 'Diviner of the Sacred Grove', icon: '🥁', accent: '#e8a848' },
    enemy: { name: 'Swamp Zealot', title: 'Keeper of Ninki Nanka', icon: '🐉', accent: '#ff7052' },
  },
  tablet: {
    ally: { name: 'Scribe of Babylon', title: 'Keeper of Enlil\'s Seal', icon: '📜', accent: '#7fb5ff' },
    enemy: { name: 'Kingu\'s Marshal', title: 'Thief of Destinies', icon: '💥', accent: '#ff7052' },
  },
  dragon_king: {
    ally: { name: 'Marshal of Chentang', title: 'Defender of the Sea Gates', icon: '🏯', accent: '#f2a65a' },
    enemy: { name: 'Ao Guang\'s Envoy', title: 'Tide-Caller of the East Sea', icon: '🌊', accent: '#ff7052' },
  },
  poisoned_river: {
    ally: { name: 'Sage of Vrindavan', title: 'Seer of the Yamuna', icon: '🕉️', accent: '#f4c068' },
    enemy: { name: 'Kaliya\'s Naga', title: 'Lord of the Black River', icon: '🔥', accent: '#ff7052' },
  },
});

const DEFAULT_SPEAKER = {
  ally: { name: 'Chronicler of the Realm', title: 'Voice of the Pantheon', icon: '📜', accent: '#e3b84f' },
  enemy: { name: 'Enemy Warlord', title: 'Hostile Commander', icon: '⚔️', accent: '#ff7052' },
};

/** Resolve portrait metadata ({ name, title, icon, accent, host }) for an in-mission campaign event. */
export function dialogueSpeaker(mission, eventObj) {
  const ch = mission ? chapterOf(mission) : null;
  const pair = (ch && CHAPTER_SPEAKERS[ch.id]) || DEFAULT_SPEAKER;
  const threat = !!(eventObj && eventObj.spawn && eventObj.spawn.owner !== 0);
  const spec = threat ? pair.enemy : pair.ally;
  return { ...spec, host: threat ? 'enemy' : 'ally', chapter: ch ? ch.chapter : 'Campaign' };
}

/** Per-chapter post-battle advisor dispatches (3★ triumph, standard victory, or defeat rallying cry). */
export const CHAPTER_DISPATCHES = Object.freeze({
  long_winter: {
    triumph: 'The laurel burns bright atop Olympus! Not a shadow of the Long Winter survived your phalanx, Archon.',
    victory: 'The northern sails retreat in smoke. Tend the temples of Thera — greater storms gather beyond the straits.',
    defeat: 'Even bronze yields before frost when outnumbered. Consult the War Council, sharpen your blessings, and strike anew.',
  },
  wolf_age: {
    triumph: 'Skalds will sing this slaughter in Valhalla until the stars burn out! Loki\'s oathbreakers broke like thin ice.',
    victory: 'The fjord holds and the ravens feast. Ready your warband — the Wolf Age tests every shield-wall.',
    defeat: 'The wolves tasted blood today, Jarl, yet Asgard watches still. Forge new strength in the War Council and return.',
  },
  chaos_sea: {
    triumph: 'Ma\'at balances the scales in pure gold! Ra\'s chariot rides unchallenged across the Delta once more.',
    victory: 'The salt tide recedes from the temple steps. Gather faith and incense — Tiamat\'s brood still lurks upriver.',
    defeat: 'Chaos surged across the banks, Vizier. Empower your relics in the War Council and bring the sun\'s wrath back.',
  },
  balor_eye: {
    triumph: 'Every harp from Tara to the sea rings your name! The Fomorian host shattered before the Tuatha Dé.',
    victory: 'The oak groves stand unbroken through the western mist. Hold your spears ready for the next landing.',
    defeat: 'The dark mist pressed hard today. Rekindle your strength at the War Council and cast Balor\'s shadow back into the surf.',
  },
  serpent: {
    triumph: 'The taiko thunder shakes the High Plain of Heaven! Izumo\'s shrines gleam stainless beneath Amaterasu\'s light.',
    victory: 'The cult\'s banners fall into the red river. Purify the blade — the eight heads are never far.',
    defeat: 'Serpent scales dull hasty steel. Visit the War Council to hone your pantheon\'s blessings and reclaim the valley.',
  },
  new_fire: {
    triumph: 'The Fifth Sun blazes triumphant over Tenochtitlan! Every brazier along the causeway sings with obsidian fire.',
    victory: 'The dark acolytes have been driven back into the reeds. Guard the sacred flame until the ridge is won.',
    defeat: 'Shadows crept close to the pyramid steps. Strengthen your War Council vows and kindle the New Fire once more.',
  },
  dragon_swamp: {
    triumph: 'Shango\'s lightning crowns the sacred grove! The swamp dragon\'s cult fled before your unyielding drums.',
    victory: 'The red earth breathes again and Oyo stands firm. Rally the warriors before the river mists thicken.',
    defeat: 'The mangrove swallowed today\'s advance. Seek wisdom and upgrades in the War Council, then march again with thunder.',
  },
  tablet: {
    triumph: 'By Enlil\'s seal and Marduk\'s mace, perfection! Babylon\'s lapis gates stand radiant over the Two Rivers.',
    victory: 'Kingu\'s vanguard reels back into the dust. Keep the ziggurats lit — destiny itself hangs in the balance.',
    defeat: 'Primordial terror tested our walls today. Reinforce your War Council edicts and restore Babylon\'s law.',
  },
  dragon_king: {
    triumph: 'Heaven and tide bow to your discipline! Chentang\'s banners fly spotless above the calmed Eastern Sea.',
    victory: 'The storm-wall yields and the sea gates hold. Rest briefly, Marshal — Ao Guang\'s courtiers still circle.',
    defeat: 'The eastern surge crashed over our ramparts. Return to the War Council, fortify your host, and break the flood.',
  },
  poisoned_river: {
    triumph: 'Lotus petals open across crystal waters! Your mastery shines as a beacon across all Ten Heavens.',
    victory: 'Kaliya\'s venom recoils from the sacred bank. Press onward with clear dharma until the Yamuna is pure.',
    defeat: 'Dark waters rose against us today. Draw deeper blessings from the War Council and return to cleanse the river.',
  },
});

/**
 * Resolve a post-battle story dispatch from the chapter's iconic advisor for any campaign mission.
 * @param {object|null} mission
 * @param {{ won?: boolean, stars?: number }} [outcome]
 * @returns {{ name: string, title: string, icon: string, accent: string, text: string, tone: 'triumph'|'victory'|'defeat' }|null}
 */
export function missionDispatch(mission, { won = false, stars = 0 } = {}) {
  if (!mission) return null;
  const ch = chapterOf(mission);
  const pair = (ch && CHAPTER_SPEAKERS[ch.id]) || DEFAULT_SPEAKER;
  const lines = (ch && CHAPTER_DISPATCHES[ch.id]) || CHAPTER_DISPATCHES.long_winter;
  const tone = !won ? 'defeat' : stars >= 3 ? 'triumph' : 'victory';
  return { ...pair.ally, text: lines[tone], tone };
}

/**
 * 20 unlockable Mythic Codex chronicles (2 per chapter):
 * - kind: 'prologue' unlocks as soon as the chapter opens.
 * - kind: 'chronicle' unlocks when all 5 missions of that chapter are conquered.
 */
export const CODEX_ENTRIES = Object.freeze([
  { id: 'codex_01_a', chapter: 'long_winter', kind: 'prologue', icon: '🏛️', title: 'I · The Broken Sun of Thera',
    subtitle: 'Prologue of the Long Winter',
    text: 'For ten generations the Aegean bore only merchant galleys and summer winds. Then the frost crept south across the wine-dark sea. Oracles at Delphi saw a crack split the golden firmament — not a quarrel of kings, but a fracture between the Ten Heavens themselves.' },
  { id: 'codex_01_b', chapter: 'long_winter', kind: 'chronicle', icon: '🌋', title: 'I · Ashes of the Fire Giant',
    subtitle: 'Secret Chronicle — Surtr\'s Covenant',
    text: 'Where Surtr fell on the frozen heights, the Archon\'s scribes recovered a rune-stone neither Greek nor Norse. Someone had whispered to Loki where the walls between pantheons grew thin, turning the nine realms\' twilight into a blade aimed at every mortal shore.' },
  { id: 'codex_02_a', chapter: 'wolf_age', kind: 'prologue', icon: '⚡', title: 'II · Three Winters Without Spring',
    subtitle: 'Prologue of the Wolf Age',
    text: 'Fimbulwinter did not wait for Ragnarök. From Hordaland to the iron pines of Midgard, the seas froze black and longships sailed on ice. Only by calling the Aesir back to the mortal hearths could the jarls hold the fjords against Loki\'s oathbreakers.' },
  { id: 'codex_02_b', chapter: 'wolf_age', kind: 'chronicle', icon: '📯', title: 'II · The Serpent\'s Laugh on Bifrost',
    subtitle: 'Secret Chronicle — The Shattered Bridge',
    text: 'Though the Gleipnir chain held on Lyngvi and the dead were thrown back from the burning bridge, Loki vanished eastward before Heimdall\'s horn fell silent. The northern storms abated, yet sailors from the Nile brought word of salt water rising over the desert.' },
  { id: 'codex_03_a', chapter: 'chaos_sea', kind: 'prologue', icon: '☥', title: 'III · When the Nile Ran Salt',
    subtitle: 'Prologue of the Sea of Chaos',
    text: 'Egypt endured because the river knew its measure — flood, silt, harvest, and Sun-bark overhead. When foreign sails flying the dragon-crest of primordial Tiamat entered the Delta, even the temple obelisks trembled beneath a sky thick with brine.' },
  { id: 'codex_03_b', chapter: 'chaos_sea', kind: 'chronicle', icon: '✨', title: 'III · The Scales of Ma\'at',
    subtitle: 'Secret Chronicle — Echoes of Akkad',
    text: 'With the chaos shrines toppled along the Delta, Pharaoh\'s astronomers charted a deeper omen: Tiamat\'s awakening in the east had sent shockwaves clear across the western ocean, stirring ancient one-eyed kings sleeping beneath the cliffs of Tory Island.' },
  { id: 'codex_04_a', chapter: 'balor_eye', kind: 'prologue', icon: '🌿', title: 'IV · The Mist Over Tara',
    subtitle: 'Prologue of the Eye of Balor',
    text: 'In Ériu the hills remember every oath sworn in iron and oak. When Fomorian prows cut through the western fog, the bards sang the old battle-lays to summon the Tuatha Dé Danann back from the hollow mounds before Balor could unseal his burning gaze.' },
  { id: 'codex_04_b', chapter: 'balor_eye', kind: 'chronicle', icon: '👁️', title: 'IV · The Sunken Crown of Tory',
    subtitle: 'Secret Chronicle — The Western Seal',
    text: 'Balor\'s eye was quenched in the cold Atlantic surf, yet his war-priests carried talismans inscribed with eight coiled serpents. Across the farthest horizon, the same tremor that woke the Fomorians had stirred a mountain-sized sleeper in the cedar hills of Izumo.' },
  { id: 'codex_05_a', chapter: 'serpent', kind: 'prologue', icon: '⛩️', title: 'V · Torii of the Red River',
    subtitle: 'Prologue of the Eight-Headed Serpent',
    text: 'Every autumn the Hi River ran red with iron sand, and the elders of Izumo hung paper talismans along its banks. Now eight valleys smoked at once, and shrine maidens struck the taiko drums to call Susanoo and Amaterasu down from the High Plain of Heaven.' },
  { id: 'codex_05_b', chapter: 'serpent', kind: 'chronicle', icon: '🗡️', title: 'V · The Blade Within the Tail',
    subtitle: 'Secret Chronicle — Kusanagi\'s Warning',
    text: 'When Yamata no Orochi crashed into the gorge, its scales glowed with borrowed starlight — a cold eclipse draining warmth from distant suns. Far across the eastern ocean, priests atop the pyramids of Tenochtitlan saw the sky-calendar darken ahead of its hour.' },
  { id: 'codex_06_a', chapter: 'new_fire', kind: 'prologue', icon: '🌞', title: 'VI · The Night Every Hearth Died',
    subtitle: 'Prologue of the New Fire',
    text: 'At the turning of the fifty-two-year bundle, every hearth in the Valley of Mexico is quenched so the New Fire may be kindled atop Star Hill. But Cipactli\'s cultists poured blood into the lake-reeds, vowing the Fifth Sun would never climb the eastern ridge again.' },
  { id: 'codex_06_b', chapter: 'new_fire', kind: 'chronicle', icon: '🔥', title: 'VI · Dawn Over the Causeways',
    subtitle: 'Secret Chronicle — The Sun\'s Debt',
    text: 'Runners bore blazing cedar torches down from Star Hill into every calpulli, and the Fifth Sun broke golden over the lake. Yet the embers carried an unsettling whisper: the drought that parched the valley had already swept across the Atlantic into the groves of Oyo.' },
  { id: 'codex_07_a', chapter: 'dragon_swamp', kind: 'prologue', icon: '🥁', title: 'VII · Silent Drums of the Mangrove',
    subtitle: 'Prologue of the Dragon of the Swamp',
    text: 'When the seasonal rains refuse the red earth, the rivers shrink to black mirrors and old things stir beneath the roots. The diviners of Oyo cast the palm nuts and read a stark decree: answer the cult of Ninki Nanka with thunder and iron, or watch the groves wither.' },
  { id: 'codex_07_b', chapter: 'dragon_swamp', kind: 'chronicle', icon: '💎', title: 'VII · The Storm Returns to Osun',
    subtitle: 'Secret Chronicle — Shango\'s Thunder',
    text: 'As lightning split the mangrove canopy and drove the swamp dragon back beneath the silt, cool rain finally drummed on the bronze roofs of Oyo. In the shattered cult altar lay a clay prism stamped with cuneiform — a shard of the stolen Tablet of Destinies.' },
  { id: 'codex_08_a', chapter: 'tablet', kind: 'prologue', icon: '📜', title: 'VIII · The Stolen Law of Heaven',
    subtitle: 'Prologue of the Tablet of Destinies',
    text: 'Whoever binds the Tablet of Destinies to his breast commands the decrees of Anu and Enlil alike. With Kingu marching eleven primordial terrors toward the blue glazed gates of Babylon, the scribes closed their ledgers and drew bronze spears.' },
  { id: 'codex_08_b', chapter: 'tablet', kind: 'chronicle', icon: '👑', title: 'VIII · Marduk\'s Restored Seal',
    subtitle: 'Secret Chronicle — The Eastern Tide',
    text: 'The Tablet was wrenched from Kingu\'s grasp before the ziggurat fell, restoring order to the Two Rivers. Yet one corner of the lapis tablet remained cracked — and through that rift, the Dragon King of the Eastern Sea heard the call to drown the coasts of Chentang.' },
  { id: 'codex_09_a', chapter: 'dragon_king', kind: 'prologue', icon: '🏯', title: 'IX · Three Years of Brass Skies',
    subtitle: 'Prologue of the Dragon King\'s Flood',
    text: 'First Ao Guang withheld every cloud until the paddies cracked like porcelain; then he raised the ocean itself above the sea gates. Along the ramparts of Chentang, lanterns burned through gale and spray while the heavenly generals descended to hold the shore.' },
  { id: 'codex_09_b', chapter: 'dragon_king', kind: 'chronicle', icon: '🐉', title: 'IX · Pact of the Jade Sea',
    subtitle: 'Secret Chronicle — The Last Poison',
    text: 'Humbled before the sea gates, the Eastern Dragon withdrew the storm-wall and swore the tides back to their ancient courses. Only one wound remained unhealed upon the earth: far beyond the snowy passes, the sacred Yamuna had turned as dark as venom.' },
  { id: 'codex_10_a', chapter: 'poisoned_river', kind: 'prologue', icon: '🕉️', title: 'X · Black Waters of Vrindavan',
    subtitle: 'Prologue of the Poisoned River',
    text: 'Even the cattle refused the bank of the Yamuna, and birds fell silent in the kadamba branches. Drawn by the chaos that had shaken all nine pantheons before it, the multi-hooded naga king Kaliya claimed the river\'s heart and dared heaven itself to descend.' },
  { id: 'codex_10_b', chapter: 'poisoned_river', kind: 'chronicle', icon: '🌟', title: 'X · Harmony of the Ten Heavens',
    subtitle: 'Secret Chronicle — Epilogue of Mythic War',
    text: 'When the black venom cleared from the Yamuna and lotus blossoms opened once more upon the current, the fracture across the firmament sealed in golden fire. From Thera to Vrindavan, ten pantheons stood unbroken — and your name was inscribed in the eternal sky.' },
]);

/** Whether a codex entry is unlocked given campaign progress. */
export function isCodexUnlocked(entry, progress) {
  if (!entry) return false;
  if (entry.kind === 'prologue') return chapterUnlocked(entry.chapter, progress);
  const ch = CHAPTERS.find((c) => c.id === entry.chapter);
  return !!(ch && wonCount(progress, ch.id) >= ch.missions.length);
}

/** Count of unlocked codex entries out of CODEX_ENTRIES.length. */
export function codexStats(progress) {
  let unlocked = 0;
  for (const e of CODEX_ENTRIES) if (isCodexUnlocked(e, progress)) unlocked++;
  return { unlocked, total: CODEX_ENTRIES.length };
}
