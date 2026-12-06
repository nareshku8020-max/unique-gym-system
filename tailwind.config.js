/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './renderer/**/*.{html,js}',
    './member-app/**/*.{html,js}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        slate: {
          950: '#020617',
        },
      },
    },
  },
  plugins: [],
};
