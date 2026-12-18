/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Golos Text', 'Segoe UI', 'sans-serif'],
        display: ['Russo One', 'Golos Text', 'sans-serif'],
      },
      colors: {
        indigo: { 50: '#eef3ff', 100: '#dce7ff', 200: '#cfdfff', 300: '#a7c0ff', 400: '#749aff', 500: '#1d52da', 600: '#2a63f6', 700: '#1d52da', 800: '#173eab', 900: '#162f70', 950: '#101d43' },
        neutral: { 50: '#fcfcfc', 100: '#f6f6f6', 200: '#e6e8ed', 300: '#d2d5dd', 400: '#aaa5b0', 500: '#696973', 600: '#53535d', 700: '#44444c', 800: '#38383d', 900: '#2b2b31', 950: '#1a1a1f' },
        // Brand tokens — кафедра ИУ-3 (https://www.itbmstu.ru/)
        brand: {
          primary: '#2a63f6',
          'primary-hover': '#1d52da',
          ink: '#1a1a1f',
          paper: '#fcfcfc',
          gray: '#f6f6f6',
          muted: '#aaa5b0',
          'border-light': '#cfdfff',
          dark: '#2b2b31',
        },
      },
      borderRadius: {
        card: '20px',
      },
    },
  },
  plugins: [],
}
