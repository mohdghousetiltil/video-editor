// Tailwind for VD0's React components. Every colour, font, corner and shadow points at tokens.css,
// so Tailwind and the plain pages always look the same. The reset (preflight) is off and every class
// starts with "tw-", so nothing here can change the existing pages.
module.exports = {
  prefix: 'tw-',
  corePlugins: { preflight: false },
  content: [__dirname + '/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--c-bg)', deep: 'var(--c-bg-deep)', panel: 'var(--c-panel)', raised: 'var(--c-raised)',
        line: 'var(--c-line)', 'line-strong': 'var(--c-line-strong)',
        text: 'var(--c-text)', mute: 'var(--c-mute)', ink: 'var(--c-ink)',
        primary: 'var(--c-primary)', 'primary-soft': 'var(--c-primary-soft)',
        ai: 'var(--c-ai)', highlight: 'var(--c-highlight)', ok: 'var(--c-ok)', alert: 'var(--c-alert)',
      },
      fontFamily: { title: 'var(--f-title)', ui: 'var(--f-ui)', text: 'var(--f-text)', mono: 'var(--f-mono)' },
      borderRadius: { sm: 'var(--r-sm)', md: 'var(--r-md)', lg: 'var(--r-lg)', pill: 'var(--r-pill)' },
      boxShadow: { 1: 'var(--e-1)', 2: 'var(--e-2)', 3: 'var(--e-3)', focus: 'var(--focus)' },
      transitionDuration: { fast: '150ms', base: '220ms' },
    },
  },
};
