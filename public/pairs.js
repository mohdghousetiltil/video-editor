// Phones: buttons and short fields sit two in a row. An odd one out at the end takes the whole row:
//   even  [ a ][ b ]      odd  [ a ][ b ]
//         [ c ][ d ]           [    c    ]
// Rows made only of icon buttons, tabs and layouts with their own fixed shape are left alone.
(function () {
  const ON = 'html body .pair2.pair2.pair2:not([hidden]):not(.hidden):not([style*="display:none"]):not([style*="display: none"])';
  const css = document.createElement('style');
  css.textContent = `@media(max-width:700px){
  ${ON}{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr)) !important;gap:10px !important;align-items:stretch !important}
  ${ON}>*{grid-column:1/-1}
  ${ON}>.btn{grid-column:auto;width:100% !important;max-width:none !important;min-width:0 !important;margin:0 !important;white-space:normal !important;text-align:center !important;justify-content:center !important;overflow-wrap:anywhere}
  html body .pair-full.pair-full.pair-full,${ON}>.btn.pair-full,${ON}>.btn[data-live]{grid-column:1/-1 !important}}`;
  document.head.append(css);
  const OWN = '.split,.ac,.seg,.vtabs,.tabbar,.modebar,.stagenav,.namerow,.runbar,.guest-bar,.cont-bar,.sidebar,.sb-nav,nav,[role=tablist],[role=radiogroup]';
  const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).position !== 'absolute';
  const mark = (e, c, on) => { if (e.classList.contains(c) !== on) e.classList.toggle(c, on); };

  function buttons(box) {
    const kids = [...box.children].filter(seen), b = kids.filter((k) => k.matches('.btn'));
    const d = getComputedStyle(box).display, fits = (b.length > 1 || (b.length === 1 && kids.length === 1 && box.matches('.row,.actions'))) && (box.matches('.pair2') || /flex/.test(d)) && !box.closest(OWN) &&
      b.every((x) => x.textContent.trim().length > 1 || x.hasAttribute('data-live')) && !kids.some((k) => !k.matches('.btn') && (k.matches('button,input,select,textarea,label,img,video') || k.querySelector('input,select,textarea,button,video')));
    mark(box, 'pair2', fits);
    let wait = null;
    if (fits) b.forEach((x) => { wait = wait || x.hasAttribute('data-live') ? null : x; });
    b.forEach((x) => mark(x, 'pair-full', x === wait));
  }
  function fields(box) {
    const kids = [...box.children].filter(seen), full = new Set(), c = getComputedStyle(box);
    const done = () => kids.forEach((k) => mark(k, 'pair-full', full.has(k))); // each class is set once, and only when it changes, so nothing goes round in circles
    if (c.display !== 'grid' || c.gridTemplateColumns.split(' ').length !== 2) return done();
    const w = box.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); let wait = null;
    const alone = () => { if (wait && wait.matches('label,.btn,.field')) full.add(wait); wait = null; };
    const wide = kids.map((k) => !k.classList.contains('pair-full') && k.getBoundingClientRect().width > w * .75);
    kids.forEach((k, i) => { if (wide[i]) alone(); else wait = wait ? null : k; }); alone(); done();
  }
  let seer, due = 0;
  function sync() {
    due = 0;
    if (innerWidth <= 700) {
      new Set([...document.querySelectorAll('.btn')].map((x) => x.parentElement)).forEach((p) => { if (seen(p)) buttons(p); });
      document.querySelectorAll('.grid,.quick').forEach((g) => { if (seen(g) && !g.matches('.pair2')) fields(g); });
    }
    if (seer) seer.takeRecords(); // our own class changes are not news
  }
  const soon = () => { if (!due) due = setTimeout(sync, 40); };
  const start = () => { seer = new MutationObserver(soon); seer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'style', 'data-live'] }); sync(); addEventListener('resize', soon); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();
