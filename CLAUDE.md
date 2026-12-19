# koji-ai

Proyecto de hackathon: integración continua y un solo ambiente (producción).

- No crees, modifiques ni borres recursos desde la terminal (Cloudflare ni GitHub). Todo se
  declara en el repo y lo aplica el pipeline.
- Consulta antes de agregar o cambiar infraestructura, configuración o dependencias.
- No hagas commit ni push sin permiso explícito: cada push a `main` despliega a producción.

Antes de tocar infraestructura, deploy o configuración, carga la skill `hackathon-ci`. Para
escribir o revisar código, `karpathy-guidelines`. Ambas están en `.skills/`.

## Interfaz

Antes de escribir o cambiar UI en `frontend/web`, lee `DESIGN.md`. Usa solo los tokens semánticos
(`bg-superficie`, `text-texto-2`, `border-borde`, `text-meta`…). No escribas colores a mano, valores
arbitrarios de Tailwind (`text-[13px]`), `rounded-*` ni colores por defecto de Tailwind: no existen.
Las diferencias entre versiones usan `diff-*`. El movimiento usa solo los tokens de "Movimiento"
(`--dur-*`, `ease-*`): productivo en el trabajo diario, expresivo solo en los momentos
protagonistas. Si necesitas un token que no existe, propónlo en `DESIGN.md` en vez de inventarlo
en el componente.

