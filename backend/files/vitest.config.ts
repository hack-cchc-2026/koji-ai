import { defineConfig } from "vitest/config";

// Los tests cubren los módulos puros (sin D1, R2 ni WebAssembly): corren en Node.
export default defineConfig({ test: { environment: "node", include: ["test/**/*.test.ts"] } });
