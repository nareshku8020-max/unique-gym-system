/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './renderer/**/*.{html,js}',
    './member-app/**/*.{html,js}',
    './owner-app/**/*.{html,js}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        obsidian: {
          950: '#090D16',
          900: '#0F172A',
          850: '#131C2E',
          800: '#1E293B',
        },
        slate: {
          950: '#090D16',
        },
      },
      boxShadow: {
        glass: '0 8px 32px rgba(0, 0, 0, 0.45)',
        glow: '0 0 24px rgba(16, 185, 129, 0.18)',
      },
    },
  },
  plugins: [],
};
