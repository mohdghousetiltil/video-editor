// The one dice of the app: the die stays still and its dots change while it rolls, then it lands on a new face. Only on a tap.
// markup() draws it; start(button) and stop(button) roll it.
window.dice = (() => {
  const POS = [[8, 8], [16, 8], [8, 12], [12, 12], [16, 12], [8, 16], [16, 16]];
  const FACES = [[3], [0, 6], [0, 3, 6], [0, 1, 5, 6], [0, 1, 3, 5, 6], [0, 1, 2, 4, 5, 6]];
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const show = (btn, f) => { btn.querySelectorAll('.die circle').forEach((c, i) => { c.style.opacity = FACES[f].includes(i) ? 1 : 0; }); btn.dataset.face = f; };
  const pick = (btn) => { let f; do { f = Math.floor(Math.random() * 6); } while (f === +btn.dataset.face); return f; };
  return {
    markup: () => `<svg class="ic die" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/>${POS.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="1.5" fill="currentColor" style="opacity:${FACES[4].includes(i) ? 1 : 0}"/>`).join('')}</svg>`,
    start(btn) { clearInterval(btn.__dt); btn.classList.remove('landed'); btn.classList.add('rolling'); if (!calm()) btn.__dt = setInterval(() => show(btn, pick(btn)), 90); },
    stop(btn) { clearInterval(btn.__dt); show(btn, pick(btn)); btn.classList.remove('rolling'); if (!calm()) { btn.classList.add('landed'); setTimeout(() => btn.classList.remove('landed'), 320); } },
  };
})();
