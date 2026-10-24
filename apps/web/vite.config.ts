import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), "API_PROXY_TARGET");
  const target = environment.API_PROXY_TARGET || "http://localhost:8080";
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": { target, changeOrigin: true },
        "/auth": { target, changeOrigin: true },
        "/docs": { target, changeOrigin: true },
      },
    },
  };
});
