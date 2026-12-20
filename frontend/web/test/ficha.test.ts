import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FichaContexto } from "@/components/agentes/ficha-contexto";
import { nombrePersona } from "@/components/estudios/comun";
import { apartadoDe, cuentaCriterios, enLinea, fichaDesdeMarkdown, leerMarkdown, separar } from "@/lib/ficha";

const MD = `# Especialista eléctrico

Eres el especialista eléctrico del equipo revisor. Revisas **tableros**, circuitos y puesta a tierra.

## Proyecto

Condominio Los Boldos. Normativa cargada: OGUC vigente.

## Normas aplicables

- **OGUC, Artículo 5.9.2** — Las instalaciones interiores deben ajustarse a la norma técnica.
- **OGUC, Artículo 4.1.1** — Altura mínima de 2,35 m.

## Criterios de revisión

1. Verifica que el tablero esté a 60 cm de matrices de agua.
2. Cita siempre el \`artículo\`.

## Límites

Lo que no está en las normas cargadas lo declaras no verificable.

<!-- estudio:est-c297eb65 -->
## Criterios de la empresa (estudio "ITLS | Coordinación")

Aprobados por clau.mendozza07@gmail.com el 2026-12-19 desde el estudio est-c297eb65. Salen de interferencias.

### Tu disciplina (Eléctrica)

- **En corrientes débiles, resolver antes de licitar lo que impide construir.** (prioridad; confianza baja; 1 caso en 1 proyecto)
  - Proyecto A: se movió la bandeja (acta 12)
- **Tablero a 60 cm mínimo de cualquier matriz de agua.** (holgura; confianza media; solo documentos)
<!-- /estudio:est-c297eb65 -->
`;

describe("leerMarkdown", () => {
  test("título, intro, secciones, listas ordenadas y anidadas", () => {
    const d = leerMarkdown(separar(MD).propio);
    expect(d.titulo).toBe("Especialista eléctrico");
    expect(d.intro[0]).toEqual({ tipo: "parrafo", texto: expect.stringContaining("Eres el especialista") });
    expect(d.secciones.map((s) => s.titulo)).toEqual(["Proyecto", "Normas aplicables", "Criterios de revisión", "Límites"]);
    const lista = d.secciones[2].bloques[0];
    expect(lista.tipo === "lista" && lista.ordenada && lista.items.length).toBe(2);
  });

  test("negritas y código en línea", () => {
    expect(enLinea("a **b** `c` d")).toEqual([
      { tipo: "texto", texto: "a " }, { tipo: "negrita", texto: "b" }, { tipo: "texto", texto: " " },
      { tipo: "codigo", texto: "c" }, { tipo: "texto", texto: " d" },
    ]);
  });
});

describe("fichaDesdeMarkdown", () => {
  test("ordena las secciones como ficha del especialista", () => {
    expect(apartadoDe("Normas aplicables")).toBe("normas");
    expect(apartadoDe("Proyecto")).toBe("revisa");
    expect(apartadoDe("Coordinación con otras especialidades")).toBe("trabaja");
    const f = fichaDesdeMarkdown(MD);
    expect(f.revisa.secciones.map((s) => s.titulo)).toEqual(["Proyecto"]);
    expect(f.normas.map((s) => s.titulo)).toEqual(["Normas aplicables"]);
    expect(f.trabaja.map((s) => s.titulo)).toEqual(["Criterios de revisión", "Límites"]);
    expect(f.criterios).toHaveLength(1);
    expect(cuentaCriterios(f)).toBe(2);
    expect(f.criterios[0].grupos[0].items[0].hijos).toEqual(["Proyecto A: se movió la bandeja (acta 12)"]);
  });

  test("sin bloques de estudio no hay criterios", () => {
    expect(cuentaCriterios(fichaDesdeMarkdown("# X\n\nHola"))).toBe(0);
  });
});

describe("FichaContexto", () => {
  const html = renderToStaticMarkup(createElement(FichaContexto, { ficha: fichaDesdeMarkdown(MD) }));

  test("se lee como ficha: apartados en orden, criterios antes que normas", () => {
    const orden = ["Qué revisa", "Criterios de la empresa · 2", "Normas que cita", "Cómo trabaja"].map((t) => html.indexOf(t));
    expect(orden.every((i) => i >= 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
  });

  test("dibuja negritas, normas en mono y no deja marcas de markdown", () => {
    expect(html).toContain("<strong");
    expect(html).toContain(">tableros</strong>");
    expect(html).toContain("OGUC, Artículo 5.9.2</span>");
    expect(html).not.toContain("**");
    expect(html).not.toContain("## ");
    expect(html).not.toContain("<!--");
  });

  test("los criterios enlazan a su estudio con la clase enlace", () => {
    expect(html).toContain('href="/estudios/est-c297eb65"');
    expect(html).toMatch(/class="enlace"[^>]*>ITLS \| Coordinación</);
    expect(html).toContain("aprobados el 19-12-2026");
  });

  test("sin criterios lo dice y lleva a Estudios", () => {
    const vacio = renderToStaticMarkup(createElement(FichaContexto, { ficha: fichaDesdeMarkdown("# X\n\nRevisas algo.") }));
    expect(vacio).toContain("Criterios de la empresa · 0");
    expect(vacio).toContain('href="/estudios"');
  });
});

describe("nombrePersona", () => {
  test("de un correo sale un nombre, nunca el correo", () => {
    expect(nombrePersona("cristobal.salillas@gmail.com")).toBe("Cristobal S.");
    expect(nombrePersona("clau.mendozza07@gmail.com")).toBe("Clau M.");
    expect(nombrePersona("andres@koji.cl")).toBe("Andres");
    expect(nombrePersona("Claudia Mendoza")).toBe("Claudia Mendoza");
  });
});
