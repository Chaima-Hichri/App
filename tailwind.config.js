/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        esprit: {
          red: "#e30613",
          "red-dark": "#c00511",
          ink: "#18181b",
          gray: "#6b7280",
          line: "#e4e4e7",
        },
        ink: {
          950: "#f7f7f8",
          900: "#ffffff",
          800: "#f1f2f4",
          700: "#e4e4e7",
        },
      },
      fontFamily: {
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
