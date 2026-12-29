import defaultTheme from 'tailwindcss/defaultTheme'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}',
  ],
  // Touch devices: don't sticky-hover translate/scale (Better Design hover rule).
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      fontFamily: {
        sans:   ['Google Sans', ...defaultTheme.fontFamily.sans],
        arabic: ['Al Majeed Quranic', 'Traditional Arabic', 'serif'],
        cairo:  ['Cairo', 'sans-serif'],
      },
      transitionDuration: {
        '400': '400ms',
      },
      colors: {
        emerald: {
          950: '#022c22',
        },
        brand: {
          DEFAULT: '#0B3D2E',
          dark:    '#07291f',
          light:   '#3f9c7a',
          muted:   '#e7efec',
        },
      },
    },
  },
  plugins: [],
}
