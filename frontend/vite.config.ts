import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API is local-only (uvicorn on 127.0.0.1:8000). Override with PROTOFUZZ_API if needed.
const api = process.env.PROTOFUZZ_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { output: { manualChunks: { charts: ["recharts"], vendor: ["react", "react-dom", "react-router-dom"] } } } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": { target: api, changeOrigin: false } },
  },
  preview: { host: "127.0.0.1", port: 4173, proxy: { "/api": { target: api } } },
});
