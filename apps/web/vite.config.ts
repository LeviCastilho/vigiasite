import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = "http://127.0.0.1:4001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    strictPort: true,
    // Em desenvolvimento, painel e API respondem no mesmo endereço, como em produção.
    // A barra no fim de /r/ importa: sem ela, a regra pegaria também /relatorios.
    proxy: { "^/(api|r)/": api },
  },
  test: {
    name: "web",
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
