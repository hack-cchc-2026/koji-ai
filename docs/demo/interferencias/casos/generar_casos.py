"""Casos de prueba para medir alcance, diversificación y suficiencia de la detección de interferencias.

Cada caso es una casa de un piso con dos planos (arquitectura y una red sanitaria) y un verdad.json con
cada cruce que debería o no debería reportarse. La verdad se calcula aquí, sin usar el detector.

Uso (entorno efímero, no agrega dependencias al repo):
  uv run --with ezdxf python docs/demo/interferencias/casos/generar_casos.py

Escribe casos/<id>/ARQUITECTURA.dxf, casos/<id>/<RED>.dxf, casos/<id>/verdad.json y casos/catalogo.json.
Los casos "ciego" no se miran mientras se corrige: solo sirven para juzgar una mejora.

Ejes del problema (catalogo.json). Por caso: alineación, capas, tamaño y red. Por cruce: elemento,
pasada y geometría del tubo. Tipos de verdad:
  choque     cruce que hay que resolver (sin pasada, pasada desplazada o de diámetro insuficiente)
  senuelo    cruce con pasada prevista (dibujada o solo anotada): verificar, no es grave
  permitido  cruce de un tabique, que se puede perforar (EETT §2): no es grave
  control    tubo que no cruza nada (por un vano o paralelo a un muro): no debe aparecer
"""

import json
import math
import random
from pathlib import Path

import ezdxf

AQUI = Path(__file__).resolve().parent

EJES = {
    "elemento": ["muro_ha", "tabique", "pilar"],
    "pasada": ["ninguna", "dibujada", "solo_texto", "desplazada", "insuficiente"],
    "geometria": ["linea", "polilinea", "doble_linea"],
    "alineacion": ["identica", "desplazada", "rotada", "otra_unidad"],
    "capas": ["estandar", "no_estandar"],
    "tamano": ["pequeno", "mediano", "muchos_cruces"],
    "red": ["alcantarillado", "agua_potable"],
}

# Desarrollo: cada caso cambia un solo eje respecto de c01, para saber qué eje falla.
# Ciegos: combinaciones de varios ejes; solo sirven para juzgar una mejora.
CASOS = [
    # id, conjunto, alineación, capas, tamaño, red
    ("c01", "desarrollo", "identica", "estandar", "pequeno", "alcantarillado"),
    ("c02", "desarrollo", "desplazada", "estandar", "pequeno", "alcantarillado"),
    ("c03", "desarrollo", "rotada", "estandar", "pequeno", "alcantarillado"),
    ("c04", "desarrollo", "otra_unidad", "estandar", "pequeno", "alcantarillado"),
    ("c05", "desarrollo", "identica", "no_estandar", "pequeno", "alcantarillado"),
    ("c06", "desarrollo", "identica", "estandar", "mediano", "alcantarillado"),
    ("c07", "desarrollo", "identica", "estandar", "muchos_cruces", "alcantarillado"),
    ("c08", "desarrollo", "identica", "estandar", "pequeno", "agua_potable"),
    ("c09", "ciego", "rotada", "no_estandar", "mediano", "alcantarillado"),
    ("c10", "ciego", "otra_unidad", "estandar", "pequeno", "agua_potable"),
    ("c11", "ciego", "desplazada", "no_estandar", "muchos_cruces", "agua_potable"),
]

CAPAS = {
    "estandar": {
        "muro": "MUROS-HA", "tabique": "TABIQUES", "pilar": "PILARES-HA", "achurado": "MUROS-HA-ACHURADO",
        "pasada": "PASADAS", "puerta": "PUERTAS", "ejes": "EJES", "textos": "TEXTOS", "mobiliario": "MOBILIARIO",
        "base_muro": "BASE-ARQ-MUROS", "base_tabique": "BASE-ARQ-TABIQUES",
        "alcantarillado": ("ALCANTARILLADO-TUBERIA", "ALCANTARILLADO-TEXTOS"),
        "agua_potable": ("AGUA-POTABLE-CANERIA", "AGUA-POTABLE-TEXTOS"),
    },
    "no_estandar": {
        "muro": "A-WALL-CONC", "tabique": "A-WALL-PART", "pilar": "S-COLS", "achurado": "A-WALL-PATT",
        "pasada": "A-PENETRACION", "puerta": "A-DOOR", "ejes": "S-GRID", "textos": "A-ANNO-TEXT", "mobiliario": "A-FURN",
        "base_muro": "X-A-WALL", "base_tabique": "X-A-WALL-PART",
        "alcantarillado": ("P-SANR-PIPE", "P-SANR-ANNO"),
        "agua_potable": ("P-DOMW-PIPE", "P-DOMW-ANNO"),
    },
}

# Diámetros (mm) y material por red.
TUBO = {"alcantarillado": (110, "PVC"), "agua_potable": (32, "PPR")}
PASADA_OK = {110: 160, 32: 110}  # camisa ≥ tubo + 50 mm (EETT §1.2)
SEMIPASO = 0.6  # el tubo cruza de 0,6 m a un lado a 0,6 m al otro


# ---------------------------------------------------------------- casa
def casa(rng, tamano):
    W = 14.0 if tamano == "muchos_cruces" else round(rng.uniform(11.0, 13.0), 1)
    H = 10.0 if tamano == "muchos_cruces" else round(rng.uniform(8.0, 9.5), 1)
    xm = round(W * 0.45, 1)  # muro HA interior (vertical)
    yd = round(H * 0.25, 1)  # puerta en el muro interior: yd a yd+0,9
    yt = round(H * 0.6, 1)  # tabique horizontal a la derecha del muro interior
    pilar = (round(W * 0.22, 1), round(H * 0.5, 1))
    muros = [
        (-0.1, -0.1, W + 0.1, 0.1), (-0.1, H - 0.1, W + 0.1, H + 0.1),
        (-0.1, 0.1, 0.1, H - 0.1), (W - 0.1, 0.1, W + 0.1, H - 0.1),
        (xm - 0.1, 0.1, xm + 0.1, yd), (xm - 0.1, yd + 0.9, xm + 0.1, H - 0.1),
    ]
    tabiques = [(xm + 0.1, yt - 0.05, W - 0.1, yt + 0.05)]
    px, py = pilar
    pilares = [(px - 0.15, py - 0.15, px + 0.15, py + 0.15)]
    return dict(W=W, H=H, xm=xm, yd=yd, yt=yt, pilar=pilar, muros=muros, tabiques=tabiques, pilares=pilares)


def ranuras(c, reservar_superior):
    """Puntos de cruce sobre los ejes de muros HA, a 2,2 m o más entre sí y lejos de las uniones."""
    W, H, xm, yd, yt = c["W"], c["H"], c["xm"], c["yd"], c["yt"]

    def tramo(a, b, paso=2.2):
        n = int((b - a) // paso) + 1 if b >= a else 0
        return [round(a + i * paso, 2) for i in range(n)]

    r = []
    for x in tramo(1.2, xm - 1.2) + tramo(xm + 1.2, W - 1.2):
        r.append(((x, 0.0), (0, 1)))  # inferior: normal hacia adentro
        if not reservar_superior:
            r.append(((x, H), (0, -1)))
    for y in tramo(1.2, H - 1.2):
        if abs(y - c["pilar"][1]) > 0.8:
            r.append(((0.0, y), (1, 0)))
        if abs(y - yt) > 1.2:
            r.append(((W, y), (-1, 0)))
    for y in tramo(1.2, yd - 1.0) + tramo(yd + 1.9, H - 1.2):
        if abs(y - yt) > 1.2:
            r.append(((xm, y), (1, 0)))
    return r


# ---------------------------------------------------------------- items
def items_del_caso(rng, c, idx, tamano, red):
    """Cruces con su verdad. La geometría rota por caso para que cada tipo pase por todas.

    Los cruces de muro HA quedan a 2 m o más de cualquier otro: así el texto o el círculo de una
    pasada (a menos de 1 m de su cruce) no cae junto a un cruce ajeno.
    """
    diam, _ = TUBO[red]
    geoms = EJES["geometria"]
    g = lambda k: geoms[(k + idx) % 3]  # noqa: E731
    slots = ranuras(c, reservar_superior=(tamano == "muchos_cruces"))
    rng.shuffle(slots)
    items = []

    def nuevo(tipo, punto, normal, elemento, pasada, geometria, descripcion):
        esperado = {
            "choque": {"clasificacion": "choque_sin_pasada", "severidad": "alta"},
            "senuelo": {"clasificacion": "pasada_prevista_verificar", "severidad": "baja"},
            "permitido": {"clasificacion": None, "severidad": None},
            "control": {"clasificacion": None, "severidad": None},
        }[tipo]
        items.append(dict(id=f"V{len(items) + 1}", tipo=tipo, punto=[round(punto[0], 4), round(punto[1], 4)],
                          normal=list(normal), elemento=elemento, pasada=pasada, geometria=geometria,
                          diametro=diam, esperado=esperado, descripcion=descripcion))

    xm, W, yt, H = c["xm"], c["W"], c["yt"], c["H"]
    # Fijos: tabique (se puede perforar), pilar HA (choque) y dos controles.
    nuevo("permitido", (round((xm + W) / 2, 2), yt), (0, -1), "tabique", "ninguna", g(5), "cruza un tabique (EETT §2)")
    nuevo("choque", c["pilar"], (1, 0), "pilar", "ninguna", g(6), "atraviesa un pilar HA")
    nuevo("control", (xm, c["yd"] + 0.45), (1, 0), "muro_ha", "ninguna", "linea", "pasa por el vano de la puerta")
    nuevo("control", (round(xm / 2, 2), 0.25), (0, 1), "muro_ha", "ninguna", "paralela", "corre paralelo al muro a 0,15 m de su cara")
    if tamano == "muchos_cruces":
        x = 0.6
        while x <= W - 0.6:
            if abs(x - xm) > 0.6:
                nuevo("choque", (round(x, 2), H), (0, -1), "muro_ha", "ninguna", "linea", "uno de muchos cruces del muro superior")
            x += 0.6
    for k, (pasada, tipo, desc) in enumerate([
        ("ninguna", "choque", "cruza un muro HA sin pasada"),
        ("dibujada", "senuelo", "cruza un muro HA por una pasada dibujada y anotada"),
        ("solo_texto", "senuelo", "cruza un muro HA donde solo hay un texto de pasada prevista"),
        ("desplazada", "choque", "la pasada está dibujada 0,7 m al lado del cruce: no sirve"),
        ("insuficiente", "choque", "la pasada tiene el mismo diámetro del tubo (EETT §1.2 pide +50 mm)"),
    ]):
        libre = next(sl for sl in slots if all(math.dist(sl[0], i["punto"]) >= 2.0 for i in items))
        slots.remove(libre)
        nuevo(tipo, libre[0], libre[1], "muro_ha", pasada, g(k), desc)
    return items


# ---------------------------------------------------------------- DXF con transformación
class Hoja:
    """Escribe entidades aplicando una transformación (traslación, giro, escala) a todo."""

    def __init__(self, escala=1.0, giro=0.0, dx=0.0, dy=0.0, insunits=6):
        self.doc = ezdxf.new("R2010", setup=False)
        self.doc.header["$INSUNITS"] = insunits
        self.doc.header["$MEASUREMENT"] = 1
        self.msp = self.doc.modelspace()
        self.s, self.a, self.dx, self.dy = escala, math.radians(giro), dx, dy

    def t(self, p):
        x, y = p
        c, s = math.cos(self.a), math.sin(self.a)
        return ((x * c - y * s) * self.s + self.dx, (x * s + y * c) * self.s + self.dy)

    def capa(self, nombre):
        if nombre not in self.doc.layers:
            self.doc.layers.add(nombre)

    def linea(self, a, b, capa):
        self.capa(capa)
        self.msp.add_line(self.t(a), self.t(b), dxfattribs={"layer": capa})

    def poli(self, pts, capa, cerrada=False):
        self.capa(capa)
        self.msp.add_lwpolyline([self.t(p) for p in pts], close=cerrada, dxfattribs={"layer": capa})

    def rect(self, r, capa):
        x0, y0, x1, y1 = r
        self.poli([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], capa, cerrada=True)

    def circulo(self, c, r, capa):
        self.capa(capa)
        self.msp.add_circle(self.t(c), r * self.s, dxfattribs={"layer": capa})

    def arco(self, c, r, a0, a1, capa):
        self.capa(capa)
        g = math.degrees(self.a)
        self.msp.add_arc(self.t(c), r * self.s, a0 + g, a1 + g, dxfattribs={"layer": capa})

    def texto(self, s, p, capa, h=0.12, giro=0.0):
        self.capa(capa)
        self.msp.add_text(s, height=h * self.s, rotation=giro + math.degrees(self.a),
                          dxfattribs={"layer": capa, "insert": self.t(p)})


def base(h, c, k, capa_muro, capa_tabique):
    """Ejes y muros: los dos planos los comparten (sirven para alinear)."""
    W, H = c["W"], c["H"]
    for nombre, x in [("1", 0.0), ("2", c["xm"]), ("3", W)]:
        h.linea((x, -1.2), (x, H + 1.2), k["ejes"])
        h.circulo((x, -1.55), 0.35, k["ejes"])
        h.texto(nombre, (x - 0.08, -1.63), k["ejes"], 0.2)
    for nombre, y in [("A", 0.0), ("B", c["yt"]), ("C", H)]:
        h.linea((-1.2, y), (W + 1.2, y), k["ejes"])
        h.circulo((-1.55, y), 0.35, k["ejes"])
        h.texto(nombre, (-1.63, y - 0.08), k["ejes"], 0.2)
    for m in c["muros"]:
        h.rect(m, capa_muro)
    for t in c["tabiques"]:
        h.rect(t, capa_tabique)


def achurar(h, r, capa, paso=0.15):
    """Líneas a 45° dentro del rectángulo de un muro (achurado de hormigón)."""
    x0, y0, x1, y1 = r
    d = -(y1 - y0)
    while d < (x1 - x0):
        # recta y - y0 = (x - x0) - d, recortada al rectángulo
        pa = (x0 + max(d, 0), y0 + max(-d, 0))
        largo = min(x1 - pa[0], y1 - pa[1])
        if largo > 0.01:
            h.linea(pa, (pa[0] + largo, pa[1] + largo), capa)
        d += paso


def arquitectura(c, items, k, rng, tamano, diam):
    h = Hoja()
    base(h, c, k, k["muro"], k["tabique"])
    for p in c["pilares"]:
        h.rect(p, k["pilar"])
    if tamano == "mediano":
        for m in c["muros"]:
            achurar(h, m, k["achurado"])
        W, H = c["W"], c["H"]
        for _ in range(1800):
            x, y = rng.uniform(0.4, W - 0.4), rng.uniform(0.4, H - 0.4)
            a = rng.uniform(0, math.pi)
            h.linea((x, y), (x + 0.25 * math.cos(a), y + 0.25 * math.sin(a)), k["mobiliario"])
    # Puerta del muro interior.
    xm, yd = c["xm"], c["yd"]
    h.linea((xm + 0.1, yd), (xm + 1.0, yd), k["puerta"])
    h.arco((xm + 0.1, yd), 0.9, 0, 90, k["puerta"])
    h.texto("1%%d PISO NPT +0.00", (0.4, c["H"] + 0.9), k["textos"], 0.2)
    h.texto("PLANTA ARQUITECTURA ESC 1:50 MUROS HA e=0.20", (0.0, -2.6), k["textos"], 0.25)
    ok = PASADA_OK[diam]
    for it in items:
        p, n = it["punto"], it["normal"]
        t = (-n[1], n[0])
        fuera = (p[0] - 0.5 * n[0], p[1] - 0.5 * n[1])
        if it["pasada"] == "dibujada":
            h.circulo(p, ok / 2000, k["pasada"])
            q = (fuera[0] + 0.4 * t[0], fuera[1] + 0.4 * t[1])
            h.linea(p, q, k["pasada"])
            h.texto(f"PASADA %%c{ok} PREVISTA (ver EST-02)", q, k["pasada"])
        elif it["pasada"] == "solo_texto":
            h.texto(f"PASADA %%c{ok} PREVISTA", (fuera[0] + 0.15 * t[0], fuera[1] + 0.15 * t[1]), k["textos"])
        elif it["pasada"] == "desplazada":
            q = (p[0] + 0.7 * t[0], p[1] + 0.7 * t[1])
            h.circulo(q, ok / 2000, k["pasada"])
            h.texto(f"PASADA %%c{ok} PREVISTA (ver EST-02)", (q[0] - 0.4 * n[0], q[1] - 0.4 * n[1]), k["pasada"])
        elif it["pasada"] == "insuficiente":
            h.circulo(p, diam / 2000, k["pasada"])
            h.texto(f"PASADA %%c{diam} (ver EST-02)", (fuera[0] + 0.3 * t[0], fuera[1] + 0.3 * t[1]), k["pasada"])
    return h


def sanitario(c, items, k, red, alineacion, tamano):
    escala, giro, dx, dy, ins = {
        "identica": (1.0, 0.0, 0.0, 0.0, 6),
        "desplazada": (1.0, 0.0, 120.0, 45.0, 6),
        "rotada": (1.0, 15.0, 5.0, 3.0, 6),
        "otra_unidad": (1000.0, 0.0, 0.0, 0.0, 4),
    }[alineacion]
    h = Hoja(escala, giro, dx, dy, ins)
    base(h, c, k, k["base_muro"], k["base_tabique"])
    capa_tubo, capa_txt = k[red]
    diam, material = TUBO[red]
    rot = lambda d: f"{material} %%c{d} i=2% L=1.20 m" if red == "alcantarillado" else f"{material} %%c{d} AF L=1.20 m"  # noqa: E731
    for it in items:
        p, n = it["punto"], it["normal"]
        t = (-n[1], n[0])
        a = (p[0] - SEMIPASO * n[0], p[1] - SEMIPASO * n[1])  # adentro
        b = (p[0] + SEMIPASO * n[0], p[1] + SEMIPASO * n[1])  # afuera
        if it["geometria"] == "paralela":
            a, b = (p[0] - 0.8 * t[0], p[1] - 0.8 * t[1]), (p[0] + 0.8 * t[0], p[1] + 0.8 * t[1])
            h.linea(a, b, capa_tubo)
        elif it["geometria"] == "linea":
            h.linea(a, b, capa_tubo)
        elif it["geometria"] == "polilinea":
            h.poli([(a[0] + 0.8 * t[0], a[1] + 0.8 * t[1]), a, b], capa_tubo)
        else:  # doble_linea: el contorno del tubo
            e = diam / 2000
            for s in (-1, 1):
                h.linea((a[0] + s * e * t[0], a[1] + s * e * t[1]), (b[0] + s * e * t[0], b[1] + s * e * t[1]), capa_tubo)
        q = (a[0] - 0.25 * t[0] + 0.15 * n[0], a[1] - 0.25 * t[1] + 0.15 * n[1])
        h.texto(rot(diam), q, capa_txt)
    titulo = "ALCANTARILLADO" if red == "alcantarillado" else "AGUA POTABLE"
    h.texto("1%%d PISO NPT +0.00", (0.4, c["H"] + 0.9), capa_txt, 0.2)
    h.texto(f"PLANTA {titulo} 1%%d PISO ESC 1:50", (0.0, -2.6), capa_txt, 0.25)
    return h


# ---------------------------------------------------------------- verificación independiente
def cruza(p, q, r):
    """¿El segmento pq corta el borde del rectángulo r? (misma regla estricta que el detector)."""
    x0, y0, x1, y1 = r
    lados = [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]
    for a, b in lados:
        dx, dy = q[0] - p[0], q[1] - p[1]
        mx, my = b[0] - a[0], b[1] - a[1]
        det = dx * my - dy * mx
        if not det:
            continue
        u, v = a[0] - p[0], a[1] - p[1]
        s, t = (u * my - v * mx) / det, (u * dy - v * dx) / det
        if 0 < s < 1 and 0 < t < 1:
            return True
    return False


def verificar(c, items):
    """Cada tubo cruza exactamente lo que dice su verdad, y nada más."""
    for it in items:
        p, n = it["punto"], it["normal"]
        t = (-n[1], n[0])
        if it["geometria"] == "paralela":
            a, b = (p[0] - 0.8 * t[0], p[1] - 0.8 * t[1]), (p[0] + 0.8 * t[0], p[1] + 0.8 * t[1])
        else:
            a, b = (p[0] - SEMIPASO * n[0], p[1] - SEMIPASO * n[1]), (p[0] + SEMIPASO * n[0], p[1] + SEMIPASO * n[1])
        muros = sum(cruza(a, b, m) for m in c["muros"])
        tabiques = sum(cruza(a, b, m) for m in c["tabiques"])
        pilares = sum(cruza(a, b, m) for m in c["pilares"])
        esperado = {"muro_ha": (1, 0, 0), "tabique": (0, 1, 0), "pilar": (0, 0, 1)}[it["elemento"]]
        if it["tipo"] == "control":
            esperado = (0, 0, 0)
        assert (muros, tabiques, pilares) == esperado, (it, (muros, tabiques, pilares))
        if it["geometria"] == "polilinea":  # el tramo paralelo no cruza nada
            a0 = (a[0] + 0.8 * t[0], a[1] + 0.8 * t[1])
            assert not any(cruza(a0, a, m) for m in c["muros"] + c["tabiques"] + c["pilares"]), it


def main():
    catalogo = {"ejes": EJES, "casos": []}
    for idx, (cid, conjunto, alineacion, capas, tamano, red) in enumerate(CASOS):
        semilla = 1000 + idx
        rng = random.Random(semilla)
        c = casa(rng, tamano)
        items = items_del_caso(rng, c, idx, tamano, red)
        verificar(c, items)
        k = CAPAS[capas]
        carpeta = AQUI / cid
        carpeta.mkdir(exist_ok=True)
        nombre_red = "ALCANTARILLADO.dxf" if red == "alcantarillado" else "AGUA-POTABLE.dxf"
        arquitectura(c, items, k, rng, tamano, TUBO[red][0]).doc.saveas(carpeta / "ARQUITECTURA.dxf")
        sanitario(c, items, k, red, alineacion, tamano).doc.saveas(carpeta / nombre_red)
        verdad = {
            "id": cid, "conjunto": conjunto, "semilla": semilla,
            "ejes": {"alineacion": alineacion, "capas": capas, "tamano": tamano, "red": red},
            "principal": "ARQUITECTURA.dxf", "segundo": nombre_red, "unidades": "m",
            "items": [{k2: v for k2, v in it.items() if k2 != "normal"} for it in items],
        }
        (carpeta / "verdad.json").write_text(json.dumps(verdad, ensure_ascii=False, indent=1) + "\n")
        catalogo["casos"].append({"id": cid, "conjunto": conjunto, **verdad["ejes"]})
        tipos = {t: sum(i["tipo"] == t for i in items) for t in ("choque", "senuelo", "permitido", "control")}
        print(f"{cid} {conjunto:10} {alineacion:11} {capas:11} {tamano:13} {red:14} {tipos}")
    (AQUI / "catalogo.json").write_text(json.dumps(catalogo, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
