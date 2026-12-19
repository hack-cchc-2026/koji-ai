// En el Worker, wrangler importa los .html como texto (regla "Text" de wrangler.jsonc). Bun, en
// cambio, los toma como un bundle web: para los tests se cargan como texto, igual que en Cloudflare.
// Bun.plugin y no `import { plugin } from "bun"`: ese import cambia los tipos globales (Headers) del typecheck.
Bun.plugin({
  name: "html-como-texto",
  setup(build) {
    build.onLoad({ filter: /\.html$/ }, async ({ path }) => ({
      exports: { default: await Bun.file(path).text() },
      loader: "object",
    }));
  },
});
