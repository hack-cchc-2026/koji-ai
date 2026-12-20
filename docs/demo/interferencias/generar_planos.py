"""Planos de demo: casa de un piso con una descarga de WC que atraviesa un muro de hormigón armado.

Genera en esta carpeta:
  ARQUITECTURA.dxf    muros HA, tabiques, puertas, ventanas, ejes, recintos, cotas y la pasada prevista
  ALCANTARILLADO.dxf  mismos ejes, base de muros de arquitectura y la red de alcantarillado
  arquitectura.png, alcantarillado.png, coordinado.png (superpuesto con los cruces marcados)

Uso (entorno efímero, no agrega dependencias al repo):
  uv run --with ezdxf --with matplotlib python docs/demo/interferencias/generar_planos.py

Unidades: metros ($INSUNITS=6). Los muros van centrados en los ejes. Cada trozo de muro es un
rectángulo cerrado, así que una tubería que atraviesa un muro de 0,20 m corta sus dos caras.

Casos:
  1. CHOQUE REAL: descarga PVC Ø110 del WC (baño) cruza el muro HA del eje D sin pasada.
  2. SEÑUELO: ramal PVC Ø50 del lavaplatos cruza el muro HA del eje 4 justo donde arquitectura
     dibuja «PASADA Ø160 PREVISTA (ver EST-02)». La regla determinista lo marca igual.
  3. CONTROL: ramal PVC Ø50 del lavadero sale por el vano de la puerta de la logia (eje 4):
     ahí no hay muro y no debe aparecer.
"""

import math
from pathlib import Path

import ezdxf
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Arc, Circle  # noqa: E402

AQUI = Path(__file__).resolve().parent

# ---------------------------------------------------------------- geometría común
EJES_X = {"1": 0.0, "2": 3.5, "3": 6.5, "4": 10.0}
EJES_Y = {"A": 0.0, "B": 3.0, "C": 5.0, "D": 8.0}

# Muros de hormigón armado e=0,20 (x0, y0, x1, y1). Se tocan sin traslaparse.
MUROS_HA = [
    # Eje A (sur): puerta de acceso 1,5-2,4; ventanas estar 3,5-5,5 y cocina 7,5-8,7.
    (-0.1, -0.1, 1.5, 0.1), (2.4, -0.1, 3.5, 0.1), (5.5, -0.1, 7.5, 0.1), (8.7, -0.1, 10.1, 0.1),
    # Eje D (norte): ventanas dormitorio 2,0-3,5 y baño 7,6-8,2.
    (-0.1, 7.9, 2.0, 8.1), (3.5, 7.9, 7.6, 8.1), (8.2, 7.9, 10.1, 8.1),
    # Eje 1 (poniente).
    (-0.1, 0.1, 0.1, 7.9),
    # Eje 4 (oriente): puerta de la logia 3,5-4,4.
    (9.9, 0.1, 10.1, 3.5), (9.9, 4.4, 10.1, 7.9),
    # Eje 3 (interior): puerta cocina 1,0-1,9 y puerta baño 5,5-6,3.
    (6.4, 0.1, 6.6, 1.0), (6.4, 1.9, 6.6, 4.9), (6.4, 5.1, 6.6, 5.5), (6.4, 6.3, 6.6, 7.9),
    # Eje C (interior): puerta dormitorio 4,5-5,4.
    (0.1, 4.9, 4.5, 5.1), (5.4, 4.9, 9.9, 5.1),
]
# Tabique cocina/logia e=0,10, con puerta 7,0-7,8.
TABIQUES = [(6.6, 2.95, 7.0, 3.05), (7.8, 2.95, 9.9, 3.05)]
# Recintos (caras interiores) y su etiqueta.
RECINTOS = [
    ("ESTAR-COMEDOR", (0.1, 0.1, 6.4, 4.9), (2.2, 2.6)),
    ("DORMITORIO", (0.1, 5.1, 6.4, 7.9), (2.4, 6.4)),
    ("BAÑO", (6.6, 5.1, 9.9, 7.9), (7.4, 6.6)),
    ("COCINA", (6.6, 0.1, 9.9, 2.95), (7.3, 2.1)),
    ("LOGIA", (6.6, 3.05, 9.9, 4.9), (7.0, 3.5)),
]
# Puertas: bisagra, ancho, ángulo de la hoja abierta (grados) y sentido del barrido.
PUERTAS = [
    ((1.5, 0.1), 0.9, 90, 0),      # acceso, abre hacia el estar
    ((6.6, 1.0), 0.9, 0, 90),      # cocina
    ((6.4, 5.5), 0.8, 180, 90),    # baño (desde el dormitorio)
    ((4.5, 4.9), 0.9, 270, 360),   # dormitorio
    ((7.0, 3.05), 0.8, 90, 0),     # logia/cocina (tabique)
    ((9.9, 4.4), 0.9, 180, 270),   # logia → patio de servicio (vano del caso de control)
]
VENTANAS = [  # (x0, y0, x1, y1) del vano
    (3.5, -0.1, 5.5, 0.1), (7.5, -0.1, 8.7, 0.1), (2.0, 7.9, 3.5, 8.1), (7.6, 7.9, 8.2, 8.1),
]
PASADA = (10.0, 1.6, 0.08)  # centro y radio: pasada Ø160 en el muro del eje 4

# ---------------------------------------------------------------- alcantarillado
CAMARAS = {  # centro; 0,60 x 0,60
    "C.I. N°1 CT=-0.15 CF=-0.57": (11.2, 9.2),
    "C.I. N°2 CT=-0.10 CF=-0.50": (11.2, 1.6),
    "C.I. N°3 CT=-0.10 CF=-0.52": (11.2, 3.95),
}
# (puntos, rótulo, punto del rótulo, giro del rótulo)
TUBERIAS = [
    # 1. Descarga WC → C.I. N°1: cruza el muro HA del eje D en x=9,20 (CHOQUE REAL).
    ([(9.2, 7.55), (9.2, 9.2), (10.9, 9.2)], "PVC %%c110 i=3% L=3.35 m", (9.3, 8.45), 90),
    # 2. Lavaplatos → C.I. N°2: cruza el muro HA del eje 4 en y=1,60, donde está la pasada (SEÑUELO).
    ([(9.6, 1.6), (10.9, 1.6)], "PVC %%c50 i=3% L=1.30 m", (10.2, 1.0), 0),
    # 3. Lavadero → C.I. N°3: sale por el vano de la puerta de la logia (CONTROL).
    ([(8.1, 4.3), (8.1, 3.95), (10.9, 3.95)], "PVC %%c50 i=3% L=3.15 m", (8.25, 3.75), 0),
    # Colector exterior y unión domiciliaria.
    ([(11.2, 1.9), (11.2, 3.65)], "PVC %%c110 i=1% L=1.75 m", (11.6, 2.6), 0),
    ([(11.2, 4.25), (11.2, 8.9)], "PVC %%c110 i=1% L=4.65 m", (11.6, 6.5), 0),
    ([(11.2, 9.5), (11.2, 11.5)], "PVC %%c110 i=2% L=2.00 m A COLECTOR PÚBLICO", (11.35, 10.4), 0),
    # Ramales interiores del baño (no cruzan muros).
    ([(9.45, 5.6), (9.45, 7.0), (9.2, 7.25)], "PVC %%c50 i=3% L=1.75 m DUCHA", (8.3, 6.2), 0),
    ([(8.0, 7.45), (8.0, 7.1), (9.1, 7.1)], "PVC %%c40 i=3% L=1.45 m LAVAMANOS", (6.7, 7.22), 0),
]


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def nuevo_dxf():
    doc = ezdxf.new("R2010", setup=False)
    doc.header["$INSUNITS"] = 6
    doc.header["$MEASUREMENT"] = 1
    return doc


def capa(doc, nombre, color):
    doc.layers.add(nombre, color=color)


def texto(msp, s, p, capa_, h=0.15, giro=0):
    msp.add_text(s, height=h, rotation=giro, dxfattribs={"layer": capa_, "insert": p})


def dibujar_ejes(doc, msp):
    capa(doc, "EJES", 1)
    for nombre, x in EJES_X.items():
        msp.add_line((x, -1.2), (x, 12.0), dxfattribs={"layer": "EJES"})
        msp.add_circle((x, -1.55), 0.35, dxfattribs={"layer": "EJES"})
        texto(msp, nombre, (x - 0.08, -1.63), "EJES", 0.2)
    for nombre, y in EJES_Y.items():
        msp.add_line((-1.2, y), (12.8, y), dxfattribs={"layer": "EJES"})
        msp.add_circle((-1.55, y), 0.35, dxfattribs={"layer": "EJES"})
        texto(msp, nombre, (-1.63, y - 0.08), "EJES", 0.2)


def dibujar_muros(msp, capa_muros, capa_tabiques):
    for m in MUROS_HA:
        msp.add_lwpolyline(rect(*m), close=True, dxfattribs={"layer": capa_muros})
    for t in TABIQUES:
        msp.add_lwpolyline(rect(*t), close=True, dxfattribs={"layer": capa_tabiques})


def generar_arquitectura():
    doc = nuevo_dxf()
    msp = doc.modelspace()
    for n, c in [("MUROS-HA", 7), ("TABIQUES", 8), ("PUERTAS", 3), ("VENTANAS", 4), ("RECINTOS", 9),
                 ("TEXTOS-RECINTOS", 2), ("COTAS", 6), ("PASADAS", 1), ("ROTULO", 7)]:
        capa(doc, n, c)
    dibujar_ejes(doc, msp)
    dibujar_muros(msp, "MUROS-HA", "TABIQUES")
    for nombre, r, p in RECINTOS:
        msp.add_lwpolyline(rect(*r), close=True, dxfattribs={"layer": "RECINTOS"})
        texto(msp, nombre, p, "TEXTOS-RECINTOS", 0.2)
    texto(msp, "PATIO", (11.6, 9.9), "TEXTOS-RECINTOS", 0.2)
    texto(msp, "PATIO DE SERVICIO", (10.4, 5.2), "TEXTOS-RECINTOS", 0.2)
    for (bx, by), ancho, a_hoja, a_cierre in PUERTAS:
        hx = bx + ancho * math.cos(math.radians(a_hoja))
        hy = by + ancho * math.sin(math.radians(a_hoja))
        msp.add_line((bx, by), (hx, hy), dxfattribs={"layer": "PUERTAS"})
        a0, a1 = sorted((a_hoja, a_cierre))
        msp.add_arc((bx, by), ancho, a0, a1, dxfattribs={"layer": "PUERTAS"})
    for x0, y0, x1, y1 in VENTANAS:
        if y1 - y0 < x1 - x0:  # vano horizontal: tres líneas a lo largo
            for y in (y0, (y0 + y1) / 2, y1):
                msp.add_line((x0, y), (x1, y), dxfattribs={"layer": "VENTANAS"})
        else:
            for x in (x0, (x0 + x1) / 2, x1):
                msp.add_line((x, y0), (x, y1), dxfattribs={"layer": "VENTANAS"})
    # Pasada prevista por estructuras en el muro del eje 4.
    cx, cy, r = PASADA
    msp.add_circle((cx, cy), r, dxfattribs={"layer": "PASADAS"})
    msp.add_line((cx + r, cy - r), (10.6, 1.05), dxfattribs={"layer": "PASADAS"})
    texto(msp, "PASADA %%c160 PREVISTA (ver EST-02)", (10.65, 0.95), "PASADAS", 0.12)
    # Cotas como texto.
    for s, p in [("3.50", (1.6, -0.7)), ("3.00", (4.85, -0.7)), ("3.50", (8.1, -0.7)),
                 ("3.00", (-0.75, 1.4)), ("2.00", (-0.75, 3.9)), ("3.00", (-0.75, 6.4)),
                 ("10.20", (4.6, 8.6))]:
        texto(msp, s, p, "COTAS", 0.15)
    texto(msp, "1%%d PISO NPT +0.00", (0.4, 9.0), "ROTULO", 0.2)
    texto(msp, "PLANTA ARQUITECTURA - ESC 1:50 - MUROS HA e=0.20", (0.0, -2.6), "ROTULO", 0.25)
    doc.saveas(AQUI / "ARQUITECTURA.dxf")
    return doc


def generar_alcantarillado():
    doc = nuevo_dxf()
    msp = doc.modelspace()
    for n, c in [("BASE-ARQ-MUROS", 8), ("BASE-ARQ-TABIQUES", 8), ("BASE-ARQ-TEXTOS", 8),
                 ("ALCANTARILLADO-TUBERIA", 5), ("ALCANTARILLADO-CAMARAS", 5),
                 ("ALCANTARILLADO-ARTEFACTOS", 4), ("ALCANTARILLADO-TEXTOS", 5), ("ROTULO", 7)]:
        capa(doc, n, c)
    dibujar_ejes(doc, msp)
    dibujar_muros(msp, "BASE-ARQ-MUROS", "BASE-ARQ-TABIQUES")
    for nombre, _, p in RECINTOS:
        texto(msp, nombre, (p[0], p[1] + 0.35), "BASE-ARQ-TEXTOS", 0.15)
    # Artefactos: a 5 cm de las caras de muro para no tocarlas.
    art = "ALCANTARILLADO-ARTEFACTOS"
    msp.add_lwpolyline(rect(8.95, 7.65, 9.45, 7.85), close=True, dxfattribs={"layer": art})   # estanque WC
    msp.add_ellipse((9.2, 7.35), major_axis=(0, 0.25), ratio=0.72, dxfattribs={"layer": art})  # taza WC
    msp.add_lwpolyline(rect(7.75, 7.45, 8.25, 7.85), close=True, dxfattribs={"layer": art})   # lavamanos
    msp.add_lwpolyline(rect(9.0, 5.15, 9.85, 6.0), close=True, dxfattribs={"layer": art})     # ducha
    msp.add_lwpolyline(rect(9.3, 1.2, 9.85, 2.0), close=True, dxfattribs={"layer": art})      # lavaplatos
    msp.add_lwpolyline(rect(7.8, 4.3, 8.4, 4.85), close=True, dxfattribs={"layer": art})      # lavadero
    for s, p in [("WC", (8.6, 7.4)), ("LAV", (7.8, 7.95)), ("DU", (9.25, 5.45)),
                 ("LP", (9.4, 2.1)), ("LV", (7.9, 4.55))]:
        texto(msp, s, p, "ALCANTARILLADO-TEXTOS", 0.12)
    for rotulo, (cx, cy) in CAMARAS.items():
        msp.add_lwpolyline(rect(cx - 0.3, cy - 0.3, cx + 0.3, cy + 0.3), close=True,
                           dxfattribs={"layer": "ALCANTARILLADO-CAMARAS"})
        texto(msp, rotulo, (cx + 0.4, cy - 0.05), "ALCANTARILLADO-TEXTOS", 0.12)
    for pts, rotulo, p, giro in TUBERIAS:
        if len(pts) == 2:
            msp.add_line(pts[0], pts[1], dxfattribs={"layer": "ALCANTARILLADO-TUBERIA"})
        else:
            msp.add_lwpolyline(pts, close=False, dxfattribs={"layer": "ALCANTARILLADO-TUBERIA"})
        texto(msp, rotulo, p, "ALCANTARILLADO-TEXTOS", 0.12, giro)
    texto(msp, "1%%d PISO NPT +0.00", (0.4, 9.0), "ROTULO", 0.2)
    texto(msp, "PLANTA ALCANTARILLADO - 1%%d PISO - ESC 1:50", (0.0, -2.6), "ROTULO", 0.25)
    doc.saveas(AQUI / "ALCANTARILLADO.dxf")
    return doc


# ---------------------------------------------------------------- cruces (verificación independiente)
def cruce(p, q, a, b):
    """Intersección estricta de los segmentos pq y ab (misma regla que coordinacion.ts)."""
    dx, dy = q[0] - p[0], q[1] - p[1]
    mx, my = b[0] - a[0], b[1] - a[1]
    det = dx * my - dy * mx
    if not det:
        return None
    u, v = a[0] - p[0], a[1] - p[1]
    s = (u * my - v * mx) / det
    t = (u * dy - v * dx) / det
    return (p[0] + dx * s, p[1] + dy * s) if 0 < s < 1 and 0 < t < 1 else None


def cruces_tuberia_muro():
    resultado = []
    for pts, rotulo, *_ in TUBERIAS:
        for p, q in zip(pts, pts[1:]):
            for m in MUROS_HA:
                r = rect(*m)
                for a, b in zip(r, r[1:] + r[:1]):
                    c = cruce(p, q, a, b)
                    if c:
                        cx, cy, rad = PASADA
                        con_pasada = abs(c[0] - cx) <= 0.15 and abs(c[1] - cy) <= rad + 0.05
                        resultado.append((round(c[0], 4), round(c[1], 4), rotulo.replace("%%c", "Ø"), con_pasada))
    return resultado


# ---------------------------------------------------------------- vistas PNG
def trazar(ax, doc, estilo):
    """Dibuja líneas, polilíneas, círculos, arcos, elipses y textos del espacio modelo."""
    for e in doc.modelspace():
        color, ancho, alfa = estilo(e.dxf.layer)
        if color is None:
            continue
        t = e.dxftype()
        if t == "LINE":
            ax.plot([e.dxf.start.x, e.dxf.end.x], [e.dxf.start.y, e.dxf.end.y], color=color, lw=ancho, alpha=alfa)
        elif t == "LWPOLYLINE":
            pts = [(x, y) for x, y, *_ in e.get_points()]
            if e.closed:
                pts.append(pts[0])
            ax.plot(*zip(*pts), color=color, lw=ancho, alpha=alfa)
        elif t == "CIRCLE":
            ax.add_patch(Circle((e.dxf.center.x, e.dxf.center.y), e.dxf.radius, fill=False, color=color, lw=ancho, alpha=alfa))
        elif t == "ARC":
            r = e.dxf.radius
            ax.add_patch(Arc((e.dxf.center.x, e.dxf.center.y), 2 * r, 2 * r, theta1=e.dxf.start_angle,
                             theta2=e.dxf.end_angle, color=color, lw=ancho, alpha=alfa))
        elif t == "ELLIPSE":
            pts = list(e.flattening(0.01))
            ax.plot([p.x for p in pts], [p.y for p in pts], color=color, lw=ancho, alpha=alfa)
        elif t == "TEXT":
            s = e.dxf.text.replace("%%c", "Ø").replace("%%d", "°")
            ax.text(e.dxf.insert.x, e.dxf.insert.y, s, fontsize=4.5 if e.dxf.height < 0.2 else 6,
                    rotation=e.dxf.rotation, color=color, alpha=min(1, alfa + 0.2), va="bottom", ha="left")


def estilo_arq(capa_):
    return {
        "MUROS-HA": ("#222222", 1.0, 1), "TABIQUES": ("#666666", 0.8, 1), "PUERTAS": ("#2b8a3e", 0.6, 1),
        "VENTANAS": ("#1c7ed6", 0.6, 1), "EJES": ("#c92a2a", 0.3, 0.6), "RECINTOS": (None, 0, 0),
        "PASADAS": ("#e8590c", 0.9, 1),
    }.get(capa_, ("#333333", 0.5, 1))


def estilo_san(capa_):
    if capa_.startswith("BASE-ARQ"):
        return ("#adb5bd", 0.6, 1)
    return {
        "ALCANTARILLADO-TUBERIA": ("#1864ab", 1.6, 1), "ALCANTARILLADO-CAMARAS": ("#1864ab", 1.0, 1),
        "ALCANTARILLADO-ARTEFACTOS": ("#0c8599", 0.8, 1), "ALCANTARILLADO-TEXTOS": ("#1864ab", 0, 1),
        "EJES": ("#c92a2a", 0.3, 0.6),
    }.get(capa_, ("#333333", 0.5, 1))


def figura(titulo):
    fig, ax = plt.subplots(figsize=(10, 8.5), dpi=170)
    ax.set_aspect("equal")
    ax.set_xlim(-2.2, 14.6)
    ax.set_ylim(-3.0, 12.2)
    ax.axis("off")
    ax.set_title(titulo, fontsize=10)
    return fig, ax


def vistas(arq, san, cruces):
    fig, ax = figura("ARQUITECTURA.dxf")
    trazar(ax, arq, estilo_arq)
    fig.savefig(AQUI / "arquitectura.png", bbox_inches="tight")
    plt.close(fig)

    fig, ax = figura("ALCANTARILLADO.dxf (base de arquitectura en gris)")
    trazar(ax, san, estilo_san)
    fig.savefig(AQUI / "alcantarillado.png", bbox_inches="tight")
    plt.close(fig)

    fig, ax = figura("Coordinado: arquitectura + alcantarillado (cruces tubería × muro HA)")
    trazar(ax, arq, lambda c: ("#555555", 0.8, 0.8) if c in ("MUROS-HA", "TABIQUES") else
           (("#e8590c", 1.0, 1) if c == "PASADAS" else (("#999999", 0.4, 0.6) if c in ("PUERTAS", "VENTANAS") else (None, 0, 0))))
    trazar(ax, san, lambda c: estilo_san(c) if c.startswith("ALCANTARILLADO") and c != "ALCANTARILLADO-TEXTOS"
           else (None, 0, 0))
    for x, y, _, con_pasada in cruces:
        ax.add_patch(Circle((x, y), 0.12, color="#e8590c" if con_pasada else "#e03131", fill=True, alpha=0.85))
    ax.annotate("1. CHOQUE: PVC Ø110 WC × muro HA eje D\nsin pasada (x=9.20; y=7.90 y 8.10)", (9.2, 8.0),
                (4.2, 10.2), fontsize=7, color="#e03131", arrowprops={"arrowstyle": "->", "color": "#e03131"})
    ax.annotate("2. SEÑUELO: PVC Ø50 lavaplatos × muro HA eje 4\ncon PASADA Ø160 prevista (x=9.90 y 10.10; y=1.60)",
                (10.0, 1.6), (6.6, -2.2), fontsize=7, color="#e8590c", arrowprops={"arrowstyle": "->", "color": "#e8590c"})
    ax.add_patch(Circle((10.0, 3.95), 0.18, fill=False, color="#2b8a3e", lw=1.4))
    ax.annotate("3. CONTROL: PVC Ø50 lavadero por vano de puerta\n(sin muro, no debe marcarse)", (10.0, 3.95),
                (12.0, 5.2), fontsize=7, color="#2b8a3e", arrowprops={"arrowstyle": "->", "color": "#2b8a3e"})
    fig.savefig(AQUI / "coordinado.png", bbox_inches="tight")
    plt.close(fig)


def handles(doc, capa_):
    return [(e.dxf.handle, e.dxftype()) for e in doc.modelspace() if e.dxf.layer == capa_]


if __name__ == "__main__":
    arq = generar_arquitectura()
    san = generar_alcantarillado()
    cruces = cruces_tuberia_muro()
    vistas(arq, san, cruces)
    print("Entidades: ARQUITECTURA", len(arq.modelspace()), "· ALCANTARILLADO", len(san.modelspace()))
    print("Cruces tubería × MUROS-HA (cálculo independiente en Python):")
    for x, y, rotulo, con_pasada in cruces:
        print(f"  {x:.4f}, {y:.4f}  {rotulo}{'  (en PASADA prevista)' if con_pasada else ''}")
    print("Handles MUROS-HA:", handles(arq, "MUROS-HA"))
    print("Handles ALCANTARILLADO-TUBERIA:", handles(san, "ALCANTARILLADO-TUBERIA"))
