SHELL := /bin/bash

WEB := frontend/web
API := backend/orchestrator
MCP := backend/mcp
FILES := backend/files
AGENTES := backend/agentes

.PHONY: help install dev test lint fmt cf-preview cf-login mcp-dev infra migrate deploy secretos diagrams

help: ## Mostrar comandos disponibles
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Instalar dependencias de web, orchestrator, archivos, agentes y mcp
	cd $(WEB) && bun install
	cd $(API) && uv sync
	cd $(FILES) && bun install
	cd $(AGENTES) && bun install
	cd $(MCP) && bun install

dev: ## Local: Next (:3000) + Granian (:8080) + archivos (:8787) + agentes (:8789) + MCP (:8788/mcp)
	cd $(FILES) && bunx wrangler d1 migrations apply koji-ai-db --local
	@echo "Levantando web (:3000), orchestrator (:8080), archivos (:8787), agentes (:8789) y MCP (:8788/mcp)... Ctrl+C para detener."
	@trap 'kill 0' INT TERM EXIT; \
		(cd $(WEB) && bun run dev) & \
		(cd $(API) && uv run poe dev) & \
		(cd $(FILES) && bun run dev) & \
		(cd $(AGENTES) && bun run dev) & \
		(until curl -sf -o /dev/null http://localhost:8787/api/archivos/proyectos; do sleep 1; done; \
			cd $(MCP) && bun run dev) & \
		wait

test: ## Tests de web (login), orchestrator, archivos, agentes y mcp
	cd $(WEB) && bun run test
	cd $(API) && uv run poe test
	cd $(FILES) && bun run test
	cd $(AGENTES) && bun run test
	cd $(MCP) && bun run build:ui && bun test

lint: ## Lint de web, orchestrator, archivos y agentes, typecheck del mcp
	cd $(WEB) && bun run lint
	cd $(API) && uv run poe lint
	cd $(FILES) && bun run lint
	cd $(AGENTES) && bun run lint
	cd $(MCP) && bun run typecheck

fmt: ## Formatear el orchestrator
	cd $(API) && uv run poe fmt

cf-preview: ## Probar los Workers en local (:3000)
	cd $(WEB) && bunx opennextjs-cloudflare build
	cd $(FILES) && bunx wrangler d1 migrations apply koji-ai-db --local
	@trap 'kill 0' INT TERM EXIT; \
		(cd $(API) && uv run poe cf-dev) & \
		(cd $(FILES) && bun run dev) & \
		(cd $(AGENTES) && bun run dev) & \
		(cd $(WEB) && bunx wrangler dev --port 3000) & \
		wait

mcp-dev: ## Servidor MCP en local (:8788/mcp)
	cd $(MCP) && bun run dev

cf-login: ## Iniciar sesión en Cloudflare
	cd $(WEB) && bunx wrangler login

# Mismos pasos que corre CI (.github/workflows/deploy-cloudflare.yml): infra, migrate, deploy, secretos.

infra: ## Crear la base D1 si no existe (idempotente)
	infra/bootstrap.sh

migrate: ## Aplicar las migraciones de D1
	cd $(API) && bunx wrangler@4.171.0 d1 migrations apply koji-ai-db --remote

deploy: ## Desplegar API, archivos, agentes, web y mcp; lee APP_* y HTTP_TIMEOUT del entorno
	infra/vars.sh > /dev/null
	cd $(API) && uv run poe deploy $$(../../infra/vars.sh)
	cd $(FILES) && bunx wrangler deploy
	cd $(AGENTES) && bunx wrangler deploy
	cd $(WEB) && bun run deploy
	cd $(MCP) && bun run deploy

secretos: ## Subir los secrets que estén en el entorno (ver infra/secretos.sh)
	infra/secretos.sh

diagrams: ## Regenerar los diagramas de arquitectura (requiere d2)
	@for f in docs/architecture/[!_]*.d2; do d2 $$f $${f%.d2}.svg; done
