import { defineConfig, type Plugin } from "vite";

// identificativo della build: scritto nella pagina e in version.json, per riconoscere una versione nuova
const BUILD_ID = String(Date.now());
const versionFile = (): Plugin => ({
  name: "version-file",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
  },
});

export default defineConfig({
  base: "./",
  plugins: [versionFile()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __BUILD__: JSON.stringify(new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" })),
  },
  server: { port: 5175 },
});
