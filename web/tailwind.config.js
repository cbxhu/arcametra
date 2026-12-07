/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: '#0b0f17',
        surface: '#121826',
        border: '#222c3f',
        text: '#e6edf7',
        muted: '#98a4b8',
        accent: '#38bdf8',
        success: '#34d399',
        danger: '#f87171',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '12px',
        md: '8px',
        sm: '6px',
        lg: '16px',
        full: '9999px',
      },
      boxShadow: {
        soft: '0 4px 20px -4px rgba(0, 0, 0, 0.25)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
  ],
}
