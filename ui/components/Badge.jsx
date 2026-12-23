import { cx } from './cx.js';
// Small status pill. Colour follows the palette roles; text always says the state too (never colour alone).
const TONES = {
  neutral: 'tw-text-mute tw-border-line-strong',
  ok: 'tw-text-ok tw-border-ok/40',
  highlight: 'tw-text-highlight tw-border-highlight/40',
  alert: 'tw-text-alert tw-border-alert/40',
  ai: 'tw-text-ai tw-border-ai/40',
};
export function Badge({ tone = 'neutral', className, children }) {
  return (
    <span className={cx('tw-inline-flex tw-items-center tw-gap-1 tw-px-2 tw-py-[2px] tw-rounded-pill tw-border tw-bg-[var(--c-fill-04)] tw-font-ui tw-text-xs tw-font-semibold tw-whitespace-nowrap', TONES[tone] || TONES.neutral, className)}>
      {children}
    </span>
  );
}
