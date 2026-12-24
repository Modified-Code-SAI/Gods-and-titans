// Pantheon picker: a modal grid of the ten pantheons plus Random. Each card
// shows the culture, description, the four gods, the titan and the creatures,
// all read from the data registry.
import { h, setChildren } from './menu-dom.js';
import { PANTHEON_LIST } from '../data/index.js';
import { PANTHEON_MASTERY_PERKS, CHAPTER_RELICS, pantheonMastery } from '../data/progression.js';
import { getProgression, unlockedRelicIds } from '../game/progression.js';
import { pantheonSummary, PANTHEON_EMBLEMS } from './menu-model.js';
import { sfx } from '../audio/sfx.js';
import { previewMusic, playTitleMusic } from '../audio/audio.js';

let summaries = null;
function allSummaries() {
  if (!summaries) summaries = PANTHEON_LIST.map(pantheonSummary);
  return summaries;
}

/** Summary of one pantheon id (or null). */
export function summaryFor(id) {
  return allSummaries().find((s) => s.id === id) || null;
}

/** Display name for a pantheon id, including 'random'. */
export function pantheonLabel(id) {
  if (id === 'random') return 'Random';
  return summaryFor(id)?.name || id;
}

/** Emblem for a pantheon id, including 'random'. */
export function pantheonEmblem(id) {
  return PANTHEON_EMBLEMS[id] || summaryFor(id)?.emblem || '✦';
}

const tierLabel = (t) => ['', 'Village', 'Town', 'City'][t] || '';

/** One god / titan / elite row: icon, name · title, and (for gods and elites) a concise role line. */
export function unitRow(u, kind) {
  return h('li.mw-unit', { title: `${u.name}${u.title ? ` — ${u.title}` : ''}\n${u.description}` },
    h('span.mw-unit-icon', { 'aria-hidden': 'true' }, u.icon),
    h('span.mw-unit-text',
      h('span.mw-unit-name', u.name, u.title ? h('span.mw-unit-title', ` · ${u.title}`) : null),
      kind === 'god' || kind === 'elite' ? h('span.mw-unit-line', u.line) : null,
    ),
  );
}

/** One blessing row: icon, name and concise effect. */
export function blessingRow(b) {
  return h('li.mw-unit.mw-blessing', { title: `${b.name}\n${b.description}` },
    h('span.mw-unit-icon', { 'aria-hidden': 'true' }, b.icon),
    h('span.mw-unit-text',
      h('span.mw-unit-name', b.name),
      h('span.mw-unit-line', b.description),
    ),
  );
}

/** How the pantheon plays: its tagline in bold, then one concise line. */
export function styleLine(s) {
  return s.tagline ? h('p.mw-pcard-style', h('b', s.tagline), ` — ${s.playstyle}`) : null;
}

/** Compact live Pantheon Mastery & Chapter Relic progress strip for Codex & Lobby spotlight. */
export function masteryStrip(pantheonId) {
  if (!pantheonId || pantheonId === 'random') return null;
  const prog = getProgression();
  const xp = (prog.pantheonXp && prog.pantheonXp[pantheonId]) || 0;
  const m = pantheonMastery(pantheonId, xp);
  const perksUnlocked = PANTHEON_MASTERY_PERKS.filter((pk) => m.level >= pk.level).length;
  const relic = CHAPTER_RELICS.find((r) => r.pantheon === pantheonId) || null;
  const relicOpen = relic && unlockedRelicIds(prog).includes(relic.id);
  const pct = Math.round(m.progress * 100);
  return h('div.mw-pcard-mastery',
    h('div.mw-pcard-m-top',
      h('span.mw-pcard-m-lv', `👑 Mastery Lv.${m.level}/10`),
      h('span.mw-pcard-m-title', m.title),
      h('span.mw-pcard-m-perks', `${perksUnlocked}/${PANTHEON_MASTERY_PERKS.length} perks`)),
    h('div.mw-pcard-m-bar', h('i.mw-pcard-m-fill', { style: { width: `${pct}%` } })),
    relic ? h('div.mw-pcard-m-relic', { class: relicOpen ? 'is-open' : '' },
      h('span', relicOpen ? `${relic.icon} ${relic.name}` : `🔒 ${relic.name} (Lv.4 / Campaign)`)) : null);
}

function compactTile(s, { selected, inspecting, browse, onSelect, onPreview }) {
  const c = s.colors;
  const prog = getProgression();
  const m = pantheonMastery(s.id, (prog.pantheonXp && prog.pantheonXp[s.id]) || 0);
  const attrs = {
    role: 'button',
    tabindex: '0',
    class: [selected ? 'is-selected' : '', inspecting ? 'is-inspecting' : ''].filter(Boolean).join(' '),
    dataset: { pantheon: s.id },
    style: { '--p-accent': c.accent || '#d4af37', '--p-head-a': s.head[0], '--p-head-b': s.head[1] },
    'aria-pressed': selected || (browse && inspecting) ? 'true' : 'false',
    title: `${s.name} — ${s.tagline || s.culture}`,
    onclick: () => (browse ? onPreview(s.id) : onSelect(s.id)),
    onpointerenter: () => { if (!browse) onPreview(s.id); },
    onfocus: () => onPreview(s.id),
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (browse) onPreview(s.id);
        else onSelect(s.id);
      }
    },
  };
  return h('div.mw-pcard.mw-ptile', attrs,
    h('span.mw-pcard-emblem', { 'aria-hidden': 'true' }, s.emblem),
    h('span.mw-ptile-text',
      h('span.mw-pcard-name', s.name),
      h('span.mw-ptile-tag', s.tagline || s.culture)),
    selected
      ? h('span.mw-pcard-check', '✓')
      : h('span.mw-ptile-lv', `Lv.${m.level}`));
}

function randomTile({ selected, inspecting, onSelect, onPreview }) {
  return h('div.mw-pcard.mw-ptile.mw-pcard--random', {
    role: 'button',
    tabindex: '0',
    class: [selected ? 'is-selected' : '', inspecting ? 'is-inspecting' : ''].filter(Boolean).join(' '),
    dataset: { pantheon: 'random' },
    'aria-pressed': selected ? 'true' : 'false',
    title: 'Random — Draw a pantheon by lot on match start',
    onclick: () => onSelect('random'),
    onpointerenter: () => onPreview('random'),
    onfocus: () => onPreview('random'),
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect('random');
      }
    },
  },
  h('span.mw-pcard-emblem', { 'aria-hidden': 'true' }, PANTHEON_EMBLEMS.random),
  h('span.mw-ptile-text',
    h('span.mw-pcard-name', 'Random'),
    h('span.mw-ptile-tag', 'Drawn at start')),
  selected ? h('span.mw-pcard-check', '✓') : null);
}

/**
 * Open the 2-pane Master-Detail picker (or Pantheons Codex when `onChoose` is omitted) over `host`.
 * @param {{ host: HTMLElement, current?: string|null, title?: string, onChoose?: ((id: string) => void)|null }} opts
 * @returns {{ close(): void, el: HTMLElement }}
 */
export function openPantheonPicker({ host, current = null, title = 'Choose your pantheon', onChoose = null, onShowcase = null, activeRealm = null }) {
  let closed = false;
  let playingId = null;
  let audioBtnRef = null;
  const browse = typeof onChoose !== 'function';
  const list = allSummaries();
  let focusedId = (current && (current === 'random' ? !browse : list.some((s) => s.id === current)))
    ? current
    : list[0].id;
  const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;

  const syncAudioBtn = () => {
    if (!audioBtnRef) return;
    const on = playingId === focusedId;
    audioBtnRef.classList.toggle('is-playing', on);
    audioBtnRef.setAttribute('aria-pressed', on ? 'true' : 'false');
    setChildren(audioBtnRef, on ? '🔊 Playing' : '🔊 Theme');
  };
  const toggleTheme = (id) => {
    if (playingId === id) {
      playingId = null;
      playTitleMusic();
    } else {
      playingId = id;
      previewMusic(id, 0.35);
    }
    syncAudioBtn();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    if (playingId) {
      playingId = null;
      playTitleMusic();
    }
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('is-leaving');
    setTimeout(() => overlay.remove(), 140);
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected !== false) {
      try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  };
  const pick = (id) => {
    if (browse) return;
    sfx.play('select');
    onChoose(id);
    close();
  };
  const showcasePick = typeof onShowcase === 'function' ? (id) => {
    sfx.play('select');
    onShowcase(id);
    close();
  } : null;

  const tileMap = new Map();
  const detail = h('section.mw-pdetail', { 'aria-live': 'polite' });

  function renderDetail(id) {
    focusedId = id;
    for (const [tid, el] of tileMap) {
      el.classList.toggle('is-inspecting', tid === id);
      if (browse) el.setAttribute('aria-pressed', tid === id ? 'true' : 'false');
    }
    audioBtnRef = null;
    if (id === 'random') {
      const icons = list.map((s) => s.emblem).join(' ');
      setChildren(detail,
        h('div.mw-pdetail-head', { style: { '--p-accent': '#c9a6ff', '--p-head-a': '#4a3a7a', '--p-head-b': '#1a2a4a' } },
          h('span.mw-pdetail-emblem', { 'aria-hidden': 'true' }, PANTHEON_EMBLEMS.random),
          h('div.mw-pdetail-titles',
            h('h3.mw-pdetail-name', 'Random Pantheon'),
            h('span.mw-pdetail-culture', 'Let the Fates decide')),
          !browse ? h('button.mw-btn.mw-btn--primary.mw-btn--small', { type: 'button', onclick: () => pick('random') }, 'Choose Random') : null),
        h('div.mw-pdetail-body',
          h('p.mw-pdetail-desc', 'Draws one of the 10 mythologies at random when the match begins.'),
          h('div.mw-random-icons', { 'aria-hidden': 'true' }, icons)));
      return;
    }
    const s = summaryFor(id) || list[0];
    const c = s.colors;
    const isRealm = browse && activeRealm === s.id;
    const showcaseBtn = browse && showcasePick ? h('button.mw-pcard-showcase', {
      type: 'button',
      class: isRealm ? 'is-active' : '',
      title: `Set ${s.name} as the live 3D title realm`,
      onclick: () => showcasePick(s.id),
    }, isRealm ? '✦ Live Now' : '✦ Set 3D Realm') : null;
    audioBtnRef = h('button.mw-pcard-audio', {
      type: 'button',
      title: `Listen to the ${s.name} theme`,
      'aria-label': `Preview ${s.name} music`,
      'aria-pressed': playingId === s.id ? 'true' : 'false',
      class: playingId === s.id ? 'is-playing' : '',
      onclick: () => toggleTheme(s.id),
    }, playingId === s.id ? '🔊 Playing' : '🔊 Theme');
    const chooseBtn = !browse ? h('button.mw-btn.mw-btn--primary.mw-btn--small', {
      type: 'button',
      onclick: () => pick(s.id),
    }, s.id === current ? `✓ Keep ${s.name}` : `Choose ${s.name}`) : null;

    setChildren(detail,
      h('div.mw-pdetail-head', { style: { '--p-accent': c.accent || '#d4af37', '--p-head-a': s.head[0], '--p-head-b': s.head[1] } },
        h('span.mw-pdetail-emblem', { 'aria-hidden': 'true' }, s.emblem),
        h('div.mw-pdetail-titles',
          h('h3.mw-pdetail-name', s.name),
          h('span.mw-pdetail-culture', `${s.culture}${s.tagline ? ` · ${s.tagline}` : ''}`)),
        h('div.mw-pdetail-actions', audioBtnRef, showcaseBtn, chooseBtn)),
      h('div.mw-pdetail-body',
        h('div.mw-pdetail-top',
          h('p.mw-pdetail-desc', s.playstyle || s.description),
          masteryStrip(s.id)),
        h('div.mw-pdetail-cols',
          h('div.mw-pdetail-col',
            s.blessings.length ? h('div.mw-pcard-label', 'Blessings') : null,
            s.blessings.length ? h('ul.mw-pcard-gods', s.blessings.map(blessingRow)) : null,
            s.powers && s.powers.length ? h('div.mw-pcard-label', 'God Powers') : null,
            s.powers && s.powers.length ? h('ul.mw-pcard-creatures.mw-pcard-powers', s.powers.map((pw) => h('li.mw-chip.mw-chip--power', {
              title: `${pw.name} (${tierLabel(pw.tier)} · ${pw.kind})\n${pw.description}`,
            }, h('span', { 'aria-hidden': 'true' }, pw.icon), ` ${pw.name}`, h('span.mw-pw-tier', tierLabel(pw.tier))))) : null,
            h('div.mw-pcard-label', 'Creatures'),
            h('ul.mw-pcard-creatures', s.creatures.map((u) => h('li.mw-chip', { title: `${u.name} (${tierLabel(u.tier)}${u.air ? ', flying' : ''})\n${u.description}` },
              h('span', { 'aria-hidden': 'true' }, u.icon), ` ${u.name}`, u.air ? h('span.mw-air', { title: 'Flying' }, '✈') : null)))),
          h('div.mw-pdetail-col',
            h('div.mw-pcard-label', 'Gods'),
            h('ul.mw-pcard-gods', s.gods.map((g) => unitRow(g, 'god'))),
            h('div.mw-pcard-label', 'Titan & Elite'),
            h('ul.mw-pcard-gods',
              s.titan ? unitRow(s.titan, 'god') : null,
              s.elite ? unitRow(s.elite, 'elite') : null)))));
  }

  const grid = h('div.mw-pgrid',
    list.map((s) => {
      const t = compactTile(s, {
        selected: !browse && s.id === current,
        inspecting: s.id === focusedId,
        browse,
        onSelect: pick,
        onPreview: (pid) => { if (pid !== focusedId) renderDetail(pid); },
      });
      tileMap.set(s.id, t);
      return t;
    }),
    browse ? null : (() => {
      const rt = randomTile({
        selected: current === 'random',
        inspecting: focusedId === 'random',
        onSelect: pick,
        onPreview: (pid) => { if (pid !== focusedId) renderDetail(pid); },
      });
      tileMap.set('random', rt);
      return rt;
    })(),
  );
  renderDetail(focusedId);

  const onKey = (e) => {
    if (overlay.isConnected === false) {
      document.removeEventListener('keydown', onKey, true);
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab' && typeof dialog.querySelectorAll === 'function') {
      const focusables = [...dialog.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (e.shiftKey && (active === first || (typeof dialog.contains === 'function' && !dialog.contains(active)))) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (active === last || (typeof dialog.contains === 'function' && !dialog.contains(active)))) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
  };
  const closeBtn = h('button.mw-icon-btn.mw-modal-close', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => {
    sfx.play('click');
    close();
  } }, '✕');
  const dialog = h('div.mw-modal.mw-panel.mw-picker-modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, class: browse ? 'is-browse' : '' },
    h('div.mw-modal-head',
      h('h2.mw-h2', title),
      h('p.mw-modal-sub', browse ? 'Select a pantheon to inspect its gods, powers, and roster.' : 'Hover to preview · Click any pantheon to select.'),
      closeBtn,
    ),
    h('div.mw-modal-body.mw-picker-split', grid, detail),
  );
  const overlay = h('div.mw-overlay', { onclick: (e) => {
    if (e.target === overlay) close();
  } }, dialog);
  host.appendChild(overlay);
  document.addEventListener('keydown', onKey, true);
  const sel = tileMap.get(focusedId) || grid.firstElementChild;
  requestAnimationFrame(() => {
    if (closed) return;
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
    (sel || closeBtn)?.focus({ preventScroll: true });
  });
  return { close, el: overlay };
}
