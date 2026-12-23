import { useEffect, useState } from 'react';
import { cx } from './cx.js';
// Toasts: bottom-right on desktop, above the tab bar on a phone. Errors stay 12 s, others 5 s; each can be closed.
// They fade in once (skipped for reduced motion) and never move on their own after that.
let push = () => {};
let seq = 0;
export const toast = (msg, type) => push({ id: ++seq, msg: String(msg ?? ''), type: type === 'err' ? 'err' : type === 'ok' ? 'ok' : 'info' });
const TONE = { err: 'tw-border-alert/50', ok: 'tw-border-ok/50', info: 'tw-border-line-strong' };
const DOT = { err: 'tw-bg-alert', ok: 'tw-bg-ok', info: 'tw-bg-primary' };
export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    push = (t) => {
      if (!t.msg) return;
      setItems((xs) => [...xs.filter((x) => x.msg !== t.msg).slice(-2), t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.type === 'err' ? 12000 : 5000);
    };
    return () => { push = () => {}; };
  }, []);
  const close = (id) => setItems((xs) => xs.filter((x) => x.id !== id));
  return (
    <div aria-live="polite" role="status"
      className="tw-fixed tw-z-[1000] tw-right-4 tw-left-4 min-[901px]:tw-left-auto tw-flex tw-flex-col tw-items-stretch min-[901px]:tw-items-end tw-gap-2 tw-pointer-events-none"
      style={{ bottom: 'calc(var(--vdui-bottom, 16px) + env(safe-area-inset-bottom, 0px))' }}>
      {items.map((t) => (
        <div key={t.id}
          className={cx('tw-pointer-events-auto tw-flex tw-items-start tw-gap-3 tw-max-w-[420px] tw-w-full min-[901px]:tw-w-auto tw-px-4 tw-py-3 tw-rounded-md tw-border tw-bg-panel tw-shadow-3 tw-text-text tw-font-text tw-text-sm motion-safe:tw-animate-[vdui-in_.18s_ease-out]', TONE[t.type])}>
          <span aria-hidden="true" className={cx('tw-mt-[7px] tw-w-2 tw-h-2 tw-rounded-pill tw-shrink-0', DOT[t.type])} />
          <span className="tw-flex-1 tw-break-words">{t.msg}</span>
          <button type="button" aria-label="Close" onClick={() => close(t.id)}
            className="tw-shrink-0 tw-w-7 tw-h-7 tw--mr-2 tw--my-1 tw-rounded-sm tw-border-0 tw-bg-transparent tw-text-mute hover:tw-text-text tw-cursor-pointer tw-text-lg tw-leading-none">×</button>
        </div>
      ))}
    </div>
  );
}
