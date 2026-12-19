import * as W from "web-ifc";
export async function validar(s: string, esquema: string) {
  const api = new W.IfcAPI();
  await api.Init();
  const model = api.OpenModel(new TextEncoder().encode(s));
  if (model < 0) throw Error("IFC ilegible");
  try {
    let n = 0,
      b = 0;
    api.StreamAllMeshes(model, (m) => {
      if (m.geometries.size()) n++;
      for (let i = 0; i < m.geometries.size(); i++) {
        const geo = api.GetGeometry(
          model,
          m.geometries.get(i).geometryExpressID,
        );
        if (geo.GetIndexDataSize() > 0) b++;
        geo.delete();
      }
    });
    console.log(api.GetModelSchema(model), n, "elementos", b, "mallas");
    if (
      api.GetModelSchema(model) !== esquema ||
      n !== 658 ||
      b !== 2576 ||
      s.includes("=IFCSPACE(")
    )
      throw Error("Resultado distinto al caso de referencia");
  } finally {
    api.CloseModel(model);
  }
}
if (import.meta.main) {
  for (const [file, esquema] of [
    ["Mizubi-Electrico-3D.ifc", "IFC4"],
    ["Mizubi-Revit-2x3.ifc", "IFC2X3"],
  ])
    await validar(await Bun.file("ejemplo/" + file).text(), esquema);
}
