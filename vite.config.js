import { defineConfig } from "vite";

// base: "./" keeps asset paths relative, so the build works on any host
// (Netlify, Vercel, GitHub Pages sub-paths, or a plain static server).
export default defineConfig({
  base: "./",
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 900,
  },
});
