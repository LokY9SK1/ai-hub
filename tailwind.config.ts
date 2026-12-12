import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        surface: {
          light: "#ffffff",
          dark: "#0f1117",
        },
        accent: {
          DEFAULT: "#6d5ae0",
          hover: "#5b48d6",
        },
      },
    },
  },
  plugins: [],
};
export default config;
