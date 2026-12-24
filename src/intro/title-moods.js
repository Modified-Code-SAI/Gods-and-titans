// Bespoke 3D title-screen atmospheric dioramas for each of the 10 pantheons.
// Pure data (no Three.js or DOM imports) so both the 3D MenuScene and the UI
// Title Showcase Dock share one canonical source of truth.

/** The default hour the Greek title backdrop holds: late golden light, long shadows. */
export const MENU_HOUR = 17.4;

/** Per-pantheon live 3D title lighting hour, weather preset, and mood caption. */
export const PANTHEON_TITLE_MOODS = Object.freeze({
  greek: Object.freeze({ hour: MENU_HOUR, weather: 'off', label: 'Aegean Golden Hour' }),
  norse: Object.freeze({ hour: 19.45, weather: 'snow', aurora: 1.0, label: 'Nordic Aurora Dusk' }),
  egyptian: Object.freeze({ hour: 15.6, weather: 'off', label: 'Heliopolis Sunblaze' }),
  celtic: Object.freeze({ hour: 6.2, weather: 'mist', label: 'Emerald Valley Mist' }),
  hindu: Object.freeze({ hour: 7.4, weather: 'off', label: 'Mount Meru Dawn' }),
  japanese: Object.freeze({ hour: 18.8, weather: 'mist', label: 'Takamagahara Twilight' }),
  chinese: Object.freeze({ hour: 8.2, weather: 'off', label: 'Imperial Golden Morning' }),
  aztec: Object.freeze({ hour: 17.85, weather: 'off', label: 'Tenochtitlán Crimson Dusk' }),
  mesopotamian: Object.freeze({ hour: 19.35, weather: 'off', label: 'Babylon Lantern Twilight' }),
  west_african: Object.freeze({ hour: 16.4, weather: 'rain', label: 'Ilé-Ifẹ̀ Sun-Shower' }),
});

/** Resolve the title diorama mood for any pantheon id (defaults to Greek). */
export function titleMoodFor(pantheon) {
  return (pantheon && PANTHEON_TITLE_MOODS[pantheon]) || PANTHEON_TITLE_MOODS.greek;
}
