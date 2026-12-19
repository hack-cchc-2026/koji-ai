"""Genera los archivos de marca de Muzubi (B4 Mira abierta + G1 Cota).

Uso: python -I genmarca.py <carpeta_fuentes> <carpeta_salida>
Fuentes: archivo.ttf (variable wght/wdth) y redhatmono.ttf (variable wght), las mismas de la app.
"""
import sys, os, json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen
import uharfbuzz as hb
from PIL import Image, ImageDraw, ImageChops

FD, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

TEMAS = {
    "oscuro": dict(fg="#ECE8DF", ac="#8FE3C8", cota="#8F8B83", bg="#0B0D10"),
    "claro": dict(fg="#17191C", ac="#0A6C57", cota="#5D6168", bg="#FBFCFD"),
}

# ---------- tipografía ----------
def shape(path, text, loc, tracking=0):
    blob = hb.Blob.from_file_path(path)
    face = hb.Face(blob)
    font = hb.Font(face)
    font.set_variations(loc)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True, "liga": True})
    tt = TTFont(path)
    order = tt.getGlyphOrder()
    x = 0
    out = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        out.append((order[info.codepoint], x + pos.x_offset))
        x += pos.x_advance + tracking
    return out, x - tracking


class FlatPen(BasePen):
    """Aplana curvas a polígonos (para el PNG)."""
    def __init__(self, gs):
        super().__init__(gs)
        self.contours, self.cur = [], []
    def _moveTo(self, p): self.cur = [p]
    def _lineTo(self, p): self.cur.append(p)
    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur[-1]
        for i in range(1, 17):
            t = i / 16; m = 1 - t
            self.cur.append((m**3*p0[0]+3*m*m*t*p1[0]+3*m*t*t*p2[0]+t**3*p3[0],
                             m**3*p0[1]+3*m*m*t*p1[1]+3*m*t*t*p2[1]+t**3*p3[1]))
    def _closePath(self):
        if self.cur: self.contours.append(self.cur)
        self.cur = []
    _endPath = _closePath


def glyphs(path, text, loc, size, x0, baseline, tracking_em=0.0):
    """Devuelve [(svg_d, contornos)] de cada glifo, en coordenadas del logo (y hacia abajo)."""
    tt = TTFont(path)
    upem = tt["head"].unitsPerEm
    gs = tt.getGlyphSet(location=loc)
    run, adv = shape(path, text, loc, tracking=round(tracking_em * upem))
    s = size / upem
    res = []
    for name, x in run:
        tr = (s, 0, 0, -s, x0 + x * s, baseline)
        sp = SVGPathPen(gs)
        gs[name].draw(TransformPen(sp, tr))
        fp = FlatPen(gs)
        gs[name].draw(TransformPen(fp, tr))
        if fp.contours:
            res.append((sp.getCommands(), fp.contours))
    return res, adv * s


def ink(gl):
    xs = [p[0] for _, cs in gl for c in cs for p in c]
    ys = [p[1] for _, cs in gl for c in cs for p in c]
    return min(xs), min(ys), max(xs), max(ys)


# ---------- geometría (1 em = 1000 unidades, como en la lámina) ----------
ARCH = os.path.join(FD, "archivo.ttf")
MONO = os.path.join(FD, "redhatmono.ttf")
F = 1000
CAP = TTFont(ARCH)["OS/2"].sCapHeight * F / 1000      # 686
BASE = CAP                                           # tope de las mayúsculas en y=0

# Símbolo B4 en grilla de 16 (0,8 em). Unidad u.
SIM = 800
u = SIM / 16
sim_y0 = CAP / 2 - SIM / 2                            # centrado en la altura de mayúsculas
def sim_rects(x0, y0, uu, t):
    R = [(1, 1, 6, 1, "fg"), (1, 1, 1, 6, "fg"), (9, 14, 6, 1, "fg"), (14, 9, 1, 6, "fg"), (7, 7, 2, 2, "ac")]
    return [(x0 + c * uu, y0 + r * uu, w * uu, h * uu, t[k]) for c, r, w, h, k in R]

# Nombre: Archivo ancha (wdth 125) 800, tracking .005 em
WX = SIM + 0.3 * F
word, word_adv = glyphs(ARCH, "MUZUBI", {"wght": 800, "wdth": 125}, F, WX, BASE, 0.005)
wx0, wy0, wx1, wy1 = ink(word)

# Cota: ticks en los bordes de tinta del nombre, línea al medio, rótulo en Red Hat Mono 500
H = 22                                   # grosor de línea, .022 em
COTA_TOP = BASE + 0.32 * F
COTA_H = 0.2 * F
COTA_MID = COTA_TOP + COTA_H / 2
LBL = 0.19 * F
lbl_probe, lbl_adv = glyphs(MONO, "POR KOJI AI", {"wght": 500}, LBL, 0, 0, 0.08)
lbl_cap = TTFont(MONO)["OS/2"].sCapHeight * LBL / 1000
lx = (wx0 + wx1) / 2 - lbl_adv / 2
label, _ = glyphs(MONO, "POR KOJI AI", {"wght": 500}, LBL, lx, COTA_MID + lbl_cap / 2, 0.08)
lx0, _, lx1, _ = ink(label)
GAP = 0.4 * F
def cota_rects(col):
    return [
        (wx0, COTA_TOP, H, COTA_H, col),                 # tick izq.
        (wx1 - H, COTA_TOP, H, COTA_H, col),             # tick der.
        (wx0, COTA_MID - H / 2, (lx0 - GAP) - wx0, H, col),
        (lx1 + GAP, COTA_MID - H / 2, wx1 - (lx1 + GAP), H, col),
    ]


def piezas(kind, t):
    """kind: completo | corto | simbolo. Devuelve (rects, [(glifos,color)], bbox)."""
    sim = sim_rects(0, sim_y0, u, t)
    sim_bb = (u, sim_y0 + u, 15 * u, sim_y0 + 15 * u)
    if kind == "simbolo":
        return sim, [], (sim_bb[0] - u, sim_bb[1] - u, sim_bb[2] + u, sim_bb[3] + u)  # caja 16×16 completa
    rects = list(sim)
    texts = [(word, t["fg"])]
    x0, y0, x1, y1 = sim_bb[0], min(sim_bb[1], wy0), wx1, max(sim_bb[3], wy1)
    if kind == "completo":
        rects += cota_rects(t["cota"])
        texts.append((label, t["cota"]))
        y1 = COTA_TOP + COTA_H
    return rects, texts, (x0, y0, x1, y1)


def f(v): return f"{v:.2f}".rstrip("0").rstrip(".")


def svg(kind, tema, pad=0.0, fondo=False, titulo="Muzubi"):
    t = TEMAS[tema]
    rects, texts, (x0, y0, x1, y1) = piezas(kind, t)
    p = pad * F
    vx, vy, vw, vh = x0 - p, y0 - p, (x1 - x0) + 2 * p, (y1 - y0) + 2 * p
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{f(vx)} {f(vy)} {f(vw)} {f(vh)}" role="img" aria-label="{titulo}">',
         f"<title>{titulo}</title>"]
    if fondo:
        o.append(f'<rect x="{f(vx)}" y="{f(vy)}" width="{f(vw)}" height="{f(vh)}" fill="{t["bg"]}"/>')
    for x, y, w, h, c in rects:
        o.append(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" fill="{c}"/>')
    for gl, c in texts:
        o.append(f'<path fill="{c}" d="{" ".join(d for d, _ in gl)}"/>')
    o.append("</svg>")
    return "\n".join(o) + "\n", (vw, vh)


def png(kind, tema, ancho, pad=0.0, fondo=False, ss=4):
    t = TEMAS[tema]
    rects, texts, (x0, y0, x1, y1) = piezas(kind, t)
    p = pad * F
    vx, vy, vw, vh = x0 - p, y0 - p, (x1 - x0) + 2 * p, (y1 - y0) + 2 * p
    k = ancho / vw
    W, Hh = ancho, round(vh * k)
    S = ss
    img = Image.new("RGBA", (W * S, Hh * S), t["bg"] if fondo else (0, 0, 0, 0))
    tx = lambda x: (x - vx) * k * S
    ty = lambda y: (y - vy) * k * S
    def capa(mask, color):
        nonlocal img
        col = Image.new("RGBA", img.size, color)
        img = Image.composite(col, img, mask.convert("L"))
    by_color = {}
    for x, y, w, h, c in rects:
        m = by_color.setdefault(c, Image.new("1", img.size, 0))
        ImageDraw.Draw(m).rectangle([tx(x), ty(y), tx(x + w) - 1, ty(y + h) - 1], fill=1)
    for gl, c in texts:
        m = by_color.setdefault(c, Image.new("1", img.size, 0))
        for _, cs in gl:
            g = Image.new("1", img.size, 0)
            for cnt in cs:
                tmp = Image.new("1", img.size, 0)
                ImageDraw.Draw(tmp).polygon([(tx(a), ty(b)) for a, b in cnt], fill=1)
                g = ImageChops.logical_xor(g, tmp)
            by_color[c] = m = ImageChops.logical_or(m, g)
    for c, m in by_color.items():
        capa(m, c)
    return img.resize((W, Hh), Image.LANCZOS)


def favicon_px(n, tema="oscuro", sim_px=None):
    """Favicon nítido: la grilla de 16 calza con los píxeles."""
    t = TEMAS[tema]
    sim_px = sim_px or n
    uu = sim_px // 16
    off = (n - uu * 16) // 2
    img = Image.new("RGBA", (n, n), t["bg"])
    d = ImageDraw.Draw(img)
    for x, y, w, h, c in sim_rects(off, off, uu, t):
        d.rectangle([x, y, x + w - 1, y + h - 1], fill=c)
    return img


# ---------- salida ----------
def save(rel, data):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if isinstance(data, str):
        open(path, "w").write(data)
    else:
        data.save(path, optimize=True)
    return rel

hechos = []
for tema in TEMAS:
    for kind, nombre in [("completo", "Muzubi por Koji AI"), ("corto", "Muzubi"), ("simbolo", "Muzubi")]:
        s, _ = svg(kind, tema, titulo=nombre)
        hechos.append(save(f"svg/muzubi-{kind}-{tema}.svg", s))

# favicon SVG: símbolo sobre carbón, grilla de 16
fav = TEMAS["oscuro"]
fs = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">',
      f'<rect width="16" height="16" fill="{fav["bg"]}"/>']
fs += [f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" fill="{c}"/>' for x, y, w, h, c in sim_rects(0, 0, 1, fav)]
hechos.append(save("favicon/favicon.svg", "\n".join(fs + ["</svg>"]) + "\n"))
for n in (16, 32, 48):
    hechos.append(save(f"favicon/favicon-{n}.png", favicon_px(n)))
hechos.append(save("favicon/apple-touch-icon.png", favicon_px(180, sim_px=128)))
hechos.append(save("favicon/icon-192.png", favicon_px(192, sim_px=144)))
hechos.append(save("favicon/icon-512.png", favicon_px(512, sim_px=384)))
ico = favicon_px(48)
ico.save(os.path.join(OUT, "favicon/favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)],
         append_images=[favicon_px(16), favicon_px(32)])
hechos.append("favicon/favicon.ico")

# PNG para presentaciones
for tema in TEMAS:
    hechos.append(save(f"png/muzubi-completo-{tema}.png", png("completo", tema, 2400)))
    hechos.append(save(f"png/muzubi-corto-{tema}.png", png("corto", tema, 2400)))
    hechos.append(save(f"png/muzubi-completo-{tema}-con-fondo.png", png("completo", tema, 3200, pad=0.6, fondo=True)))
    hechos.append(save(f"png/muzubi-simbolo-{tema}.png", png("simbolo", tema, 1024)))

print(json.dumps({"archivos": hechos, "cap": CAP, "nombre_tinta": [wx0, wy0, wx1, wy1], "cota": [COTA_TOP, COTA_H]}, indent=1))
