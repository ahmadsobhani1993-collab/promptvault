import type { Config } from 'tailwindcss'
import typography from '@tailwindcss/typography'

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        base: 'var(--bg)',
        elevated: '#15120F',
        surface: '#171411',
        'surface-hover': '#201C16',
        line: { DEFAULT: 'var(--line)', subtle: 'rgba(239, 232, 218, 0.06)', strong: 'rgba(239, 232, 218, 0.16)' },
        ink: { DEFAULT: 'var(--ink)', muted: 'var(--muted)', faint: 'var(--muted)', inverse: '#15110B' },
        gold: { DEFAULT: 'rgb(var(--bronze-rgb) / <alpha-value>)', bright: '#C7AD7C', deep: '#8B7147', soft: 'var(--bronze-soft)' },
        success: '#3DD68C',
        warning: '#F5B84D',
        danger: '#F0564A',
        info: '#6AA7FF',
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        display: ['var(--font-sora)', 'var(--font-inter)', 'sans-serif'],
        mono: ['var(--font-jetbrains)', 'monospace'],
      },
      borderRadius: { xl: '14px', '2xl': '18px', '3xl': '26px' },
      boxShadow: {
        card: 'inset 0 1px 0 rgba(255,255,255,0.03), 0 0 0 1px rgba(239,232,218,0.08)',
        'card-hover': '0 0 0 1px rgba(239,232,218,0.16)',
        'gold-glow': '0 0 20px rgba(184, 151, 90, 0.10)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(10px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        'fade-in': 'fade-in 280ms ease-out both',
        'slide-up': 'slide-up 340ms ease-out both',
      },
      typography: {
        gold: {
          css: {
            '--tw-prose-body': 'var(--ink)',
            '--tw-prose-headings': 'var(--bronze-text)',
            '--tw-prose-links': 'var(--bronze-text)',
            '--tw-prose-bold': 'var(--ink)',
            '--tw-prose-counters': 'var(--muted)',
            '--tw-prose-bullets': 'var(--bronze)',
            '--tw-prose-quotes': 'var(--ink)',
            '--tw-prose-quote-borders': 'var(--bronze-soft)',
            '--tw-prose-code': 'var(--bronze)',
            '--tw-prose-hr': 'var(--line)',
          },
        },
      },
    },
  },
  plugins: [typography],
}

export default config
