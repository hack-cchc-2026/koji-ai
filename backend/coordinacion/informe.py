"""Informe autónomo, sin subir datos del modelo a servicios externos."""

import json
import sys
from html import escape
from pathlib import Path


def categoria(a, b, unido):
    if unido:
        return "Conexión directa"
    tipos = {a["clase"], b["clase"]}
    estructura = {"IfcWall", "IfcSlab", "IfcBeam", "IfcColumn", "IfcFooting"}
    if tipos & estructura and any(
        c.startswith(("IfcPipe", "IfcValve", "IfcDuct", "IfcCable")) for c in tipos
    ):
        return "Red y construcción"
    if "IfcSanitaryTerminal" in tipos:
        return "Artefactos"
    if tipos <= estructura:
        return "Construcción"
    return "Otros pares"


def informe(datos, revision=None):
    filas = []
    clasificacion = {}
    if isinstance(revision, dict):
        revision = revision["resultados"]
    if revision is not None:
        for par in revision:
            if par["estado"] != "Conexión directa" and not par.get("soloPlanta"):
                clave = tuple(sorted((par["a"]["guid"], par["b"]["guid"])))
                if clave in clasificacion:
                    raise ValueError("Par repetido en la revisión")
                clasificacion[clave] = par
        referencia = {
            (p["a"], p["b"]) for p in datos["interferencias"] if not p["unidos"]
        }
        if referencia != set(clasificacion):
            raise ValueError(
                "Los pares sin conexión directa difieren entre el IFC y la revisión"
            )

    def miembro(e):
        return f"<b>{escape(e['clase'])}</b><br>{escape(e.get('archivo') or '')} · {escape(str(e.get('handle') or e.get('nombre') or ''))}<br><code>{escape(e['guid'])}</code>"

    for h in sorted(
        datos["interferencias"], key=lambda x: (x["unidos"], -x["volumen_mm3"])
    ):
        a, b = [datos["elementos"][h[k]] for k in ("a", "b")]
        cat = categoria(a, b, h["unidos"])
        detalle = ""
        par = clasificacion.get((h["a"], h["b"]))
        if par:
            cat = escape(par.get("categoria", par["estado"]))
            detalle = "<br>" + escape(par["motivo"])
            if par.get("dictamenManual"):
                detalle += "<br>Dictamen manual · " + escape(par["dictamenManual"])
        xyz = " / ".join(f"{v:.4f}" for v in h["centro_caja_m"])
        filas.append(
            f'<tr data-cat="{cat}"><td>{cat}{detalle}</td><td>{miembro(a)}</td><td>{miembro(b)}</td><td>{xyz}</td><td>{h["volumen_mm3"]:.6g}</td></tr>'
        )
    r = datos["resumen"]
    return (
        """<!doctype html><html lang="es"><meta charset="utf-8"><title>Muzubi · Coordinación IFC</title>
<style>
body{margin:0;background:#f4f7fa;color:#14334b;font:15px system-ui}header{background:#123448;color:white;padding:25px 4%}
main{margin:1.5em 4%}h1{margin:.35em 0}small{letter-spacing:.13em;color:#6fe2cb}p{line-height:1.55}
input,select{border:1px solid #9eb6c5;border-radius:5px;padding:.7em;margin:0 1em .8em 0;font:inherit}input{width:320px;max-width:85%}
table{width:100%;border-spacing:0;background:white}th,td{text-align:left;padding:12px;border-bottom:1px solid #dae3ed;font-size:14px}
th{position:sticky;top:0;background:#d9e8ee}code{color:#44657b;user-select:all}td:first-child{color:#00695b;font-weight:600}tr:hover{background:#edf8f7}
</style><header><small>MUZUBI &nbsp; / &nbsp; COORDINACIÓN IFC</small><h1>Solapes volumétricos</h1>"""
        + f"""{r["elementos"]} elementos · {r["pares_con_volumen"]} pares · {r["con_puertos"]} con conexión directa · {r["omitidos"]} omitidos · {r["fallos"]} fallos</header>"""
        + """
<main><p>Revisar cotas, envolventes estimadas y pasos previstos antes de confirmar un conflicto.
Cada fila corresponde a una región. XYZ indica el centro de su caja en metros. Selecciona un GUID para copiarlo.</p>
<select id="grupo" aria-label="Categoría"><option>Sin conexión directa</option><option>Todos</option></select>
<input id="buscar" placeholder="Buscar GUID, clase, archivo o handle" aria-label="Buscar"><b id="total"></b>
<table><thead><tr><th>Grupo</th><th>Elemento A</th><th>Elemento B</th><th>X / Y / Z (m)</th><th>mm³</th></tr></thead><tbody>"""
        + "".join(filas)
        + """</tbody></table></main>
<script>
const rows=Array.from(document.querySelectorAll("tbody tr")), g=document.querySelector("#grupo"), q=document.querySelector("#buscar");
for(const c of new Set(rows.map(r=>r.dataset.cat)))g.add(new Option(c,c));
function filtrar(){
let n=0;
for(const r of rows){
const tipo=g.selectedIndex===0?r.dataset.cat!=="Conexión directa":g.selectedIndex===1||g.value===r.dataset.cat;
r.hidden=!(tipo&&r.textContent.toLowerCase().includes(q.value.trim().toLowerCase()));if(!r.hidden)n++;
}
document.querySelector("#total").textContent=n+" regiones";
}
g.onchange=q.oninput=filtrar;filtrar()
</script></html>"""
    )


if __name__ == "__main__":
    origen, destino = map(Path, sys.argv[1:3])
    revision = Path(sys.argv[3]) if len(sys.argv) > 3 else None
    if destino.resolve() in [p.resolve() for p in (origen, revision) if p]:
        raise ValueError("Indica otra ruta para el informe")
    destino.write_text(
        informe(
            json.loads(origen.read_text(encoding="utf-8")),
            json.loads(revision.read_text(encoding="utf-8")) if revision else None,
        ),
        encoding="utf-8",
    )
