import { z } from "zod";
import { detectarChoques } from "../../mcp/src/choques";
import type { PlanoExtraccion } from "./tipos";

export const consulta = z.object({
  herramienta: z.enum(["buscar_textos", "read_entidades", "detect_choques"]),
  plano: z.enum(["principal", "segundo"]),
  capa: z.string().max(80).nullable(),
  contiene: z.string().max(80).nullable(),
  zona: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
});

export function consultar(x: PlanoExtraccion, q: z.infer<typeof consulta>): string {
  const { zona: z } = q;
  const coincide = (s: string, filtro: string | null) => !filtro || s.toLowerCase().includes(filtro.toLowerCase());
  if (q.herramienta === "buscar_textos") {
    const textos = x.textos.filter(
      (t) =>
        coincide(t.capa, q.capa) &&
        coincide(t.texto, q.contiene) &&
        (!z || (t.x >= z[0] && t.x <= z[2] && t.y >= z[1] && t.y <= z[3])),
    );
    return JSON.stringify({ total: textos.length, muestra: textos.slice(0, 30) }).slice(0, 3000);
  }
  const entidades = x.entidades.filter(
    (e) =>
      coincide(e.c, q.capa) &&
      coincide(e.h + " " + e.t, q.contiene) &&
      (!z || (e.b && e.b[0] <= z[2] && e.b[2] >= z[0] && e.b[1] <= z[3] && e.b[3] >= z[1])),
  );
  if (q.herramienta === "detect_choques") {
    if (entidades.length > 300 || entidades.some((e) => (e.partes?.length ?? 0) > 100))
      return "Zona demasiado amplia. No se evaluaron choques.";
    const r = detectarChoques(entidades.map((e) => ({ ...e, b: e.b ?? null, g: e.g ?? "" })));
    // Compacto: los grupos primero, para que el recorte a 3000 caracteres no los esconda.
    const redondear = (n: number) => Math.round(n * 100) / 100;
    return JSON.stringify({
      revisados: { cuerpos: r.cuerpos, fierros: r.fierros, tuberias: r.tuberias, muros: r.muros },
      grupos: r.grupos.map((g) => ({
        nivel: g.nivel,
        regla: g.regla,
        capas: [g.a.capa, g.b.capa],
        handles: [...g.a.handles, ...g.b.handles].slice(0, 6),
        punto: g.punto.map(redondear),
        ...(g.pasada && { pasada: g.pasada }),
      })),
      advertencias: r.advertencias,
    }).slice(0, 3000);
  }
  return JSON.stringify({
    total: entidades.length,
    muestra: entidades.slice(0, 20).map(({ h, t, c, b, geo }) => ({ h, t, c, b, geo })),
  }).slice(0, 3000);
}
