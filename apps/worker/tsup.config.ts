import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts", "src/retention-cli.ts"],
  format: "esm",
  target: "node22",
  clean: true,
  // O pacote interno entra no bundle. O resto continua vindo do node_modules.
  skipNodeModulesBundle: true,
  noExternal: [/^@vigiasite\//],
});
