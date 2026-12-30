import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { cpSync, renameSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const output = resolve("dist-hand");
export default defineConfig({
  publicDir: false,
  plugins: [
    vue(),
    {
      name: "hand-local-assets",
      apply: "build",
      closeBundle() {
        renameSync(resolve(output, "hand.html"), resolve(output, "index.html"));
        cpSync(resolve("public/models"), resolve(output, "models"), { recursive: true });
        for (const pkg of ["hands", "holistic"]) {
          const dir = dirname(require.resolve("@mediapipe/" + pkg));
          cpSync(dir, resolve(output, "mediapipe", pkg), { recursive: true });
        }
      },
    },
  ],
  build: { outDir: output, rollupOptions: { input: resolve("hand.html") } },
});
