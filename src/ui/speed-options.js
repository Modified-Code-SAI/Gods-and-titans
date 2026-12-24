// The "Game speed" and "Interface size" choices of the settings screen and the in-game menu.
// Ids are the `gameSpeed` and `uiScale` settings' values (src/settings.js); the factors are in
// src/config.js (GAME_SPEEDS, UI_SCALES) and src/game/game.js applies them.

/** [id, label, one line of explanation] */
export const GAME_SPEED_OPTIONS = [
  ['slow', 'Slow', '0.5× pace · solo vs AI.'],
  ['normal', 'Normal', '1× standard pace (online default).'],
  ['fast', 'Fast', '1.5× pace · solo vs AI.'],
  ['faster', 'Very fast', '2× pace · solo vs AI.'],
];

export const UI_SCALE_OPTIONS = [
  ['small', 'Small', 'Compact HUD · more battlefield view.'],
  ['normal', 'Normal', 'Auto-scales to window size.'],
  ['large', 'Large', 'Larger text and buttons.'],
  ['larger', 'Larger', 'Maximum HUD scale.'],
];

// The "Team colours" and "Command keys" choices (settings `teamColors`, src/team-colors.js, and
// `cardKeys`, src/ui/key-bindings.js).
export const TEAM_COLOR_OPTIONS = [
  ['standard', 'Standard', 'Use lobby player colours.'],
  ['colorblind', 'Colour-blind safe', 'High-contrast palette for teams, rings, and markers (local only).'],
];

export const CARD_KEY_OPTIONS = [
  ['classic', 'Classic', 'Mnemonic letters: M Move, A Attack, B Build, W Warrior.'],
  ['grid', 'Grid', '4×3 card positions (QWER · ASDF · ZXCV) for all selections.'],
];

// "Screen shake" (setting `screenShake`): how far blasts, quakes and Titans shake the camera, times SHAKE_SCALE.
// A controller's rumble (src/ui/gamepad-input.js) follows the same choice.
export const SCREEN_SHAKE_OPTIONS = [
  ['full', 'Full', 'Full impact shake on blasts and Titans.'],
  ['reduced', 'Reduced', 'Subtle camera shake (35%).'],
  ['off', 'Off', 'No camera shake or rumble.'],
];
export const SHAKE_SCALE = { full: 1, reduced: 0.35, off: 0 };

// "Camera speed" (setting `scrollSpeed`): how fast the arrow keys, edge scrolling and a controller's stick move the
// camera, times SCROLL_SCALE. Dragging the map follows the finger or the mouse whatever it is.
export const SCROLL_SPEED_OPTIONS = [
  ['slow', 'Slow', '0.6× pan speed.'],
  ['normal', 'Normal', '1× standard pan speed.'],
  ['fast', 'Fast', '1.5× pan speed.'],
  ['faster', 'Faster', '2.2× pan speed.'],
];
export const SCROLL_SCALE = { slow: 0.6, normal: 1, fast: 1.5, faster: 2.2 };

// "Frame rate limit" (setting `frameCap`): at most this many frames a second (src/game/frame-pace.js FRAME_CAP_MS).
export const FRAME_CAP_OPTIONS = [
  ['off', 'None', 'Uncapped · matches display refresh.'],
  ['60', '60', 'Cap at 60 FPS · lower power use.'],
  ['30', '30', 'Cap at 30 FPS · best battery life.'],
];

/** The explanation of one option id ('' for an unknown one). */
export function optionNote(options, id) {
  const o = options.find((x) => x[0] === id);
  return o ? o[2] : '';
}

// The "Graphics quality" choices (setting `quality`, src/render/game-renderer.js QUALITY). The renderer
// changes quality live, so the in-game menu offers them too.
export const QUALITY_OPTIONS = [
  ['low', 'Low', 'No shadows or bloom · fastest performance.'],
  ['medium', 'Medium', 'Shadows, bloom, and cloud shadows (recommended).'],
  ['high', 'High', 'Adds ambient occlusion, unit shadows, and extra particles.'],
  ['ultra', 'Ultra', 'Maximum detail and shadow resolution.'],
];
