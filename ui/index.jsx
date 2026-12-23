// VD0 shared React + Tailwind components, built into public/ui/vd-ui.js (one file, no framework on the page).
// Pages stay plain HTML: they either mount a component (VDUI.mount) or leave a placeholder that hydrate() fills.
//   <div data-vd="cost" data-label="Cost for this clip" data-value="≈ 12 cr" data-state="estimate"></div>
// Without this script the placeholder's own plain HTML shows, so nothing breaks if it fails to load.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from './components/Button.jsx';
import { Card } from './components/Card.jsx';
import { Badge } from './components/Badge.jsx';
import { CostStrip } from './components/CostStrip.jsx';
import { Toaster, toast } from './components/Toaster.jsx';

const roots = new Map(); // element -> root
const sweep = () => { for (const [el, r] of roots) if (!el.isConnected) { r.unmount(); roots.delete(el); } };
const mount = (el, Comp, props) => {
  let r = roots.get(el);
  if (!r) { r = createRoot(el); roots.set(el, r); }
  r.render(createElement(Comp, props));
  return r;
};
const FROM_DATA = {
  cost: (d) => [CostStrip, { label: d.label, value: d.value, note: d.note, state: d.state }],
  badge: (d, el) => [Badge, { tone: d.tone, children: el.textContent }],
};
const hydrate = (scope = document) => {
  sweep();
  scope.querySelectorAll('[data-vd]').forEach((el) => {
    const make = FROM_DATA[el.dataset.vd];
    if (!make || roots.has(el)) return;
    const [C, p] = make(el.dataset, el);
    el.className = '';
    el.textContent = '';
    mount(el, C, p);
  });
};

// one toast stack per page; takes over the page's toast() so every existing call uses it
const host = document.createElement('div');
host.id = 'vdui-toasts';
document.body.append(host);
mount(host, Toaster, {});
window.toast = toast;

window.VDUI = { Button, Card, Badge, CostStrip, toast, mount, hydrate, h: createElement };
hydrate();
