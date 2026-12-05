/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Fraunces', 'Georgia', 'serif'],
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['IBM Plex Mono', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        page: '#FAFAF9',
        surface: '#FFFFFF',
        border: {
          subtle: '#E7E5E2',
          DEFAULT: '#E7E5E2',
          strong: '#D5D2CD',
        },
        studio: {
          text: '#1C1B1A',
          muted: '#6B6864',
          subtle: '#9A9792',
          bg: '#FAFAF9',
          card: '#FFFFFF',
          border: '#E7E5E2',
        },
        navy: {
          50: '#EBF1F7',
          100: '#D7E3EF',
          200: '#AFC6DE',
          500: '#2A5288',
          600: '#234470',
          700: '#1E3A5F', // Primary Accent
          800: '#162D4A',
          900: '#0F1E33',
        },
        bronze: {
          50: '#FAF7F2',
          100: '#F2EBDF',
          200: '#E3D5BE',
          500: '#B8924A',
          600: '#9C7A3C', // Secondary Accent (Grand Total / signature)
          700: '#846630',
          800: '#664E24',
          900: '#4A3819',
        },
        sage: {
          50: '#F2F7F4',
          100: '#EAF3ED',
          200: '#CBE2D4',
          600: '#3F7D58', // Success Accent
          700: '#326646',
          800: '#264E35',
        },
        ochre: {
          50: '#FDF9F2',
          100: '#FDF6E9',
          200: '#F5E4C4',
          600: '#B8863B', // Warning Accent
          700: '#966D2E',
          800: '#755422',
        },
        brick: {
          50: '#FDF4F3',
          100: '#FCEEED',
          200: '#F7CECC',
          600: '#A8443A', // Danger Accent
          700: '#8C372E',
          800: '#6E2A23',
        },
        kp: {
          50: '#EBF1F7',
          100: '#D7E3EF',
          500: '#1E3A5F',
          600: '#1E3A5F',
          700: '#162D4A',
          800: '#0F1E33',
          900: '#0A1422',
        },
      }
    },
  },
  plugins: [],
}

