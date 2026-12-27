import { fileURLToPath, URL } from 'node:url';
import type { Config } from 'tailwindcss';

const root = fileURLToPath(new URL('.', import.meta.url));

const config: Config = {
  darkMode: 'class',
  content: [`${root}app/**/*.{ts,tsx}`, `${root}src/**/*.{ts,tsx}`],
  theme: {
    extend: {
      colors: {
        // Brand Monogram & Dark Slate Backing (Clean Blue — zero purple/indigo cast)
        'brand-yn-blue': '#0B63CE',
        'brand-yn-blue-hover': '#0952AD',
        'brand-yn-red': '#F00A14',
        primary: '#0F172A',
        'on-primary': '#FFFFFF',
        'primary-soft': '#1E293B',

        // Controlled Primary Action (Clean Operational Blue)
        accent: '#0B63CE',
        'accent-hover': '#0952AD',
        'on-accent': '#FFFFFF',
        'accent-bg': '#EBF3FC',
        'on-accent-bg': '#0952AD',

        // Role-Aware App Surfaces & Cards
        'surface-logo': '#FFFFFF',
        'surface-admin': '#F4F7FB',
        'surface-user': '#F9F8F6',
        surface: '#F4F7FB',
        'on-surface': '#162032',
        'surface-card': '#FFFFFF',
        'on-surface-card': '#162032',
        'surface-muted': '#EDF2F8',
        'on-surface-muted': '#5B677A',

        // Borders, Table Rows & Disabled States
        border: '#DCE3EC',
        'table-border': '#E6ECF2',
        'table-hover': '#EDF2F8',
        outline: '#5B677A',
        'disabled-bg': '#DCE3EC',
        'disabled-text': '#475569',

        // Semantic Attendance & Verification Statuses
        success: '#1E7E5A',
        'on-success': '#FFFFFF',
        'success-bg': '#E6F3EE',
        'on-success-bg': '#165E43',
        warning: '#B87A14',
        'on-warning': '#FFFFFF',
        'warning-bg': '#FBF3E4',
        'on-warning-bg': '#8A5A08',
        error: '#D92638',
        'on-error': '#FFFFFF',
        'error-bg': '#FCEBEC',
        'on-error-bg': '#A61B29',
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
        full: '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '12px',
        'gutter-lg': '16px',
        'gutter-xl': '24px',
        section: '32px',
        'page-margin': '16px',
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'sans-serif'],
        headline: ['"Plus Jakarta Sans"', 'sans-serif'],
        title: ['"Plus Jakarta Sans"', 'sans-serif'],
        body: ['"Plus Jakarta Sans"', 'sans-serif'],
        label: ['"Plus Jakarta Sans"', 'sans-serif'],
        mono: ['"Spline Sans Mono"', 'monospace'],
      },
      fontSize: {
        'display-lg': ['36px', { lineHeight: '44px', letterSpacing: '-0.75px', fontWeight: '700' }],
        'display-lg-mobile': ['28px', { lineHeight: '34px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'headline-lg': ['24px', { lineHeight: '32px', letterSpacing: '-0.4px', fontWeight: '700' }],
        'headline-lg-mobile': ['20px', { lineHeight: '28px', letterSpacing: '-0.25px', fontWeight: '700' }],
        'title-lg': ['18px', { lineHeight: '26px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'title-md': ['16px', { lineHeight: '24px', letterSpacing: '-0.1px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.1px', fontWeight: '600' }],
        'label-sm': ['11px', { lineHeight: '14px', letterSpacing: '0.2px', fontWeight: '500' }],
        'mono-sm': ['12px', { lineHeight: '16px', letterSpacing: '0px', fontWeight: '500' }],
      },
      transitionDuration: {
        'state-change': '120ms',
        'surface-enter': '200ms',
      },
      transitionDelay: {
        'state-change': '0ms',
        'surface-enter': '0ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
