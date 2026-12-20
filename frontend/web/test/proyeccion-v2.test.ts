// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { cajaMinimapa, conArticulo, pinesDe, proyector, trazosFondo, verificacionV2 } from "../src/components/agentes/proyeccion-v2";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

describe("minimapa", () => {
  const pines = pinesDe(REVISION_EJEMPLO.observaciones);

  it("toma los pines con ubicación", () => {
    expect(pines.map((p) => p.id)).toEqual(["arq-1", "ele-1", "san-1", "arq-2", "ele-2"]);
  });

  it("usa los límites del plano si contienen a los pines; si no, la caja de los pines con margen", () => {
    expect(cajaMinimapa(pines, PLANO_EJEMPLO.limites)).toEqual(PLANO_EJEMPLO.limites!);
    expect(cajaMinimapa([{ x: 5, y: 5 }])).toEqual([4, 4, 6, 6]);
    expect(cajaMinimapa([{ x: 50, y: 5 }], [0, 0, 10, 10])).toEqual([49, 4, 51, 6]);
    expect(cajaMinimapa([])).toBeNull();
  });

  it("proyecta manteniendo la proporción y dando vuelta la y", () => {
    const p = proyector([0, 0, 10, 5], 220, 120, 10);
    expect(p(0, 5)).toEqual([10, 10]); // arriba a la izquierda
    expect(p(10, 0)).toEqual([210, 110]); // abajo a la derecha
  });

  it("dibuja de fondo las capas de arquitectura, polilíneas cerradas incluidas", () => {
    const t = trazosFondo(PLANO_EJEMPLO);
    expect(t.length).toBeGreaterThan(5);
    expect(t.every((p) => p.length >= 4 && p.length % 2 === 0)).toBe(true);
    expect(trazosFondo(undefined)).toEqual([]);
  });
});

describe("verificacionV2", () => {
  const o = (recinto: string | null, titulo = "", detalle = "") => ({ titulo, detalle, ubicacion: recinto ? { recinto, x: 0, y: 0 } : null });

  it("deriva qué se mide de la decisión, con el recinto", () => {
    expect(verificacionV2("Subir el cielo del estar-comedor a 2,40 m", o("Estar-comedor"))).toBe("se mide la altura de cielo en el estar-comedor");
    expect(verificacionV2("El enchufe del baño pasa al muro del pasillo", o("Baño"))).toBe("se revisa la posición del enchufe en el baño");
    expect(verificacionV2("Cambiar el giro de la puerta del dormitorio; el tablero se queda donde está", o("Hall"))).toBe("se revisa el giro de la puerta en el hall");
    expect(verificacionV2("Ventilación del WC por un ducto propio en el shaft", o("Baño"))).toBe("se revisa el ducto de ventilación en el baño");
  });

  it("sin texto de decisión, usa la observación; sin nada reconocible, una frase genérica", () => {
    expect(verificacionV2(null, o("Logia", "Logia con calefón sin ventilación al exterior"))).toBe("se revisa el ducto de ventilación en la logia");
    expect(verificacionV2("Aprobar", o(null, "Algo raro"))).toBe("se verifica que se aplicó");
  });

  it("artículo según el recinto", () => {
    expect(conArticulo("Cocina")).toBe("la cocina");
    expect(conArticulo("Dormitorio 1")).toBe("el dormitorio 1");
    expect(conArticulo("Sistema de agua")).toBe("el sistema de agua");
  });
});
