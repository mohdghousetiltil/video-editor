import { cx } from './cx.js';
// The panel look from components.css, as a component.
export function Card({ title, aside, className, children }) {
  return (
    <section className={cx('tw-bg-panel tw-border tw-border-line tw-rounded-md tw-shadow-2 tw-p-4', className)}>
      {(title || aside) && (
        <header className="tw-flex tw-items-center tw-justify-between tw-gap-3 tw-mb-3">
          {title && <h3 className="tw-m-0 tw-font-title tw-text-[11px] tw-font-bold tw-uppercase tw-tracking-[.06em] tw-text-text">{title}</h3>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}
