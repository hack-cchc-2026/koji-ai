import crear from "../../backend/files/src/vendor/libredwg-glue.js";
import {
  LibreDwg,
  Dwg_File_Type,
} from "../../backend/files/node_modules/@mlightcad/libredwg-web";
import { extraerPlano } from "../../backend/files/src/plano";
const mod = await WebAssembly.compile(
  await Bun.file(
    "../../backend/files/src/vendor/libredwg-web.wasm",
  ).arrayBuffer(),
);
const lib = await LibreDwg.createByWasmInstance(
  await crear({
    instantiateWasm(i, done) {
      const ins = new WebAssembly.Instance(mod, i);
      done(ins, mod);
      return ins.exports;
    },
  }),
);
const archivo = process.argv[2];
if (!archivo)
  throw Error("Indica la ruta del DWG de canalización del departamento");
const bytes = await Bun.file(archivo).arrayBuffer();
if (
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !==
  "daa8a80f61a1763bf026906ede8b41206dc32fb53e4cdfd219b8f0efc4eac775"
)
  throw Error(
    "Solo para el DWG original. Calibrar antes de usar otros planos.",
  );
const data = lib.dwg_read_data(bytes, Dwg_File_Type.DWG);
const x = extraerPlano(lib.convert(data), "dwg", "AC1027");
lib.dwg_free(data);
const es = x.entidades.filter((e) => /canaliz|Can\._Alum/i.test(e.c));
import { guidIfc } from "../../backend/agentes/src/ifc";

const fecha = new Date().toISOString().slice(0, 19);
let s = (await Bun.file("base.step").text()).replace("FECHA", fecha);
if (x.unidades !== "mm" || x.recintos.length !== 106)
  throw Error(
    "Este ejemplo solo admite la lámina eléctrica de referencia. Revisar escala y origen.",
  );
let id = 24;
const add = (v) => {
  s += "#" + ++id + "=" + v + ";\n";
  return "#" + id;
};
const num = (n) => n.toFixed(8),
  g = (k) => "'" + guidIfc("Mizubi3D-" + k) + "'";
const prof = add("IFCCIRCLEPROFILEDEF(.AREA.,'D20 provisional',$,0.010)");
const up = add("IFCDIRECTION((0.,0.,1.))");
const items = [],
  seen = new Set();
let bodies = 0;
const props = [
  "Estado:Maqueta preliminar - no usar para obra",
  "Fuente:ELECTRICO Canalizacion Dpto.dwg",
  "Escala:1 unidad como metro inferido - DWG declara mm",
  "Diametro:20 mm supuesto - verificar circuitos de 16 y 20 mm",
  "Altura:Eje a 2.50 m supuesto - sin bajadas ni cotas verificadas",
  "Alcance:Vistas en posicion de lamina - sin coordinacion de pisos",
].map((p) => {
  const [a, b] = p.split(":");
  return add("IFCPROPERTYSINGLEVALUE('" + a + "',$,IFCLABEL('" + b + "'),$)");
});
const ps = add(
  "IFCPROPERTYSET(" + g("ps") + ",$,'Mizubi_Supuestos',$,(" + props + "))",
);
for (const e of es) {
  const a = e.geo;
  if (!a || a.cerrada || !["l", "p", "a"].includes(a.k)) continue;
  let pts = [];
  if (a.k === "a") {
    const t = (a.a1 - a.a0 + 2 * Math.PI) % (2 * Math.PI);
    const n = Math.ceil(t / Math.min(Math.PI / 12, Math.sqrt(0.008 / a.r)));
    for (let i = 0; i <= n; i++) {
      const b = a.a0 + (t * i) / n;
      pts.push([a.c[0] + a.r * Math.cos(b), a.c[1] + a.r * Math.sin(b)]);
    }
  } else for (let i = 0; i < a.p.length; i += 2) pts.push(a.p.slice(i, i + 2));
  const solids = [];
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i - 1],
      dx = pts[i][0] - x,
      dy = pts[i][1] - y,
      l = Math.hypot(dx, dy);
    if (l < 0.003) continue;
    const key = [pts[i - 1], pts[i]]
      .map((p) => p.map((v) => v.toFixed(5)).join(","))
      .sort()
      .join("/");
    if (seen.has(key)) continue;
    seen.add(key);
    const pt = add(
      "IFCCARTESIANPOINT((" + num(x + 1051) + "," + num(y + 377) + ",2.5))",
    );
    const dir = add(
      "IFCDIRECTION((" + num(dx / l) + "," + num(dy / l) + ",0.))",
    );
    const ax = add("IFCAXIS2PLACEMENT3D(" + pt + "," + dir + "," + up + ")");
    solids.push(
      add("IFCEXTRUDEDAREASOLID(" + prof + "," + ax + ",#7," + num(l) + ")"),
    );
    bodies++;
  }
  if (!solids.length) continue;
  const shape = add(
    "IFCSHAPEREPRESENTATION(#11,'Body','SweptSolid',(" + solids + "))",
  );
  const rep = add("IFCPRODUCTDEFINITIONSHAPE($,$,(" + shape + "))");
  const loc = add("IFCLOCALPLACEMENT(#20,#9)");
  items.push(
    add(
      "IFCCABLECARRIERSEGMENT(" +
        g(e.h) +
        ",$,'Canalizacion " +
        e.h +
        "','" +
        e.c +
        " - trazado inferido',$," +
        loc +
        "," +
        rep +
        ",'" +
        e.h +
        "',.CONDUITSEGMENT.)",
    ),
  );
}
add(
  "IFCRELCONTAINEDINSPATIALSTRUCTURE(" + g("r") + ",$,$,$,(" + items + "),#21)",
);
add(
  "IFCRELDEFINESBYPROPERTIES(" + g("p") + ",$,$,$,(" + items + ")," + ps + ")",
);
s += "ENDSEC;\nEND-ISO-10303-21;\n";
console.log(items.length, bodies);

const ifc4 = s;
const name = "Mizubi-Revit-2x3.ifc";
const meta = `#90001=IFCPERSON($,$,'Equipo Koji',$,$,$,$,$);
#90002=IFCORGANIZATION($,'Koji AI',$,$,$);
#90003=IFCPERSONANDORGANIZATION(#90001,#90002,$);
#90004=IFCAPPLICATION(#90002,'1.0','Mizubi','Mizubi');
#90005=IFCOWNERHISTORY(#90003,#90004,$,.ADDED.,$,$,$,${Math.floor(Date.now() / 1000)});
#90006=IFCCARTESIANPOINT((0.,0.));
#90007=IFCAXIS2PLACEMENT2D(#90006,$);
`;
s = ifc4
  .replace("IFC4", "IFC2X3")
  .replace("ReferenceView_V1.2", "CoordinationView_V2.0")
  .replace("Mizubi-Electrico-3D.ifc", name)
  .replace("#1=IFCSIUNIT", meta + "#1=IFCSIUNIT")
  .replaceAll("IFCCABLECARRIERSEGMENT(", "IFCBUILDINGELEMENTPROXY(")
  .replaceAll(".CONDUITSEGMENT.", ".ELEMENT.")
  .replace("provisional',$,0.010", "provisional',#90007,0.010")
  .replace(/(=IFC\w+\('[^']{22}',)\$,/g, "$1#90005,");
import { validar } from "./validar";
await validar(ifc4, "IFC4");
await validar(s, "IFC2X3");
await Bun.write("salida/Mizubi-Electrico-3D.ifc", ifc4);
await Bun.write("salida/" + name, s);
