import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const API_URL = process.env.API_URL ?? "http://localhost:8080";
const FILES_URL = process.env.FILES_URL ?? "http://localhost:8787";
const AGENTES_URL = process.env.AGENTES_URL ?? "http://localhost:8789";

export default function nextConfig(phase: string): NextConfig {
  return {
    turbopack: {
      rules: {
        "*.css": {
          loaders: ["@tailwindcss/turbopack"],
          as: "*.css",
        },
      },
    },
    // Solo en `next dev`. En Cloudflare, worker.ts envía /api/archivos/* al Worker de archivos,
    // /api/agentes/* a la granja de agentes y el resto de /api/* al Worker de la API. El orden
    // importa: gana la primera regla.
    async rewrites() {
      if (phase !== PHASE_DEVELOPMENT_SERVER) return [];
      return [
        { source: "/api/archivos/:path*", destination: `${FILES_URL}/api/archivos/:path*` },
        { source: "/api/agentes/:path*", destination: `${AGENTES_URL}/api/agentes/:path*` },
        { source: "/api/:path*", destination: `${API_URL}/api/:path*` },
      ];
    },
  };
}
