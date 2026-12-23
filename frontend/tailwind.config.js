/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "Segoe UI", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "Cascadia Code", "Consolas", "monospace"],
      },
      colors: {
        ink: {
          950: "#07090c",
          900: "#0b0e12",
          850: "#0f1318",
          800: "#13181e",
          750: "#181e25",
          700: "#1e252d",
          600: "#2a323c",
          500: "#3a4450",
          400: "#5b6672",
          300: "#8792a0",
          200: "#b4bdc8",
          100: "#dde3ea",
        },
      },
      boxShadow: {
        panel: "0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.6)",
      },
      keyframes: {
        pulseDot: { "0%,100%": { opacity: 1 }, "50%": { opacity: 0.35 } },
        fadeIn: { from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } },
        flow: { to: { strokeDashoffset: "-20" } },
      },
      animation: {
        pulseDot: "pulseDot 1.6s ease-in-out infinite",
        fadeIn: "fadeIn .25s ease-out both",
        flow: "flow 1s linear infinite",
      },
    },
  },
  plugins: [],
};
