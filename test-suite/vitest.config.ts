import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "../reference-implementation/packages/core/src/**/*.ts",
      ],
    },
  },
});
