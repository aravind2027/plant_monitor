/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canopy: "#14532D",
        leaf: "#15803D",
        sprout: "#DCFCE7",
        chilli: "#DC2626",
        soil: "#78350F",
        sunbg: "#F8FAF5",
      },
    },
  },
  plugins: [],
};
