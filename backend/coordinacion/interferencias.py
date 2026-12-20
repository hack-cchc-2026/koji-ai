"""Evaluación local de interferencias volumétricas en un IFC federado."""

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import ifcopenshell
import ifcopenshell.util.element as util
import manifold3d as md
import numpy as np
from ifcopenshell import geom


@dataclass
class Elemento:
    info: dict
    minimo: np.ndarray
    maximo: np.ndarray
    solido: md.Manifold


def leer(modelo):
    config = geom.settings()
    config.set(config.USE_WORLD_COORDS, True)
    config.set("mesher-linear-deflection", 0.00005)
    config.set("mesher-angular-deflection", 0.15)
    config.set(config.WELD_VERTICES, True)
    elementos, omitidos = [], []
    ids = set()
    for e in modelo.by_type("IfcElement"):
        if e.is_a("IfcFeatureElementSubtraction"):
            continue
        if e.GlobalId in ids:
            raise ValueError(f"GlobalId duplicado {e.GlobalId}")
        ids.add(e.GlobalId)
        info = {"guid": e.GlobalId, "clase": e.is_a(), "nombre": e.Name}
        try:
            if not e.Representation:
                raise ValueError("Sin representación")
            p = util.get_psets(e, psets_only=True).get("Muzubi_OrigenCAD", {})
            info.update(
                archivo=p.get("Archivo"),
                handle=p.get("Handle"),
                criterio=p.get("Criterio"),
            )
            forma = geom.create_shape(config, e)
            v = np.array(forma.geometry.verts, dtype=np.float64).reshape(-1, 3)
            t = np.array(forma.geometry.faces, dtype=np.uint64).reshape(-1, 3)
            if not len(t) or not np.isfinite(v).all():
                raise ValueError("Malla vacía o no finita")
            m = md.Manifold(md.Mesh64(v, t))
            if m.status() != md.Error.NoError or m.is_empty() or m.volume() <= 0:
                raise ValueError(f"Sólido inválido {m.status()}")
            elementos.append(Elemento(info, v.min(0), v.max(0), m))
        except (
            RuntimeError,
            ValueError,
            TypeError,
            AttributeError,
            IndexError,
            OverflowError,
        ) as exc:
            omitidos.append(dict(**info, error=str(exc)))
    return elementos, omitidos


def candidatos(elementos):
    activos = []
    for b in sorted(elementos, key=lambda e: e.minimo[0]):
        activos = [a for a in activos if a.maximo[0] > b.minimo[0]]
        for a in activos:
            if np.all(a.maximo[1:] > b.minimo[1:]) and np.all(
                b.maximo[1:] > a.minimo[1:]
            ):
                yield a, b
        activos.append(b)


def conexiones(modelo):
    padres = {}
    if modelo.schema != "IFC2X3":
        for r in modelo.by_type("IfcRelNests"):
            for p in r.RelatedObjects:
                if p.is_a("IfcPort"):
                    padres[p.id()] = r.RelatingObject.GlobalId
    for r in modelo.by_type("IfcRelConnectsPortToElement"):
        padres[r.RelatingPort.id()] = r.RelatedElement.GlobalId
    pares = set()
    for r in modelo.by_type("IfcRelConnectsPorts"):
        par = [padres.get(p.id()) for p in (r.RelatingPort, r.RelatedPort)]
        if all(par):
            pares.add(tuple(sorted(par)))
    return pares


def evaluar(elementos, unidos, minimo_mm3=0):
    if not np.isfinite(minimo_mm3) or minimo_mm3 < 0:
        raise ValueError("Umbral inválido")
    hallazgos, errores = [], []
    pruebas = 0
    for a, b in candidatos(elementos):
        pruebas += 1
        par = tuple(sorted([a.info["guid"], b.info["guid"]]))
        try:
            comun = a.solido ^ b.solido
            if comun.status() != md.Error.NoError:
                raise ValueError(str(comun.status()))
            if comun.is_empty():
                continue
            partes = comun.decompose()
            # Una cavidad puede aparecer como una superficie de volumen negativo.
            # Conservar en ese caso el volumen neto de todo el par.
            if any(p.volume() < 0 for p in partes):
                partes = [comun]
            for parte in partes:
                volumen = parte.volume() * 1e9
                if volumen <= minimo_mm3:
                    continue
                caja = np.asarray(parte.bounding_box()).reshape(2, 3)
                hallazgos.append(
                    {
                        "a": par[0],
                        "b": par[1],
                        "unidos": par in unidos,
                        "volumen_mm3": volumen,
                        "centro_caja_m": caja.mean(0).tolist(),
                        "limites_m": caja.tolist(),
                    }
                )
        except (
            RuntimeError,
            ValueError,
            TypeError,
            AttributeError,
            IndexError,
            OverflowError,
        ) as exc:
            errores.append({"a": par[0], "b": par[1], "error": str(exc)})
    return hallazgos, errores, pruebas


def analizar(ruta, minimo_mm3=0):
    modelo = ifcopenshell.open(str(ruta))
    elementos, omitidos = leer(modelo)
    hallazgos, errores, pruebas = evaluar(elementos, conexiones(modelo), minimo_mm3)
    n = len(elementos)
    pares = {(h["a"], h["b"], h["unidos"]) for h in hallazgos}
    resumen = {
        "elementos": n,
        "omitidos": len(omitidos),
        "pares_posibles": n * (n - 1) // 2,
        "pruebas_volumen": pruebas,
        "fallos": len(errores),
        "minimo_mm3": minimo_mm3,
        "pares_con_volumen": len(pares),
        "con_puertos": sum(p[2] for p in pares),
        "regiones": len(hallazgos),
    }
    return {
        "resumen": resumen,
        "elementos": {e.info["guid"]: e.info for e in elementos},
        "omitidos": omitidos,
        "errores": errores,
        "interferencias": hallazgos,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ifc", type=Path)
    parser.add_argument("salida", type=Path)
    parser.add_argument("--minimo-mm3", type=float, default=0)
    args = parser.parse_args()
    if args.ifc.resolve() == args.salida.resolve():
        parser.error("La salida debe ser distinta del IFC")
    resultado = analizar(args.ifc, args.minimo_mm3)
    args.salida.write_text(
        json.dumps(resultado, ensure_ascii=False, allow_nan=False, indent=2),
        encoding="utf-8",
    )
    print(resultado["resumen"])
    if resultado["omitidos"] or resultado["errores"] or not resultado["elementos"]:
        raise SystemExit(2)
