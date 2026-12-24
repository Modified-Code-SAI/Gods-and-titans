// The "Alerts" choices of the settings screen and the in-game menu: how much the game speaks up
// (src/game/alerts.js) and what a tab in the background does when the game needs the player
// (src/ui/tab-attention.js). Ids are the `alerts` and `tabAlerts` settings' values (src/settings.js).
import { notificationState } from './tab-attention.js';

/** [id, label, one line of explanation] */
export const ALERT_OPTIONS = [
  ['all', 'All', 'Combat warnings plus economy, idle, and ready-god reminders.'],
  ['important', 'Warnings only', 'Critical alerts only: base attacks, ally danger, and peace end.'],
  ['off', 'Off', 'Core combat warnings only; extra reminders silenced.'],
];

/** [id, label, one line of explanation] */
export const TAB_ALERT_OPTIONS = [
  ['off', 'Off', 'No background tab alerts while away.'],
  ['title', 'Flash the tab', 'Flashes the browser tab title on key battle alerts.'],
  ['notify', 'Notification', 'Flashes the tab and shows a desktop notification.'],
];

/** The explanation of one `alerts` id ('' for an unknown one). */
export function alertNote(id) {
  const o = ALERT_OPTIONS.find((x) => x[0] === id);
  return o ? o[2] : '';
}

/**
 * The explanation of one `tabAlerts` id. 'notify' says why only the title flashes when the browser
 * blocks or lacks notifications, or the player did not allow them (`state` is notificationState(),
 * `fellBack` that the player just picked 'notify' and got 'title').
 */
export function tabAlertNote(id, state = notificationState(), fellBack = false) {
  if (id === 'notify') {
    if (state === 'unsupported') return 'This browser cannot show notifications, so the tab title flashes instead.';
    if (state === 'denied') return 'Notifications are blocked for this site in your browser, so the tab title flashes instead.';
    if (fellBack) return 'Notifications were not allowed, so the tab title flashes instead.';
  }
  const o = TAB_ALERT_OPTIONS.find((x) => x[0] === id);
  return o ? o[2] : '';
}
