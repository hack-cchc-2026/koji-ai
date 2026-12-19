import { createServer } from "node:http";
import { Readable } from "node:stream";
import { procesar } from "./servidor";

const server = createServer(async (req, res) => {
  try {
    const limite = 15 * 1024 * 1024;
    const partes: Buffer[] = [];
    let n = 0;
    for await (const parte of req) {
      n += parte.length;
      if (n > limite) {
        res.writeHead(413).end();
        return;
      }
      partes.push(parte);
    }
    const r = await procesar(
      new Request("http://cad" + req.url, {
        method: req.method,
        body: n ? Buffer.concat(partes) : undefined,
      }),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    if (r.body) Readable.fromWeb(r.body).pipe(res);
    else res.end();
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(8080, "0.0.0.0");
