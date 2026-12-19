FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY src/plano.ts src/geometria.ts src/texto-cad.ts ./src/
COPY scripts/memoria-wasm.mjs ./scripts/
COPY container/ ./container/
RUN bun build container/http.ts --target=node --outfile=lector.mjs

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/lector.mjs ./
COPY --from=build /app/node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm ./node_modules/@mlightcad/libredwg-web/wasm/
USER node
EXPOSE 8080
CMD ["node", "--max-old-space-size=480", "lector.mjs"]
