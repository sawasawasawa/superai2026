// Relevnt icon set + shell helpers for the design-language screens
// (ph-* classes from relevnt.css). Line style icons, currentColor.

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
  plus: (o = {}) => svg('<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>', { w: 12, h: 12, ...o }),
  chevron: (o = {}) => svg('<path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', { w: 14, h: 14, ...o }),
  copy: (o = {}) => svg('<rect x="9" y="9" width="11" height="11" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M5 15H4a.9.9 0 01-1-1V4a.9.9 0 011-1h10a.9.9 0 011 1v1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', { w: 16, h: 16, ...o }),
  send: (o = {}) => svg('<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-8-8-4L21 3z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', { w: 16, h: 16, ...o }),
  alert: (o = {}) => svg('<path d="M12 4l9 16H3L12 4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v4M12 17.5v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', o),
  retry: (o = {}) => svg('<path d="M3.5 9A8 8 0 1112 20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 4v5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>', { w: 16, h: 16, ...o }),
  user: (o = {}) => svg('<circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="1.7"/><path d="M4 21a8 8 0 0116 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', o),
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Design-language screen header: kick line + big title, optional back chevron
// (navigates via data-nav) and a right-aligned mono meta slot (raw HTML allowed).
export function phHead({ kick = '', title = '', meta = '', back = '' } = {}) {
  return `<div class="ph-head">
    <div class="ph-head-l">
      ${back ? `<span class="ph-back" data-nav="${esc(back)}">&#8249;</span>` : ''}
      <div>
        <div class="ph-kick">${esc(kick)}</div>
        <div class="ph-title">${esc(title)}</div>
      </div>
    </div>
    ${meta ? `<div class="ph-meta">${meta}</div>` : ''}
  </div>`;
}

// Bottom tab bar with a central Record button (data collection is the core action).
// Layout: Wall . Live . (REC) . Prep . You. `recording` makes the center button red+pulsing.
export function tabBar(active, recording = false) {
  const tab = (id, label, ico) => `
    <div class="tab${active === id ? ' active' : ''}" data-nav="${id}">
      <span class="tab-ico">${ico({ w: 20, h: 20 })}</span>
      <span class="tab-label">${label}</span>
    </div>`;
  return `<div class="tabbar">
    ${tab('wall', 'Wall', Ic.kb)}
    ${tab('live', 'Live', Ic.spark)}
    <button class="tab-rec${active === 'record' ? ' active' : ''}${recording ? ' is-recording' : ''}" data-nav="record" aria-label="Record">
      ${Ic.mic({ w: 24, h: 24 })}
    </button>
    ${tab('prep', 'Prep', Ic.doc)}
    ${tab('you', 'You', Ic.user)}
  </div>`;
}

// Honesty / consent microcopy. Disabled per user request (removed from the UI).
// Kept as a no-op so the call sites stay intact and it can be re-enabled later.
export function honesty(_kind = 'research', _style = '') {
  return '';
}
