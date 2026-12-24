import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves the site from /<repo>/; set BASE_PATH there.
  base: process.env.BASE_PATH ?? "/",
});
