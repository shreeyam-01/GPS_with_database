import { fontFamily } from 'tailwindcss/defaultTheme';

/** @type {import('tailwindcss').Config} */
const config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', ...fontFamily.sans],
      },
      colors: {
        primary: '#1D4ED8',
        secondary: '#2563EB',
        accent: '#F97316',
      },
    },
  },
  plugins: [],
};

export default config;
