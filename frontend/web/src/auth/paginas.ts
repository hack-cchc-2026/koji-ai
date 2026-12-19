// Páginas del inicio de sesión: entrar, cuenta pendiente, error, administración de usuarios y
// conectar un cliente MCP (la usa también koji-ai-mcp, backend/mcp/src/index.ts).
// HTML autocontenido (sin scripts ni recursos externos) con los colores de globals.css (neutro
// slate y acento azul) y el logo "K" de la barra superior. Se sirven antes de llegar a Next.

import { ROLES, type Usuario } from "./usuarios";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const LOGO = `<span class="logo" aria-hidden="true">K</span>`;

const G = `<svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>`;

const ESTILO = `
:root{color-scheme:light;--n50:#f8fafc;--n100:#f1f5f9;--n200:#e2e8f0;--n300:#cbd5e1;--n400:#94a3b8;--n500:#64748b;
--n700:#334155;--n900:#0f172a;--a500:#3b82f6;--a600:#2563eb;--ok:#059669;--av:#d97706;--pe:#dc2626;
--sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--n50);color:var(--n900);font:14px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
body{min-height:100vh;display:flex;flex-direction:column}
.barra{display:flex;align-items:center;gap:8px;height:56px;padding:0 24px;border-bottom:1px solid var(--n200);background:#fff}
.logo{display:grid;place-items:center;width:28px;height:28px;border-radius:6px;background:var(--n900);color:#fff;font:600 14px ui-monospace,monospace}
.marca{font-weight:600;letter-spacing:-.01em}.sub{color:var(--n400)}
.barra .der{margin-left:auto;display:flex;gap:16px;align-items:center;color:var(--n500);font-size:13px}
.barra a{color:var(--n700);text-decoration:none}.barra a:hover{color:var(--a600)}
main{flex:1;display:grid;place-items:center;padding:32px 16px}
.caja{width:100%;max-width:400px;background:#fff;border:1px solid var(--n200);border-radius:12px;box-shadow:0 1px 2px rgb(15 23 42/.05)}
.caja.ancha{max-width:960px}
.cabeza{padding:20px 20px 0;display:grid;gap:2px}
.rotulo{margin:0;font-size:12px;font-weight:500;color:var(--n500)}
h1{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em}
.cuerpo{padding:16px 20px 20px;display:grid;gap:14px}
p{margin:0;color:var(--n500)}
.boton{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:10px;height:40px;width:100%;
border-radius:8px;border:1px solid var(--n300);background:#fff;color:var(--n900);font:500 14px var(--sans);cursor:pointer}
.boton:hover{background:var(--n50)}.boton:focus-visible{outline:2px solid var(--a500);outline-offset:2px}
.boton svg{width:18px;height:18px}
.aviso{border-radius:8px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;color:#92400e}
.aviso.error{background:#fef2f2;border-color:#fecaca;color:#991b1b}
.dato{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid var(--n100);font-size:13px}
.dato span:first-child{color:var(--n500)}.dato span:last-child{text-align:right;word-break:break-all}
.pie{padding:12px 20px;border-top:1px solid var(--n100);font-size:12px;color:var(--n500)}
.estado{display:inline-flex;align-items:center;gap:6px}.estado::before{content:"";width:8px;height:8px;border-radius:99px;background:var(--n400)}
.estado.si::before{background:var(--ok)}.estado.no::before{background:var(--av)}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-size:12px;font-weight:500;color:var(--n500);padding:8px 12px;border-bottom:1px solid var(--n200)}
td{padding:10px 12px;border-top:1px solid var(--n100);vertical-align:middle}
.tenue{color:var(--n500)}
select{background:#fff;color:var(--n900);border:1px solid var(--n300);border-radius:6px;height:30px;padding:0 6px;font:13px var(--sans)}
.mini{all:unset;cursor:pointer;height:30px;padding:0 12px;border-radius:6px;background:var(--n900);color:#fff;font:500 13px var(--sans);display:inline-flex;align-items:center}
.mini:hover{background:var(--n700)}
form.fila{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0}
.fila-botones{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0}
.tabla{overflow-x:auto}
@media (max-width:640px){.ocultable{display:none}.fila-botones{grid-template-columns:1fr}}
`;

function marco(o: { titulo: string; barraDerecha?: string; cuerpo: string }): string {
  return `<!doctype html><html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico"><title>${esc(o.titulo)} · Koji</title><style>${ESTILO}</style></head>
<body><header class="barra">${LOGO}<span class="marca">Koji</span><span class="sub ocultable">/ Archivos</span><span class="der">${o.barraDerecha ?? ""}</span></header>
<main>${o.cuerpo}</main></body></html>`;
}

function caja(o: { rotulo: string; titulo: string; cuerpo: string; pie?: string; ancha?: boolean }): string {
  return `<section class="caja${o.ancha ? " ancha" : ""}"><div class="cabeza"><p class="rotulo">${esc(o.rotulo)}</p><h1>${esc(o.titulo)}</h1></div>
<div class="cuerpo">${o.cuerpo}</div>${o.pie ? `<div class="pie">${o.pie}</div>` : ""}</section>`;
}

const PIE = "Acceso solo para el equipo del proyecto. Cada versión queda registrada con la cuenta que la subió.";

export const respuestaHtml = (html: string, status = 200, headers?: HeadersInit) => {
  const h = new Headers(headers);
  h.set("content-type", "text/html; charset=utf-8");
  h.set("cache-control", "no-store");
  h.set("x-frame-options", "DENY");
  h.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self' https://accounts.google.com; frame-ancestors 'none'");
  // same-origin y no no-referrer: con no-referrer el navegador manda `Origin: null` en el POST de
  // /admin y el control de origen lo rechaza. A otros sitios (Google) sigue sin ir el referrer.
  h.set("referrer-policy", "same-origin");
  return new Response(html, { status, headers: h });
};

/** Entrar: un botón que lleva a Google. `error` se muestra arriba. */
export function paginaEntrar(o: { accion: string; error?: string | null }): string {
  return marco({
    titulo: "Entrar",
    barraDerecha: `<span class="ocultable">Planos y normativa del proyecto</span>`,
    cuerpo: caja({
      rotulo: "Coordinación BIM",
      titulo: "Entrar a Koji",
      cuerpo: `${o.error ? `<div class="aviso error">${esc(o.error)}</div>` : ""}
<a class="boton" href="${esc(o.accion)}">${G}Entrar con Google</a>`,
      pie: PIE,
    }),
  });
}

/** La cuenta existe pero un admin todavía no la habilita. */
export function paginaPendiente(o: { correo: string; salir: string }): string {
  return marco({
    titulo: "Cuenta pendiente",
    barraDerecha: `<a href="${esc(o.salir)}">Salir</a>`,
    cuerpo: caja({
      rotulo: "Acceso",
      titulo: "Tu cuenta está pendiente",
      cuerpo: `<div class="aviso">Un administrador tiene que habilitarla antes de que puedas usar Koji.</div>
<div><div class="dato"><span>Cuenta</span><span>${esc(o.correo)}</span></div>
<div class="dato"><span>Estado</span><span class="estado no">Deshabilitada</span></div></div>
<a class="boton" href="${esc(o.salir)}">Entrar con otra cuenta</a>`,
      pie: "Avisa al coordinador del proyecto para que te habilite.",
    }),
  });
}

export function paginaError(o: { mensaje: string; volver?: string }): string {
  return marco({
    titulo: "No se pudo entrar",
    cuerpo: caja({
      rotulo: "Acceso",
      titulo: "No se pudo entrar",
      cuerpo: `<div class="aviso error">${esc(o.mensaje)}</div>${o.volver ? `<a class="boton" href="${esc(o.volver)}">Volver</a>` : ""}`,
    }),
  });
}

/** Conectar un cliente MCP (Claude, ChatGPT) en koji-ai-mcp: consentimiento y, al aceptar, Google. */
export function paginaConectar(o: { cliente: string; dominio?: string; destino: string; local: boolean; handle: string }): string {
  return marco({
    titulo: "Conectar",
    cuerpo: caja({
      rotulo: "Conector MCP",
      titulo: `Conectar ${o.cliente} con Koji`,
      cuerpo: `<p><b style="color:var(--n900);font-weight:600">${esc(o.cliente)}</b> pide leer con tu cuenta los planos y normas de tus proyectos en Koji.</p>
<div>${o.dominio ? `<div class="dato"><span>Cliente verificado</span><span>${esc(o.dominio)}</span></div>` : ""}
<div class="dato"><span>Devuelve el acceso a</span><span>${esc(o.destino)}</span></div></div>
${o.local ? `<div class="aviso">El acceso vuelve a un programa de este computador. Continúa solo si lo abriste tú.</div>` : ""}
<form method="post" action="/authorize" class="fila-botones">
<input type="hidden" name="handle" value="${esc(o.handle)}">
<button class="boton" name="decision" value="no">Cancelar</button>
<button class="boton" name="decision" value="si">${G}Entrar con Google</button></form>`,
      pie: "Solo entran cuentas habilitadas por un admin en la plataforma (/admin).",
    }),
  });
}

/** Administración de cuentas: habilitar y rol. Formularios POST a `accion`. */
export function paginaAdmin(o: { yo: string; usuarios: Usuario[]; accion: string; volver: string; salir: string; aviso?: string | null }): string {
  const opciones = (valores: [string, string][], actual: string) =>
    valores.map(([v, t]) => `<option value="${esc(v)}"${v === actual ? " selected" : ""}>${esc(t)}</option>`).join("");
  const fecha = (t: string | null) => (t ? esc(t.slice(0, 16).replace("T", " ")) : "—");
  const filas = o.usuarios
    .map((u) => {
      const yo = u.correo === o.yo;
      return `<tr><td>${esc(u.correo)}${u.nombre ? `<br><span class="tenue">${esc(u.nombre)}</span>` : ""}</td>
<td><span class="estado ${u.habilitado ? "si" : "no"}">${u.habilitado ? "Habilitada" : "Pendiente"}</span></td>
<td>${fecha(u.ultimo_ingreso)}</td>
<td><form class="fila" method="post" action="${esc(o.accion)}"><input type="hidden" name="correo" value="${esc(u.correo)}">
<select name="rol" aria-label="Rol"${yo ? " disabled" : ""}>${opciones(ROLES.map((r) => [r, r === "admin" ? "Admin" : "Miembro"]), u.rol)}</select>
<select name="habilitado" aria-label="Estado"${yo ? " disabled" : ""}>${opciones([["1", "Habilitada"], ["0", "Deshabilitada"]], u.habilitado ? "1" : "0")}</select>
<button class="mini"${yo ? " disabled" : ""}>Guardar</button></form></td></tr>`;
    })
    .join("");
  const pendientes = o.usuarios.filter((u) => !u.habilitado).length;
  return marco({
    titulo: "Usuarios",
    barraDerecha: `<a href="${esc(o.volver)}">Volver a la plataforma</a><span class="ocultable">${esc(o.yo)}</span><a href="${esc(o.salir)}">Salir</a>`,
    cuerpo: caja({
      ancha: true,
      rotulo: "Administración",
      titulo: pendientes ? `Usuarios · ${pendientes} ${pendientes === 1 ? "pendiente" : "pendientes"}` : "Usuarios",
      cuerpo: `${o.aviso ? `<div class="aviso">${esc(o.aviso)}</div>` : ""}
<p>Cada persona entra con Google y queda pendiente hasta que la habilites.</p>
<div class="tabla"><table><thead><tr><th>Cuenta</th><th>Estado</th><th>Último ingreso (UTC)</th><th>Rol · estado</th></tr></thead>
<tbody>${filas || `<tr><td colspan="4">Todavía no entra nadie.</td></tr>`}</tbody></table></div>`,
      pie: "Los correos de ADMIN_CORREOS (secreto de GitHub) son siempre admin y no se pueden deshabilitar desde aquí.",
    }),
  });
}
