// Photo mode (DESIGN 9, "Photo mode"): Alt+H (or the game menu's Photo Mode) hides the interface and the overlays
// (health bars, selection rings, markers) for a clean view of the battle; the camera still moves as ever. P saves
// the picture as a PNG; Esc or Alt+H again brings the interface back. The match goes on meanwhile (a game against
// the computer can be paused from the menu first). The DOM side lives here; Game draws the frame and reads the canvas.

const TIP_MS = 3500;
const FLASH_MS = 280;

/** Director lighting & weather cycles available via T / W while in Photo Mode (restored on exit). */
export const PHOTO_TIMES = Object.freeze([
  { id: 'cycle', label: 'Live Cycle' },
  { id: 'dawn', label: 'Dawn' },
  { id: 'golden', label: 'Golden Hour' },
  { id: 'day', label: 'Midday' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'night', label: 'Moonlit Night' },
]);

export const PHOTO_WEATHERS = Object.freeze([
  { id: 'auto', label: 'Live Weather' },
  { id: 'off', label: 'Clear Sky' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'mist', label: 'Mist' },
]);

/** What a key press means in or for photo mode: 'toggle', 'exit', 'shot', 'time', 'weather', or null. `on`: photo mode is on. */
export function photoKey(e, on) {
  if (!e) return null;
  const h = e.code === 'KeyH' || e.key === 'h' || e.key === 'H';
  if (e.altKey && !e.ctrlKey && !e.metaKey && h) return 'toggle';
  if (!on) return null;
  if (e.key === 'Escape') return 'exit';
  if (!e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.code === 'KeyP' || e.key === 'p' || e.key === 'P') return 'shot';
    if (e.code === 'KeyT' || e.key === 't' || e.key === 'T') return 'time';
    if (e.code === 'KeyW' || e.key === 'w' || e.key === 'W') return 'weather';
  }
  return null;
}

/** A file name for a picture taken at `date`: mythic-war-2026-11-06-2215.png */
export function photoFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `mythic-war-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.png`;
}

export class PhotoMode {
  /** @param {{ root: HTMLElement|null, onChange?: (on: boolean) => void, onShot?: () => void, onTime?: () => void, onWeather?: () => void }} o root: #hud-root */
  constructor({ root, onChange = () => {}, onShot = null, onTime = null, onWeather = null } = {}) {
    this.root = root;
    this.onChange = onChange;
    this.onShot = typeof onShot === 'function' ? onShot : null;
    this.onTime = typeof onTime === 'function' ? onTime : null;
    this.onWeather = typeof onWeather === 'function' ? onWeather : null;
    this.on = false;
    this.tip = null;
    this.tipTimer = 0;
    this.dock = null;
    this.dockTimer = 0;
    this.timeBtn = null;
    this.weatherBtn = null;
    this.timeLabel = PHOTO_TIMES[0].label;
    this.weatherLabel = PHOTO_WEATHERS[0].label;
    this.flashEl = null;
    this.flashTimer = 0;
  }

  set(on) {
    on = !!on;
    if (on === this.on) return false;
    this.on = on;
    if (this.root && this.root.classList) this.root.classList.toggle('is-photo', on);
    if (on) {
      this.timeLabel = PHOTO_TIMES[0].label;
      this.weatherLabel = PHOTO_WEATHERS[0].label;
      this.showTip('Photo mode · P saves a picture · T time · W weather · Esc or Alt+H brings the interface back');
      this.showDock();
    } else {
      this.hideTip();
      this.hideDock();
      this.clearFlash();
    }
    this.onChange(on);
    return true;
  }

  toggle() {
    return this.set(!this.on);
  }

  showTip(text) {
    if (!this.root || typeof document === 'undefined') return;
    if (!this.tip) {
      this.tip = document.createElement('div');
      this.tip.className = 'hud-photo-tip';
      this.tip.setAttribute('role', 'status');
      this.root.appendChild(this.tip);
    }
    this.tip.textContent = text;
    this.tip.classList.remove('is-gone');
    clearTimeout(this.tipTimer);
    this.tipTimer = setTimeout(() => this.tip && this.tip.classList.add('is-gone'), TIP_MS);
  }

  hideTip() {
    clearTimeout(this.tipTimer);
    if (this.tip) this.tip.remove();
    this.tip = null;
  }

  /** Update the live lighting / weather labels on the Photo Director dock and wake it gently. */
  setLookLabels({ time = null, weather = null } = {}) {
    if (time) this.timeLabel = time;
    if (weather) this.weatherLabel = weather;
    if (this.timeBtn) this.timeBtn.textContent = `Time: ${this.timeLabel} (T)`;
    if (this.weatherBtn) this.weatherBtn.textContent = `Weather: ${this.weatherLabel} (W)`;
    this.wakeDock();
  }

  showDock() {
    if (!this.root || typeof document === 'undefined' || (!this.onShot && !this.onTime && !this.onWeather)) return;
    if (this.dock) this.dock.remove();
    const mk = (cls, text, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `hud-photo-btn ${cls}`;
      b.textContent = text;
      b.title = title;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };
    const dock = document.createElement('div');
    dock.className = 'hud-photo-dock';
    dock.setAttribute('role', 'toolbar');
    dock.setAttribute('aria-label', 'Photo mode controls');
    if (this.onShot) dock.appendChild(mk('is-snap', '✦ Snap PNG (P)', 'Save a clean borderless PNG screenshot (P)', () => this.onShot()));
    if (this.onTime) {
      this.timeBtn = mk('is-time', `Time: ${this.timeLabel} (T)`, 'Cycle lighting & time of day (T)', () => this.onTime());
      dock.appendChild(this.timeBtn);
    }
    if (this.onWeather) {
      this.weatherBtn = mk('is-weather', `Weather: ${this.weatherLabel} (W)`, 'Cycle live weather preset (W)', () => this.onWeather());
      dock.appendChild(this.weatherBtn);
    }
    dock.appendChild(mk('is-exit', '✕ Exit (Esc)', 'Return to the battlefield HUD (Esc or Alt+H)', () => this.set(false)));
    this.root.appendChild(dock);
    this.dock = dock;
    this.wakeDock();
  }

  wakeDock() {
    if (!this.dock) return;
    this.dock.classList.remove('is-idle');
    clearTimeout(this.dockTimer);
    this.dockTimer = setTimeout(() => this.dock && this.dock.classList.add('is-idle'), TIP_MS);
  }

  hideDock() {
    clearTimeout(this.dockTimer);
    if (this.dock) this.dock.remove();
    this.dock = null;
    this.timeBtn = null;
    this.weatherBtn = null;
  }

  /** Brief camera-shutter pulse shown right after the PNG frame is captured. */
  flashShutter() {
    if (!this.root || typeof document === 'undefined') return;
    this.clearFlash();
    const f = document.createElement('div');
    f.className = 'hud-photo-flash';
    f.setAttribute('aria-hidden', 'true');
    this.root.appendChild(f);
    this.flashEl = f;
    this.flashTimer = setTimeout(() => this.clearFlash(), FLASH_MS);
  }

  clearFlash() {
    clearTimeout(this.flashTimer);
    if (this.flashEl) this.flashEl.remove();
    this.flashEl = null;
  }

  dispose() {
    this.hideTip();
    this.hideDock();
    this.clearFlash();
    if (this.root && this.root.classList) this.root.classList.remove('is-photo');
    this.on = false;
  }
}

/** Save a canvas as a PNG download (in the same task as the frame that drew it, so a WebGL canvas still holds it). */
export function saveCanvas(canvas, name = photoFileName(), done = () => {}) {
  if (!canvas || typeof canvas.toBlob !== 'function' || typeof URL === 'undefined' || typeof document === 'undefined') return done(false);
  canvas.toBlob((blob) => {
    if (!blob) return done(false);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    done(true);
  }, 'image/png');
}
