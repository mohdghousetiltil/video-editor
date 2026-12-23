import { cx } from './cx.js';
// One button colour for the whole app (cyan). "primary" is the main action; "plain" sits beside it.
// Motion only on press: a small push-in, nothing idle.
export function Button({ variant = 'plain', busy = false, icon = null, className, children, ...rest }) {
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      disabled={busy || rest.disabled}
      className={cx(
        'tw-inline-flex tw-items-center tw-justify-center tw-gap-2 tw-min-h-[40px] tw-px-4 tw-rounded-md tw-border tw-font-ui tw-text-sm tw-font-semibold tw-cursor-pointer',
        'tw-transition-[background-color,border-color,transform] tw-duration-fast active:tw-scale-[.97] focus-visible:tw-outline-none focus-visible:tw-shadow-focus',
        'disabled:tw-opacity-45 disabled:tw-cursor-not-allowed disabled:active:tw-scale-100',
        variant === 'primary'
          ? 'tw-bg-primary tw-border-primary tw-text-ink hover:tw-bg-primary-soft'
          : 'tw-bg-raised tw-border-line-strong tw-text-text hover:tw-border-primary',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
