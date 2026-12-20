// While a video is being made, the button you pressed says what is happening, with moving dots, instead of a line somewhere else.
// The pages keep writing their status where they always did. This file reads it, shows it on the button (data-live, drawn by CSS,
// so the button's own content is never touched) and hides the original from view (screen readers still hear it).
(function () {
  const css = document.createElement('style');
  css.textContent = `
  html body button[data-live]{font-size:0 !important;opacity:1 !important;cursor:progress !important;display:inline-flex !important;align-items:center;justify-content:center;gap:0 !important;filter:none !important}
  html body button[data-live]>*{display:none !important}
  html body button[data-live]::before{all:unset !important;content:attr(data-live) !important;font:600 15px/1.3 var(--face,Jost),sans-serif !important;white-space:normal !important;text-align:center !important;font-variant-numeric:tabular-nums}
  html body button[data-live]::after{all:unset !important;content:"";flex:none !important;width:1.1em !important;font:600 15px/1.3 var(--face,Jost),sans-serif !important;text-align:left !important;animation:liveDots 1.2s steps(1,end) infinite !important}
  @keyframes liveDots{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}
  html body button[data-live]{transition:none !important}
  @media (prefers-reduced-motion:reduce){html body button[data-live]::after{content:"..." !important;animation:none !important}}
  html body .live-src{position:absolute !important;width:1px !important;height:1px !important;min-height:0 !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;clip-path:inset(50%) !important}
  html body .make button[data-live]{grid-column:1/-1 !important;flex:1 1 100% !important;min-height:48px}
  html body button.live-standin{width:100%;margin-top:10px}`;
  document.head.append(css);

  const BAD = /fail|stopped|stopping|couldn|not finished|wasn|not generated|no longer|error/i;
  const tidy = (t) => {
    t = String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[a-z…])\.? (?=You can |The film is )/)[0].split(/\. /)[0];
    return t.replace(/ · usually [^·]*/, '').replace(/ elapsed/, '').replace(/ on the server/, '').replace(/…(?=\s*\S)/g, ' ·').replace(/[….\s]+$/, '').replace(/\s+/g, ' ').slice(0, 70);
  };
  const said = (root, sel) => { const e = root.querySelector(sel); return e ? e.textContent.trim() : ''; };
  const stage = (box) => ({ from: () => [...document.querySelectorAll(box + ' .prog')], text: (all) => { // one clip says its stage; several say how many are ready
    const left = all.length, total = document.querySelectorAll(box + ' .vcell').length; return total > 1 ? `Making your videos · ${total - left}/${total} ready` : said(all[0], '.meta'); } });
  const RULES = [
    { btn: ['#g3Accept', '#g3Render', '#g3Auto'], keep: () => !!document.querySelector('#g3AutoLog .g3-prog'), /* its picture cards stay in view under the button */ from: () => [...document.querySelectorAll('#g3AutoLog')].filter((e) => e.textContent.trim()), text: ([e]) => e.querySelector('.g3-prog') ? e.querySelector('.g3-prog').dataset.now || said(e, '.g3-prog-top b') : e.textContent },
    { btn: ['#auto'], from: () => [...document.querySelectorAll('#dirNote:not([hidden])')].filter((e) => /…$/.test(e.textContent.trim())), text: ([e]) => e.textContent },
    { btn: ['#gen'], lead: '#gen', also: ['#auto'], from: () => [...document.querySelectorAll('#final')].filter((e) => e.textContent.trim() && !e.querySelector('video,button,a')), text: ([e]) => e.textContent },
    { btn: ['#go', '#rsGo'], from: () => [...document.querySelectorAll('#progPanel:not(.hidden)')], text: ([e]) => said(e, '#step').replace(/…$/, '') + ' · ' + said(e, '#pct') },
    { btn: ['#go'], ...stage('#stage') }, { btn: ['#mGo'], ...stage('#mStage') }, { btn: ['#swGo'], ...stage('#swStage') }, { btn: ['#animGo'], ...stage('#animStage') },
    { btn: ['#pGo'], keep: true, from: () => [...document.querySelectorAll('#pResults')].filter((e) => e.children.length), text: ([e]) => `Making poses · ${e.querySelectorAll('video').length}/${e.children.length} ready` },
    { btn: ['#make'], from: () => [...document.querySelectorAll('#out')].filter((e) => e.querySelector('.prog')), text: ([e]) => bar(e) },
    { btn: ['#inkMake'], from: () => [...document.querySelectorAll('#inkOut')].filter((e) => e.querySelector('.prog')), text: ([e]) => bar(e) },
  ];
  const bar = (e) => { const i = e.querySelector('.prog i'), p = i ? parseInt(i.style.width, 10) : 0; return said(e, '.meta').replace(/…$/, '') + (p ? ' · ' + p + '%' : ''); };
  // the old words are sized to nothing from the element itself, so no page style can bring them back over the status
  const put = (b, t) => { if (!b.hasAttribute('data-live')) b.style.setProperty('font-size', '0', 'important'); if (b.getAttribute('data-live') !== t) b.setAttribute('data-live', t); };
  const clear = (b) => { b.removeAttribute('data-live'); b.style.removeProperty('font-size'); };

  function sync() {
    const live = new Map(), hide = new Set();
    for (const r of RULES) {
      const seen = (s) => { const x = document.querySelector(s); return x && x.offsetParent ? x : null; };
      const b = r.btn.map(seen).find((x) => x && x.disabled && !live.has(x)), lead = r.lead && document.querySelector(r.lead); // lead: the button that is switched off for as long as the work runs, seen or not
      const on = [b, ...(lead && lead.disabled ? (r.also || []).map(seen) : [])].filter(Boolean); if (!on.length) continue;
      const src = r.from(); if (!src.length) continue;
      const raw = r.text(src); if (!raw || BAD.test(raw)) continue;
      on.forEach((x) => live.set(x, tidy(raw))); if (!(typeof r.keep === 'function' ? r.keep() : r.keep)) src.forEach((e) => { hide.add(e); const t = e.previousElementSibling; if (t && t.matches('.mk-track')) hide.add(t); });
    }
    // Core's chat cards have no button while they work: the status line becomes one
    document.querySelectorAll('[data-expstep],.swapv .st[role=status]').forEach((m) => {
      if (BAD.test(m.textContent)) return; let b = m.nextElementSibling;
      if (!b || !b.matches('.live-standin')) { b = document.createElement('button'); b.type = 'button'; b.disabled = true; b.className = 'btn primary live-standin'; m.after(b); }
      live.set(b, tidy(m.textContent)); hide.add(m);
    });
    // a film panel that takes its button away while it works gets one back, in the same place
    document.querySelectorAll('.xp-prog').forEach((p) => {
      const m = p.nextElementSibling && p.nextElementSibling.matches('.meta') ? p.nextElementSibling : null; if (!m || BAD.test(m.textContent)) return;
      let b = m.nextElementSibling; if (!b || !b.matches('.live-standin')) { b = document.createElement('button'); b.type = 'button'; b.disabled = true; b.className = 'btn primary live-standin'; m.after(b); }
      const pc = parseInt((p.firstElementChild || p).style.width, 10); live.set(b, tidy(m.textContent) + (pc ? ' · ' + pc + '%' : '')); hide.add(p); hide.add(m);
    });
    // any other button that is busy with a plain "Writing…" gets the moving dots too
    document.querySelectorAll('button:disabled').forEach((b) => { if (live.has(b) || b.querySelector('.wdots')) return; const t = b.textContent.trim(); if (/…$/.test(t) && t.length < 60) live.set(b, tidy(t)); });
    document.querySelectorAll('button[data-live]').forEach((b) => { if (!live.has(b)) clear(b); });
    live.forEach((t, b) => put(b, t));
    document.querySelectorAll('.live-src').forEach((e) => { if (!hide.has(e)) e.classList.remove('live-src'); });
    hide.forEach((e) => { if (!e.classList.contains('live-src')) e.classList.add('live-src'); });
  }
  // a button that is showing live status takes no second press
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('button[data-live]')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  const start = () => { sync(); new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'class'] }); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();
