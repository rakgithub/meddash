import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // The speech worker (transformers.js) code-splits, which the default iife worker format can't do.
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    exclude: [...configDefaults.exclude, "e2e/**"],
    globals: false,
    // Node 22+ ships its own localStorage global, which hides jsdom's; turn it off in test workers.
    poolOptions: { forks: { execArgv: ["--no-experimental-webstorage"] } },
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/test/**", "src/**/*.test.{ts,tsx}", "src/main.tsx", "src/vite-env.d.ts"],
      reporter: ["text-summary", "lcov"],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 75 },
    },
    // Process the design-system CSS so the style guide can read it with `?raw`; other CSS stays blank.
    css: { include: [/design-system\/src\/.*\.css/], modules: { classNameStrategy: "non-scoped" } },
  },
});
