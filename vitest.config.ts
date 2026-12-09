import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.spec.ts", "tests/**/*.spec.tsx"],
    exclude: ["tests/e2e/**", "node_modules/**"],
    // next-intl's ESM imports `next/server` without an extension; Node only
    // resolves it when Vite processes next-intl instead of Node loading it.
    server: { deps: { inline: ["next-intl"] } },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "json-summary", "html"],
      // NEV-163: `vitest run --coverage` fails below these. Each sits about
      // two points under the value measured when it was set, so the gate
      // catches real regressions without failing on noise. Raise them as
      // coverage grows; never lower them to make a change pass.
      thresholds: {
        statements: 78,
        branches: 71,
        functions: 74,
        lines: 79,
        // The BFF routes and the auth/CSP middleware guard every request, so
        // they get their own, higher bar.
        "src/app/api/**": {
          statements: 95,
          branches: 88,
          functions: 95,
          lines: 95,
        },
        "src/proxy.ts": {
          statements: 98,
          branches: 78,
          functions: 98,
          lines: 98,
        },
      },
      reportsDirectory: "./coverage",
      include: ["src/**/*.ts", "src/**/*.tsx"],
      exclude: [
        "node_modules/",
        "tests/",
        "**/*.d.ts",
        "**/*.config.*",
        "**/index.ts",
        "src/**/index.ts",
        "src/**/*.spec.*",
        // Pages and layouts are covered by the Playwright E2E job; the BFF
        // routes under src/app/api are measured here.
        "src/app/\\[locale\\]/**",
        "src/app/*.{ts,tsx}",
        "src/**/application/dto/**",
        "src/**/application/ports/**",
        "src/**/domain/ports/**",
        "src/**/*.port.ts",
        "src/shared/application/use-case.ts",
        "src/i18n/**",
        "src/instrumentation.ts",
        "src/ui/primitives/**",
        "src/ui/layout/**",
        "src/ui/forms/**",
        "src/ui/components/dialog.tsx",
        "src/ui/components/tabs.tsx",
        "src/ui/components/select.tsx",
        "src/ui/components/table.tsx",
        "src/ui/components/spinner.tsx",
        "src/ui/components/placeholder.tsx",
        "src/ui/lib/slot.tsx",
      ],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tests": path.resolve(__dirname, "./tests"),
    },
  },
});
