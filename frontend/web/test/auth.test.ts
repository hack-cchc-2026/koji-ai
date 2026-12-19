// Pruebas del inicio de sesión (src/auth): sesión firmada, cuentas, Google y acceso, sin red.
// La tabla usuarios corre en SQLite en memoria con la misma migración que va a D1.
// Corre con `bun test` (fuera de tsconfig: usa los tipos de Bun, no los de Next).

import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { controlarAcceso } from "../src/auth/acceso";
import { personaDeGoogle, urlGoogle } from "../src/auth/google";
import { paginaAdmin, paginaConectar, paginaEntrar } from "../src/auth/paginas";
import { COOKIE_SESION, firmar, leerCookie, verificar } from "../src/auth/sesion";
import {
  actualizarUsuario,
  correosAdmin,
  leerUsuario,
  listarUsuarios,
  registrarIngreso,
  validarCambios,
  type BaseUsuarios,
} from "../src/auth/usuarios";

const MIGRACION = readFileSync(new URL("../../../backend/orchestrator/migrations/0003_usuarios.sql", import.meta.url), "utf8");

/** D1 falsa sobre SQLite: solo lo que usa usuarios.ts. */
function baseFalsa(): BaseUsuarios {
  const db = new Database(":memory:");
  db.run(MIGRACION);
  return {
    prepare(sql: string) {
      const st = db.prepare(sql);
      return {
        bind: (...v: unknown[]) => ({
          first: async <T>() => (st.get(...(v as never[])) as T) ?? null,
          all: async <T>() => ({ results: st.all(...(v as never[])) as T[] }),
          run: async () => st.run(...(v as never[])),
        }),
      };
    },
  };
}

describe("sesión firmada", () => {
  it("lee lo que firmó, y nada si cambian un byte, la clave o venció", async () => {
    const t = Date.parse("2026-12-08T10:00:00Z");
    const v = await firmar({ correo: "ana@obra.cl" }, "clave", 60, t);
    expect(await verificar(v, "clave", t + 1000)).toMatchObject({ correo: "ana@obra.cl" });
    expect(await verificar(v, "otra", t)).toBeNull();
    expect(await verificar(v, "clave", t + 61_000)).toBeNull();
    const [cuerpo, firma] = v.split(".");
    const otro = await firmar({ correo: "admin@x.cl" }, "otra", 60, t);
    expect(await verificar(`${otro.split(".")[0]}.${firma}`, "clave", t)).toBeNull();
    expect(await verificar(`${cuerpo}.${firma.slice(0, -1)}x`, "clave", t)).toBeNull();
    expect(await verificar(null, "clave", t)).toBeNull();
  });

  it("lee una cookie entre otras", () => {
    const r = new Request("https://x", { headers: { cookie: `a=1; ${COOKIE_SESION}=abc.def; b=2` } });
    expect(leerCookie(r, COOKIE_SESION)).toBe("abc.def");
    expect(leerCookie(r, "nada")).toBeNull();
  });
});

describe("cuentas", () => {
  it("la primera vez entra como miembro deshabilitado; volver a entrar no la habilita", async () => {
    const db = baseFalsa();
    const u = await registrarIngreso(db, { correo: " Ana@Obra.cl ", nombre: "Ana" }, new Set());
    expect(u).toMatchObject({ correo: "ana@obra.cl", rol: "miembro", habilitado: false });
    const otra = await registrarIngreso(db, { correo: "ana@obra.cl", nombre: "Ana P." }, new Set());
    expect(otra).toMatchObject({ nombre: "Ana P.", habilitado: false });
  });

  it("ADMIN_CORREOS entra como admin habilitado y no se puede degradar", async () => {
    const db = baseFalsa();
    const admins = correosAdmin("jefe@koji.cl, otro@koji.cl\nmal");
    expect([...admins]).toEqual(["jefe@koji.cl", "otro@koji.cl"]);
    expect(await registrarIngreso(db, { correo: "jefe@koji.cl", nombre: null }, admins)).toMatchObject({ rol: "admin", habilitado: true });
    expect(await actualizarUsuario(db, "jefe@koji.cl", { habilitado: false }, admins)).toMatch(/ADMIN_CORREOS/);
    expect((await leerUsuario(db, "jefe@koji.cl"))?.habilitado).toBe(true);
  });

  it("un admin habilita y la lista pone primero a los pendientes", async () => {
    const db = baseFalsa();
    await registrarIngreso(db, { correo: "a@x.cl", nombre: null }, new Set(), new Date("2026-12-01T00:00:00Z"));
    await registrarIngreso(db, { correo: "b@x.cl", nombre: null }, new Set(), new Date("2026-12-02T00:00:00Z"));
    expect(await actualizarUsuario(db, "a@x.cl", { habilitado: true }, new Set())).toMatchObject({ habilitado: true });
    expect((await listarUsuarios(db)).map((u) => u.correo)).toEqual(["b@x.cl", "a@x.cl"]);
    expect(await actualizarUsuario(db, "nadie@x.cl", { habilitado: true }, new Set())).toBe("No existe esa cuenta.");
  });

  it("el formulario solo acepta roles conocidos", () => {
    expect(validarCambios({ rol: "admin", habilitado: "1" })).toEqual({ rol: "admin", habilitado: true });
    expect(validarCambios({ rol: "dios" })).toMatch(/Rol desconocido/);
  });
});

describe("Google", () => {
  const cliente = { clientId: "id", clientSecret: "secreto" };

  it("pide solo correo y nombre, con PKCE", async () => {
    const u = new URL(await urlGoogle({ cliente, vuelta: "https://w/auth/callback", state: "s", verificador: "v" }));
    expect(u.searchParams.get("scope")).toBe("openid email profile");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("state")).toBe("s");
  });

  it("acepta solo correos verificados", async () => {
    const respuestas = (perfil: unknown) =>
      (async (url: string | URL | Request) =>
        String(url).includes("token") ? Response.json({ access_token: "t" }) : Response.json(perfil)) as unknown as typeof fetch;
    const o = { cliente, vuelta: "https://w/auth/callback", codigo: "c", verificador: "v" };
    expect(await personaDeGoogle(o, respuestas({ email: "Ana@Gmail.com", email_verified: true, name: "Ana" }))).toEqual({
      correo: "ana@gmail.com",
      nombre: "Ana",
    });
    await expect(personaDeGoogle(o, respuestas({ email: "x@y.cl", email_verified: false }))).rejects.toThrow(/verificado/);
  });
});

describe("páginas", () => {
  it("escapan lo que viene de afuera", () => {
    expect(paginaEntrar({ accion: "/auth/google", error: "<b>" })).toContain("&lt;b&gt;");
    // El nombre del cliente MCP lo elige quien registra el cliente (DCR): no es de confianza.
    const conectar = paginaConectar({ cliente: "<script>alert(1)</script>", destino: "x", local: true, handle: '"><x' });
    expect(conectar).not.toContain("<script>alert");
    expect(conectar).toContain("&lt;script&gt;");
    const u = { correo: '"><script>', nombre: null, rol: "miembro" as const, habilitado: false, creado_en: "", ultimo_ingreso: null };
    expect(paginaAdmin({ yo: "a", usuarios: [u], accion: "/admin", volver: "/", salir: "/salir" })).not.toContain("<script>");
    expect(paginaAdmin({ yo: "a", usuarios: [], accion: "/admin", volver: "/", salir: "/salir" })).toContain("Todavía no entra nadie.");
  });
});

describe("acceso a la plataforma (koji-ai-web)", () => {
  const WEB = "https://koji-ai-web.example";
  const configurado = (db: BaseUsuarios) => ({ DB: db, GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s", SESION_CLAVE: "k" });
  const pedir = async (ruta: string, correo?: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers);
    if (correo) h.set("cookie", `${COOKIE_SESION}=${await firmar({ correo }, "k", 60)}`);
    return new Request(`${WEB}${ruta}`, { ...init, headers: h });
  };

  it("sin secretos se cierra", async () => {
    expect((await controlarAcceso(await pedir("/"), { DB: baseFalsa() })).respuesta?.status).toBe(503);
  });

  it("sin sesión: la página va a /login y la API responde 401; KOJI_LOCAL solo vale en localhost", async () => {
    const env = configurado(baseFalsa());
    expect((await controlarAcceso(await pedir("/"), env)).respuesta?.headers.get("location")).toBe("/login");
    expect((await controlarAcceso(await pedir("/api/archivos/proyectos"), env)).respuesta?.status).toBe(401);
    expect((await controlarAcceso(await pedir("/"), { ...env, KOJI_LOCAL: "1" })).respuesta?.status).toBe(302);
    const local = new Request("http://localhost:3000/");
    expect((await controlarAcceso(local, { KOJI_LOCAL: "1" })).usuario?.correo).toBe("u-nicolas");
  });

  it("cuenta pendiente no pasa; habilitada sí; deshabilitarla corta la sesión", async () => {
    const db = baseFalsa();
    await registrarIngreso(db, { correo: "ana@obra.cl", nombre: null }, new Set());
    const env = configurado(db);
    expect((await controlarAcceso(await pedir("/", "ana@obra.cl"), env)).respuesta?.status).toBe(403);
    await actualizarUsuario(db, "ana@obra.cl", { habilitado: true }, new Set());
    expect((await controlarAcceso(await pedir("/", "ana@obra.cl"), env)).usuario?.correo).toBe("ana@obra.cl");
    expect((await controlarAcceso(await pedir("/admin", "ana@obra.cl"), env)).respuesta?.status).toBe(403);
    await actualizarUsuario(db, "ana@obra.cl", { habilitado: false }, new Set());
    expect((await controlarAcceso(await pedir("/", "ana@obra.cl"), env)).respuesta?.status).toBe(403);
  });

  it("el admin guarda solo desde su propio sitio", async () => {
    const db = baseFalsa();
    const env = { ...configurado(db), ADMIN_CORREOS: "jefe@koji.cl" };
    await registrarIngreso(db, { correo: "jefe@koji.cl", nombre: null }, correosAdmin(env.ADMIN_CORREOS));
    await registrarIngreso(db, { correo: "ana@obra.cl", nombre: null }, new Set());
    const enviar = async (origin: string, sitio: string, habilitado = "1") =>
      controlarAcceso(
        await pedir("/admin", "jefe@koji.cl", {
          method: "POST",
          headers: { origin, "sec-fetch-site": sitio, "content-type": "application/x-www-form-urlencoded" },
          body: `correo=ana%40obra.cl&habilitado=${habilitado}&rol=miembro`,
        }),
        env,
      );
    expect((await enviar("https://malo.example", "cross-site")).respuesta?.status).toBe(403);
    // Otro sitio con Referrer-Policy no-referrer también manda Origin: null; Sec-Fetch-Site lo delata.
    expect((await enviar("null", "cross-site")).respuesta?.status).toBe(403);
    expect((await leerUsuario(db, "ana@obra.cl"))?.habilitado).toBe(false);
    expect((await enviar(WEB, "same-origin")).respuesta?.status).toBe(302);
    expect((await leerUsuario(db, "ana@obra.cl"))?.habilitado).toBe(true);
    // Lo que manda el navegador si la página no envía el origen: Origin null, pero mismo sitio.
    expect((await enviar("null", "same-origin", "0")).respuesta?.status).toBe(302);
    expect((await leerUsuario(db, "ana@obra.cl"))?.habilitado).toBe(false);
  });

  it("las páginas no piden al navegador ocultar el origen (si no, /admin no guarda)", async () => {
    const r = await controlarAcceso(await pedir("/login"), configurado(baseFalsa()));
    expect(r.respuesta?.headers.get("referrer-policy")).toBe("same-origin");
  });
});
