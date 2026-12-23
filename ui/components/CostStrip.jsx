import { cx } from './cx.js';
import { Badge } from './Badge.jsx';
// The "what this costs" line: a label, the amount and a state badge. state: estimate | ready | blocked | none
const STATE = { estimate: ['highlight', 'Estimate'], ready: ['ok', 'Ready'], blocked: ['alert', 'Blocked'] };
export function CostStrip({ label = 'Cost', value, note, state = 'none', className }) {
  const s = STATE[state];
  return (
    <div className={cx('tw-flex tw-flex-wrap tw-items-center tw-gap-x-3 tw-gap-y-1 tw-px-4 tw-py-3 tw-rounded-md tw-border tw-border-line tw-bg-[var(--c-fill-02)]', className)}>
      <span className="tw-font-ui tw-text-sm tw-text-mute">{label}</span>
      {s && <Badge tone={s[0]}>{s[1]}</Badge>}
      <b className={cx('tw-ml-auto tw-font-ui tw-tabular-nums', s ? 'tw-text-lg tw-font-bold tw-text-text' : 'tw-text-sm tw-font-medium tw-text-mute')}>{value}</b>
      {note && <span className="tw-basis-full tw-font-text tw-text-xs tw-text-mute">{note}</span>}
    </div>
  );
}
