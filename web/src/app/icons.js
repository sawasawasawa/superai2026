// Relevnt icon set, ported from the design handoff (buaya-shared.jsx BIc) to
// string-returning functions for the vanilla product app. Line style, currentColor.

function svg(inner, o = {}) {
  const w = o.w ?? 22, h = o.h ?? 22, vb = o.vb ?? '0 0 24 24', fill = o.fill ?? 'none';
  const style = o.style ? ` style="${o.style}"` : '';
  const cls = o.cls ? ` class="${o.cls}"` : '';
  return `<svg width="${w}" height="${h}" viewBox="${vb}" fill="${fill}"${cls}${style}>${inner}</svg>`;
}

export const Ic = {
  mic: (o = {}) => svg('<rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" stroke-width="1.7"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', o),
  doc: (o = {}) => svg('<path d="M6 3.5h7l5 5V20a.5.5 0 01-.5.5h-11A.5.5 0 016 20V4a.5.5 0 01.5-.5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13 3.5V8.5H18M9 13h6M9 16.5h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', o),
  kb: (o = {}) => svg('<path d="M5 5.5A1.5 1.5 0 016.5 4H10a1.5 1.5 0 011.5 1.5V20M19 5.5A1.5 1.5 0 0017.5 4H14a1.5 1.5 0 00-1.5 1.5V20" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M4 20h16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', o),
  link: (o = {}) => svg('<path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1.5 1.5M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1.5-1.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>', { w: 12, h: 12, ...o }),
  spark: (o = {}) => svg('<path d="M12 2l1.6 6.4L20 10l-6.4 1.6L12 18l-1.6-6.4L4 10l6.4-1.6z"/>', { w: 13, h: 13, fill: 'currentColor', ...o }),
  check: (o = {}) => svg('<path d="M5 13l4 4L19 6" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>', { w: 11, h: 11, ...o }),
  arrow: (o = {}) => svg('<path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', { w: 16, h: 16, ...o }),
  search: (o = {}) => svg('<circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', { w: 16, h: 16, ...o }),
  grip: (o = {}) => svg('<circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>', { w: 14, h: 14, fill: 'currentColor', ...o }),
  plus: (o = {}) => svg('<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>', { w: 12, h: 12, ...o }),
  chevron: (o = {}) => svg('<path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', { w: 14, h: 14, ...o }),
  copy: (o = {}) => svg('<rect x="9" y="9" width="11" height="11" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M5 15H4a.9.9 0 01-1-1V4a.9.9 0 011-1h10a.9.9 0 011 1v1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', { w: 16, h: 16, ...o }),
  send: (o = {}) => svg('<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-8-8-4L21 3z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', { w: 16, h: 16, ...o }),
  edit: (o = {}) => svg('<path d="M14 5l5 5M4 20l1-4L16 5l3 3L8 19l-4 1z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', { w: 14, h: 14, ...o }),
  shield: (o = {}) => svg('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', { w: 13, h: 13, ...o }),
  alert: (o = {}) => svg('<path d="M12 4l9 16H3L12 4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v4M12 17.5v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', o),
  inbox: (o = {}) => svg('<path d="M3 13l3-8h12l3 8v6a.9.9 0 01-1 1H4a.9.9 0 01-1-1v-6z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 13h5l1.5 3h5L16 13h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>', { w: 26, h: 26, ...o }),
  retry: (o = {}) => svg('<path d="M3.5 9A8 8 0 1112 20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 4v5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>', { w: 16, h: 16, ...o }),
  user: (o = {}) => svg('<circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="1.7"/><path d="M4 21a8 8 0 0116 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', o),
};

// Bottom tab bar with a central Record button (data collection is the core action).
// Layout: Wall . Live . (REC) . Prep . You. `recording` makes the center button red+pulsing.
export function tabBar(active, recording = false) {
  const tab = (id, label, ico) => `
    <div class="tab${active === id ? ' active' : ''}" data-nav="${id}">
      <span class="tab-ico">${ico({})}</span>
      <span class="tab-label">${label}</span>
    </div>`;
  return `<div class="tabbar tabbar--rec">
    ${tab('wall', 'Wall', Ic.kb)}
    ${tab('live', 'Live', Ic.spark)}
    <button class="tab-rec${active === 'record' ? ' active' : ''}${recording ? ' is-recording' : ''}" data-nav="record" aria-label="Record">
      <span class="tab-rec-ico">${Ic.mic({ w: 26, h: 26 })}</span>
    </button>
    ${tab('prep', 'Prep', Ic.doc)}
    ${tab('you', 'You', Ic.user)}
  </div>`;
}

// App bar: relevnt wordmark (top-left) + an optional uppercase kicker + a big descriptive title,
// mirroring the deck's ph-head. Right slot: opts.meta (mono caption) > opts.right > the user id chip.
export function appBar(title, opts = {}) {
  const right = opts.meta
    ? `<div class="appbar-meta">${opts.meta}</div>`
    : opts.right
      ? opts.right
      : `<div class="appbar-id"><span class="id-avatar">${(opts.id || 'K')[0].toUpperCase()}</span>${opts.id || 'kuan'}</div>`;
  const kick = opts.kick
    ? `<div class="appbar-kick">${opts.back ? '<span class="appbar-back">‹</span>' : ''}${opts.kick}</div>`
    : '';
  return `<div class="appbar"><div class="appbar-l"><span class="appbar-logo">relevnt</span>${kick}<div class="appbar-title">${title}</div></div>${right}</div>`;
}

// Honesty / consent microcopy. Disabled per user request (removed from the UI).
// Kept as a no-op so the call sites stay intact and it can be re-enabled later.
export function honesty(_kind = 'research', _style = '') {
  return '';
}
