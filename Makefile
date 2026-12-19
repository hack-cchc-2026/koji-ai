SHELL := /bin/bash

WEB := frontend/web
API := backend/orchestrator
MCP := backend/mcp

.PHONY: help install dev test lint fmt cf-preview cf-login mcp-dev infra migrate deploy secretos diagrams

help: ## Mostrar comandos disponibles
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Instalar dependencias de web, orchestrator y mcp
	cd $(WEB) && bun install
	cd $(API) && uv sync
	cd $(MCP) && bun install

dev: ## Local: Next (:3000) + Granian (:8080)
	@echo "Levantando web (:3000) y orchestrator (:8080)... Ctrl+C para detener."
	@trap 'kill 0' INT TERM EXIT; \
		(cd $(WEB) && bun run dev) & \
		(cd $(API) && uv run poe dev) & \
		wait

test: ## Tests del orchestrator y del mcp
	cd $(API) && uv run poe test
	cd $(MCP) && bun test

lint: ## Lint de web y orchestrator, typecheck del mcp
	cd $(WEB) && bun run lint
	cd $(API) && uv run poe lint
	cd $(MCP) && bun run typecheck

fmt: ## Formatear el orchestrator
	cd $(API) && uv run poe fmt

cf-preview: ## Probar los dos Workers en local (:3000)
	cd $(WEB) && bunx opennextjs-cloudflare build
	@trap 'kill 0' INT TERM EXIT; \
		(cd $(API) && uv run poe cf-dev) & \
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

deploy: ## Desplegar API, web y mcp; lee APP_* y HTTP_TIMEOUT del entorno
	infra/vars.sh > /dev/null
	cd $(API) && uv run poe deploy $$(../../infra/vars.sh)
	cd $(WEB) && bun run deploy
	cd $(MCP) && bun run deploy

secretos: ## Subir los secrets que estén en el entorno (ver infra/secretos.sh)
	infra/secretos.sh

diagrams: ## Regenerar los diagramas de arquitectura (requiere d2)
	@for f in docs/architecture/[!_]*.d2; do d2 $$f $${f%.d2}.svg; done
