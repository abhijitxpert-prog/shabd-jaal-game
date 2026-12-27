/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Baloo 2"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        hindi: ['"Noto Sans Devanagari"', '"Kohinoor Devanagari"', '"Devanagari Sangam MN"', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
      },
      colors: {
        parchment: {
          50: '#FFFDF7',
          100: '#FDF7E8',
          200: '#F8ECD0',
          300: '#EED9AC',
        },
        marigold: {
          400: '#FBBF24',
          500: '#F59E0B',
          600: '#D97706',
          700: '#B45309',
        },
        saffron: {
          400: '#FB923C',
          500: '#F97316',
          600: '#EA580C',
          700: '#C2410C',
        },
        peacock: {
          500: '#0D9488',
          600: '#0F766E',
          700: '#115E59',
          800: '#134E4A',
          900: '#0A2E2C',
        },
        indigoInk: {
          700: '#2E2A5A',
          800: '#1F1C3D',
          900: '#141229',
        },
        lotus: {
          500: '#E11D48',
          600: '#BE123C',
        },
      },
      boxShadow: {
        tile: '0 5px 0 0 rgba(180, 120, 40, 0.28), 0 10px 20px -6px rgba(20, 18, 41, 0.16)',
        'tile-active': '0 2px 0 0 rgba(194, 65, 12, 0.45), 0 4px 12px -2px rgba(234, 88, 12, 0.35)',
        card: '0 10px 30px -10px rgba(20, 18, 41, 0.15)',
        'tv-card': '0 14px 40px -12px rgba(10, 14, 30, 0.45)',
      },
      keyframes: {
        pop: {
          '0%': { transform: 'scale(0.88)', opacity: '0' },
          '70%': { transform: 'scale(1.04)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'pulse-soft': {
          '0%, 100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.05)' },
        },
        'shake-x': {
          '0%, 100%': { transform: 'translateX(0)' },
          '25%': { transform: 'translateX(-6px)' },
          '75%': { transform: 'translateX(6px)' },
        },
      },
      animation: {
        pop: 'pop 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        'pulse-soft': 'pulse-soft 1s ease-in-out infinite',
        'shake-x': 'shake-x 260ms ease-in-out',
      },
    },
  },
  plugins: [],
};
