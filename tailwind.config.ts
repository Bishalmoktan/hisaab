import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic':
          'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
      borderRadius: {
        sm: '6px',
        DEFAULT: '8px',
        md: '10px',
        lg: '12px',
        full: '9999px',
      },
      fontFamily: {
        display: ['var(--font-outfit)', 'sans-serif'],
        headline: ['var(--font-outfit)', 'sans-serif'],
        title: ['var(--font-dm-sans)', 'sans-serif'],
        body: ['var(--font-dm-sans)', 'sans-serif'],
        label: ['var(--font-dm-sans)', 'sans-serif'],
        mono: ['var(--font-ibm-plex-mono)', 'monospace'],
      },
      colors: {
        primary: {
          DEFAULT: '#903F00',
          foreground: '#FFFFFF',
        },
        'on-primary': '#FFFFFF',
        'primary-container': '#FFEDE5',
        'on-primary-container': '#532200',
        secondary: {
          DEFAULT: '#456818',
          foreground: '#FFFFFF',
        },
        'on-secondary': '#FFFFFF',
        'secondary-container': '#EAF5DB',
        'on-secondary-container': '#1E3700',
        tertiary: '#005998',
        'on-tertiary': '#FFFFFF',
        'tertiary-container': '#EAF1FF',
        'on-tertiary-container': '#003259',
        error: '#BA1A1A',
        'on-error': '#FFFFFF',
        'error-container': '#FFEDEA',
        'on-error-container': '#93000A',
        warning: '#9A4A00',
        'on-warning': '#FFFFFF',
        'warning-container': '#FFF3E0',
        'on-warning-container': '#532200',
        background: '#FBF9F5',
        foreground: '#1B1C1A',
        'on-background': '#1B1C1A',
        surface: '#FBF9F5',
        'surface-container-lowest': '#FFFFFF',
        'surface-container-low': '#F5F3EF',
        'surface-container': '#EFEEEA',
        'surface-container-high': '#EAE8E4',
        'surface-container-highest': '#E4E2DE',
        'on-surface': '#1B1C1A',
        'on-surface-variant': '#564338',
        outline: '#897267',
        'outline-variant': '#E4E2DE',
        'inverse-surface': '#30312E',
        'inverse-on-surface': '#F2F0ED',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
      },
      transitionDuration: {
        'state-change': '120ms',
        'surface-enter': '180ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
      },
      keyframes: {
        'accordion-down': {
          from: {
            height: '0',
          },
          to: {
            height: 'var(--radix-accordion-content-height)',
          },
        },
        'accordion-up': {
          from: {
            height: 'var(--radix-accordion-content-height)',
          },
          to: {
            height: '0',
          },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
export default config;
