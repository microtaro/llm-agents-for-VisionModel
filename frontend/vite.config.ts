import { defineConfig } from "vite-plus";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const licenses = "third-party-licenses.md";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { license: { fileName: licenses } },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "include-css-licenses",
      apply: "build",
      writeBundle(options) {
        const output = path.join(options.dir ?? "dist", licenses);
        for (const name of ["tailwindcss", "tw-animate-css"]) {
          const dir = path.resolve(import.meta.dirname, "../node_modules", name);
          const { version } = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
          const text = readFileSync(path.join(dir, "LICENSE"), "utf8")
            .replace(/\r\n/g, "\n")
            .trimEnd();
          appendFileSync(output, "\n## " + name + " " + version + "\n\n" + text + "\n");
        }
      },
    },
  ],
});
