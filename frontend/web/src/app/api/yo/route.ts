// Solo para `next dev`: no hay login en local. En Cloudflare, worker.ts responde /api/yo con la
// cuenta de la sesión antes de llegar a Next.
import { USUARIO_LOCAL } from "@/auth/acceso";

export function GET() {
  const { correo, nombre, rol } = USUARIO_LOCAL;
  return Response.json({ correo, nombre, rol });
}
