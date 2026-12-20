"""Referencia independiente por ejes separadores para sólidos convexos y losas prismáticas."""

import json
import sys
from pathlib import Path

import ifcopenshell
import numpy as np
from ifcopenshell import geom


def direcciones(v):
    l = np.linalg.norm(v, axis=1)
    v = v[l > 1e-10] / l[l > 1e-10, None]
    return np.unique(v.round(11), axis=0)


def convexo(v, t):
    caras = v[t]
    aristas = np.roll(caras, 1, axis=1) - caras
    normales = np.cross(aristas[:, 0], aristas[:, 1])
    normales /= np.linalg.norm(normales, axis=1)[:, None]
    if (
        not np.isfinite(normales).all()
        or (normales @ v.T - (normales * caras[:, 0]).sum(1)[:, None]).max() > 1e-7
    ):
        raise ValueError("Malla no convexa o mal orientada")
    # Excluir diagonales internas de caras planas antes de cruzar las aristas.
    adyacentes = {}
    bordes = []
    for cara, normal in zip(t, normales):
        for i in range(3):
            a, b = sorted((cara[i - 1], cara[i]))
            if (a, b) in adyacentes:
                if np.linalg.norm(adyacentes[a, b] - normal) > 1e-9:
                    bordes.append(v[a] - v[b])
            else:
                adyacentes[a, b] = normal
    return v, direcciones(normales), direcciones(np.array(bordes))


def descomponer(v, t):
    try:
        return [convexo(v, t)]
    except ValueError:
        pass
    z = np.unique(v[:, 2])
    if len(z) != 2 or set(map(tuple, v[v[:, 2] == z[0], :2])) != set(
        map(tuple, v[v[:, 2] == z[1], :2])
    ):
        raise ValueError(
            "El verificador requiere sólidos convexos o prismas verticales"
        )
    vertical = np.array([0.0, 0.0, z[1] - z[0]])
    prismas = []
    for base in v[t]:
        if np.all(base[:, 2] == z[0]):
            lados = base - np.roll(base, 1, axis=0)
            prismas.append(
                (
                    np.vstack([base, base + vertical]),
                    direcciones(np.vstack([np.cross(lados, vertical), vertical])),
                    direcciones(np.vstack([lados, vertical])),
                )
            )
    if not prismas:
        raise ValueError("Sin base triangulada")
    return prismas


def solapan(a, b, eps=1e-8):
    va, na, ea = a
    vb, nb, eb = b
    for ejes in (na, nb, None):
        if ejes is None:
            ejes = direcciones(np.cross(ea[:, None, :], eb).reshape(-1, 3))
        for i in range(0, len(ejes), 256):
            axes = ejes[i : i + 256]
            x, y = va @ axes.T, vb @ axes.T
            if np.any(
                np.minimum(x.max(0), y.max(0)) - np.maximum(x.min(0), y.min(0)) <= eps
            ):
                return False
    return True


def referencia(ruta):
    modelo = ifcopenshell.open(str(ruta))
    config = geom.settings()
    config.set(config.USE_WORLD_COORDS, True)
    config.set("mesher-linear-deflection", 0.00005)
    config.set("mesher-angular-deflection", 0.15)
    ids, mins, maxs, piezas = [], [], [], []
    for obj in modelo.by_type("IfcElement"):
        if obj.is_a("IfcFeatureElementSubtraction"):
            continue
        forma = geom.create_shape(config, obj)
        v = np.array(forma.geometry.verts).reshape(-1, 3)
        t = np.array(forma.geometry.faces).reshape(-1, 3)
        piezas.append(descomponer(v, t))
        ids.append(obj.GlobalId)
        mins.append(v.min(0))
        maxs.append(v.max(0))
    mins, maxs = np.array(mins), np.array(maxs)
    pares = set()
    for i in range(len(ids)):
        indices = np.flatnonzero(
            np.all(
                np.minimum(maxs[i], maxs[:i]) - np.maximum(mins[i], mins[:i]) > 1e-8,
                axis=1,
            )
        )
        for j in indices:
            if any(solapan(a, b) for a in piezas[i] for b in piezas[j]):
                pares.add(tuple(sorted((ids[i], ids[j]))))
    return pares


if __name__ == "__main__":
    ref = referencia(sys.argv[1])
    datos = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    resultado = {(h["a"], h["b"]) for h in datos["interferencias"]}
    print(
        "SAT",
        len(ref),
        "Comunes",
        len(ref & resultado),
        "Solo SAT",
        len(ref - resultado),
        "Solo booleanas",
        len(resultado - ref),
    )
    for par in sorted(ref ^ resultado)[:10]:
        print(par, [datos["elementos"][id]["clase"] for id in par])
    if ref != resultado:
        raise SystemExit(1)
