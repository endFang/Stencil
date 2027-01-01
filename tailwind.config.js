import typography from '@tailwindcss/typography';

export default {
  content: ['./index.html', './*.{ts,tsx}', './components/**/*.tsx'],
  plugins: [typography],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro Display"',
          '"Segoe UI Variable"',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei UI"',
          'system-ui',
          'sans-serif',
        ],
        display: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"SF Pro Text"',
          '"Segoe UI Variable"',
          '"PingFang SC"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          '"JetBrains Mono"',
          'ui-monospace',
          '"Cascadia Code"',
          'Menlo',
          'Consolas',
          'monospace',
        ],
        serif: ['"New York"', 'Georgia', '"Songti SC"', 'serif'],
      },
      colors: {
        // Apple-calibrated neutral surface ramp
        gray: {
          50: '#fbfbfd',
          100: '#f5f5f7',
          200: '#e8e8ed',
          300: '#d2d2d7',
          400: '#a1a1a6',
          500: '#86868b',
          600: '#6e6e73',
          700: '#3a3a3c',
          800: '#2c2c2e',
          900: '#1c1c1e',
        },
        apple: {
          blue: '#0071e3',
          'blue-dark': '#0a84ff',
          red: '#ff3b30',
          'red-dark': '#ff453a',
          amber: '#ff9500',
          'amber-dark': '#ff9f0a',
          green: '#34c759',
          'green-dark': '#30d158',
        },
      },
      typography: {
        DEFAULT: {
          css: {
            maxWidth: '68ch',
            color: 'inherit',
            a: {
              color: '#0071e3',
              textDecoration: 'underline',
              textDecorationColor: 'rgba(0, 113, 227, 0.35)',
              textUnderlineOffset: '3px',
              transition: 'color 140ms ease, text-decoration-color 140ms ease',
              '&:hover': {
                color: '#005bb5',
                textDecorationColor: 'rgba(0, 91, 181, 0.7)',
              },
            },
          },
        },
      },
    },
  },
};
