import { join } from 'path';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Premium editorial palette
        background: '#F5F4EF',
        surface: '#FFFFFF',
        'primary-text': '#252B29',
        'secondary-text': '#747C76',
        'primary-accent': '#315B4C', // Deep forest green
        'secondary-accent': '#D4A45F', // Muted amber
        border: '#E6E5DE',
        // Status colors
        active: {
          DEFAULT: '#F2F0ED',
          text: '#252B29',
          border: '#E6E5DE',
        },
        reinforcing: {
          DEFAULT: '#FFF8ED',
          text: '#9C7A2B',
          border: '#EBD8B4',
        },
        mastered: {
          DEFAULT: '#F0F8F0',
          text: '#1E4C2E',
          border: '#C8E1C8',
        },
        // Intent colors (keep for compatibility)
        rose: {
          50: '#FFF8F0',
          100: '#FEE8E0',
          200: '#F0C4C0',
          300: '#E08E80',
          400: '#D05C4C',
          500: '#BC382C',
          600: '#A12E22',
          700: '#86261A',
          800: '#6D1B14',
          900: '#56140F',
        },
        emerald: {
          50: '#F0FAF5',
          100: '#E1F6E7',
          200: '#C7EED2',
          300: '#9DE4B2',
          400: '#68D28A',
          500: '#48C66B',
          600: '#2EB553',
          700: '#209D42',
          800: '#178235',
          900: '#0E6A29',
        },
        amber: {
          50: '#FFF9ED',
          100: '#FFEBC2',
          200: '#FFD78A',
          300: '#FFC04D',
          400: '#FFA534',
          500: '#F59221',
          600: '#E5761A',
          700: '#C75E17',
          800: '#9C3F12',
          900: '#7D2E0F',
        },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
};