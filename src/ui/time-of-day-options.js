// The "Time of day" choices of the settings screen and the in-game menu: the
// running day and night cycle, or one time of day held for the whole match.
// Ids are the `timeOfDay` setting's values (src/settings.js); the sky itself is
// src/render/atmosphere.js.

/** [id, label, one line of explanation] */
export const TIME_OF_DAY_OPTIONS = [
  ['cycle', 'Day & night', 'Cycles morning, day, dusk, and moonlit night every 15 min.'],
  ['golden', 'Golden', 'Locked to golden morning light.'],
  ['day', 'Day', 'Locked to bright midday light.'],
  ['dusk', 'Dusk', 'Locked to magenta dusk.'],
  ['night', 'Night', 'Locked to moonlit night with glowing lamps.'],
  ['dawn', 'Dawn', 'Locked to rose-gold dawn.'],
];

/** The explanation of one option id ('' for an unknown one). */
export function timeOfDayNote(id) {
  const o = TIME_OF_DAY_OPTIONS.find((x) => x[0] === id);
  return o ? o[2] : '';
}
