import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: "#121210",
        surface: "#1A1A17",
        "surface-elevated": "#22221E",
        ink: "#F2EFE9",
        "ink-muted": "#8A867E",
        accent: "rgb(var(--accent-rgb) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["var(--font-space-grotesk)", "var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
        md: "6px",
        lg: "8px",
      },
      borderColor: {
        hairline: "rgba(242, 239, 233, 0.08)",
        "hairline-strong": "rgba(242, 239, 233, 0.16)",
      },
    },
  },
  plugins: [],
};

export default config;
