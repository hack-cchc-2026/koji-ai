import { defineConfig } from "vitest/config";

// Los tests cubren los módulos puros (LLM con fetch simulado, IFC, expediente): corren en Node.
export default defineConfig({ test: { environment: "node", include: ["test/**/*.test.ts"] } });
