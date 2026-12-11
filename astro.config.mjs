import { defineConfig } from "astro/config";
import react from "@astrojs/react";

// For GitHub Pages, set these two to match your repo:
site: "https://sennoide.github.io"
base: "/light-sound"
export default defineConfig({
  integrations: [react()],
site: "https://sennoide.github.io",
base: "/light-sound",
});
