// Páginas del inicio de sesión: entrar, cuenta pendiente, error, administración de usuarios y
// conectar un cliente MCP (la usa también koji-ai-mcp, backend/mcp/src/index.ts).
// HTML autocontenido (sin scripts ni recursos externos) que se sirve antes de llegar a Next, así
// que no puede importar globals.css: copia aquí los valores de sus tokens (tema oscuro, y claro
// con prefers-color-scheme), la barra como cajetín y radio 0. Si cambian los tokens, cámbialos aquí.

import { ROLES, type Usuario } from "./usuarios";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const LOGO = `<span class="logo" aria-hidden="true">K</span>`;

const G = `<svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>`;

const ESTILO = `
:root{color-scheme:dark;--fondo:#101317;--superficie:#15191e;--superficie-2:#1c2127;--borde:#242a31;--borde-fuerte:#363d46;
--texto:#ece8df;--texto-2:#aaa69d;--texto-3:#8f8b83;--sobre-claro:#0b0d10;--acento:#8fe3c8;
--ok:#8fe3c8;--aviso:#e69f00;--aviso-fondo:#231c10;--aviso-borde:#7a5a1c;--peligro:#f2777a;--peligro-fondo:#24161a;--peligro-borde:#5a2a30;
--sans:"Archivo",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
--mono:"Red Hat Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:light){:root{color-scheme:light;--fondo:#f3f1ec;--superficie:#fbfaf8;--superficie-2:#ebe8e1;--borde:#dcd8cf;
--borde-fuerte:#b9b4a9;--texto:#17191c;--texto-2:#474b51;--texto-3:#5d6168;--sobre-claro:#fbfaf8;--acento:#0a6c57;--ok:#0a6c57;
--aviso:#8c5a00;--aviso-fondo:#f8eed8;--aviso-borde:#e2bd6e;--peligro:#b3261e;--peligro-fondo:#f9e9e8;--peligro-borde:#e3a29f}}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--fondo);color:var(--texto);font:15px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
body{min-height:100vh;display:flex;flex-direction:column}
.barra{display:flex;align-items:stretch;height:48px;border-bottom:1px solid var(--borde);background:var(--superficie)}
.barra>*{display:flex;align-items:center}
.logo{display:none}
.marca{padding:0 20px;border-right:1px solid var(--borde);font-weight:800;font-stretch:125%;letter-spacing:.04em;text-transform:uppercase}
.sub{padding:0 16px;border-right:1px solid var(--borde);color:var(--texto-3);font-size:11px;font-weight:500;font-stretch:75%;letter-spacing:.09em;text-transform:uppercase}
.barra .der{margin-left:auto;display:flex;gap:16px;align-items:center;padding:0 16px;border-left:1px solid var(--borde);color:var(--texto-2);font-size:13px}
.barra .der:empty{display:none}
.barra a{color:var(--texto-2);text-decoration:none}.barra a:hover{color:var(--texto)}
a:focus-visible,button:focus-visible,select:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
main{flex:1;display:grid;place-items:center;padding:32px 16px}
.caja{width:100%;max-width:400px;background:var(--superficie);border:1px solid var(--borde)}
.caja.ancha{max-width:960px}
.cabeza{padding:12px 16px;display:grid;gap:4px;border-bottom:1px solid var(--borde)}
.rotulo{margin:0;font-size:11px;font-weight:500;font-stretch:75%;letter-spacing:.09em;text-transform:uppercase;color:var(--texto-3)}
h1{margin:0;font-size:18px;line-height:1.3;font-weight:700}
.cuerpo{padding:16px;display:grid;gap:14px}
p{margin:0;color:var(--texto-2)}
.boton{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:10px;height:40px;width:100%;
border:1px solid var(--borde-fuerte);background:transparent;color:var(--texto);font:500 15px var(--sans);cursor:pointer}
.boton:hover{background:var(--superficie-2);border-color:var(--texto-3)}.boton:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
.boton svg{width:18px;height:18px}
.aviso{padding:10px 12px;background:var(--aviso-fondo);border:1px solid var(--aviso-borde);color:var(--aviso)}
.aviso.error{background:var(--peligro-fondo);border-color:var(--peligro-borde);color:var(--peligro)}
.dato{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid var(--borde);font-size:13px}
.dato span:first-child{color:var(--texto-3)}.dato span:last-child{text-align:right;word-break:break-all;font-family:var(--mono)}
.pie{padding:12px 16px;border-top:1px solid var(--borde);font-size:13px;color:var(--texto-3)}
.estado{display:inline-flex;align-items:center;gap:6px}.estado::before{content:"";width:8px;height:8px;background:var(--texto-3)}
.estado.si::before{background:var(--ok)}.estado.no::before{background:var(--aviso)}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;font-size:11px;font-weight:500;font-stretch:75%;letter-spacing:.09em;text-transform:uppercase;color:var(--texto-3);padding:8px 12px;border-bottom:1px solid var(--borde)}
td{padding:10px 12px;border-top:1px solid var(--borde);vertical-align:middle}
.tenue{color:var(--texto-3)}
select{background:var(--fondo);color:var(--texto);border:1px solid var(--borde-fuerte);border-radius:0;height:30px;padding:0 6px;font:13px var(--sans)}
.mini{all:unset;cursor:pointer;height:30px;padding:0 12px;background:var(--texto);color:var(--sobre-claro);font:600 13px var(--sans);display:inline-flex;align-items:center}
.mini:hover{background:var(--texto-2)}.mini:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
.mini:disabled,select:disabled{opacity:.5;cursor:not-allowed}
form.fila{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0}
.fila-botones{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0}
.tabla{overflow-x:auto}
@media (max-width:640px){.ocultable{display:none}.fila-botones{grid-template-columns:1fr}}
`;

function marco(o: { titulo: string; barraDerecha?: string; cuerpo: string }): string {
  return `<!doctype html><html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico"><title>${esc(o.titulo)} · Muzubi</title><style>${ESTILO}</style></head>
<body><header class="barra">${LOGO}<span class="marca">Muzubi</span><span class="sub ocultable">by Koji AI</span><span class="der">${o.barraDerecha ?? ""}</span></header>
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
      titulo: "Entrar a Muzubi",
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
      cuerpo: `<div class="aviso">Un administrador tiene que habilitarla antes de que puedas usar Muzubi.</div>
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
      titulo: `Conectar ${o.cliente} con Muzubi`,
      cuerpo: `<p><b style="color:var(--texto);font-weight:600">${esc(o.cliente)}</b> pide leer con tu cuenta los planos y normas de tus proyectos en Muzubi.</p>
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
