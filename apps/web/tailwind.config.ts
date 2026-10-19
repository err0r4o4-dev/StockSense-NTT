import type { Config } from "tailwindcss";

export default { content: ["./index.html", "./src/**/*.{ts,tsx}"], theme: { extend: { fontFamily: { sans: ["Inter", "Noto Sans Thai", "sans-serif"] } } }, plugins: [] } satisfies Config;
