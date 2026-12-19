# koji-ai

Proyecto de hackathon: integración continua y un solo ambiente (producción).

- No crees, modifiques ni borres recursos desde la terminal (Cloudflare ni GitHub). Todo se
  declara en el repo y lo aplica el pipeline.
- Consulta antes de agregar o cambiar infraestructura, configuración o dependencias.
- No hagas commit ni push sin permiso explícito: cada push a `main` despliega a producción.

Antes de tocar infraestructura, deploy o configuración, carga la skill `hackathon-ci`. Para
escribir o revisar código, `karpathy-guidelines`. Ambas están en `.skills/`.
