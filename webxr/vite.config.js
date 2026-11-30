import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";

const https = Boolean(process.env.HTTPS);

export default defineConfig({
  plugins: https ? [basicSsl()] : [],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
