import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";

const https = Boolean(process.env.HTTPS);

/** Project-site prefix, for example `/walk-into-memory/`. Dev stays at `/`. */
function siteBase() {
  const raw = (process.env.VITE_BASE || "").trim();
  if (!raw || raw === "/") return "/";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  const collapsed = withLeading.replace(/\/{2,}/g, "/");
  return collapsed.endsWith("/") ? collapsed : `${collapsed}/`;
}

export default defineConfig({
  base: siteBase(),
  plugins: https ? [basicSsl()] : [],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
