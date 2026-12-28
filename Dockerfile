# SCE — Settlers Couch Edition Single-Container Production Image (PixiJS 8 Isometric PWA + Caddy 2 + Couch Relay + Optional MCP & Workbench)
# Build locally:  docker compose up --build -d
# Multi-arch CI:  docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/mayrd/sce:latest .

# ── Stage 1: Build TypeScript/Vite frontend & MCP bundle ──────────
FROM node:22-bookworm-slim AS builder

WORKDIR /build

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.node.json vite.config.ts vite.mcp.config.ts index.html ./
COPY scripts/validate_assets.mjs scripts/workbench_api.mjs scripts/
COPY src/ src/
COPY assets/ assets/

RUN npm run validate:assets && npm run build && npm run build:mcp

# ── Stage 2: Grab Caddy 2 binary ──────────────────────────────────
FROM caddy:2-alpine AS caddy-bin

# ── Stage 3: Ubuntu 24.04 Runtime (Caddy 2 + Node 22 + Blender 4.0) ──
FROM ubuntu:24.04

LABEL org.opencontainers.image.title="Settlers Couch Edition (SCE)" \
      org.opencontainers.image.description="Mobile Isometric RTS with 2–4 Player Couch Co-op, AI, MCP Server & Optional Studio Asset Workbench — PixiJS 8 + Preact PWA" \
      org.opencontainers.image.source="https://github.com/mayrd/sce" \
      org.opencontainers.image.licenses="ISC"

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      dumb-init \
      wget \
      python3 \
      python3-numpy \
      python3-scipy \
      python3-pil \
      blender \
    && rm -rf /var/lib/apt/lists/*

COPY --from=caddy-bin /usr/bin/caddy /usr/bin/caddy
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /build/dist/ /usr/share/caddy/
COPY --from=builder /build/dist-mcp/sce-mcp.mjs /opt/sce/sce-mcp.mjs
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY scripts/mp-relay.mjs /opt/sce/mp-relay.mjs
COPY scripts/workbench_api.mjs /opt/sce/workbench_api.mjs
COPY scripts/workbench-server.mjs /opt/sce/workbench-server.mjs
COPY scripts/docker-entrypoint.sh /opt/sce/docker-entrypoint.sh
COPY pipeline/ /opt/sce/workbench/pipeline/
COPY art_src/materials/ /opt/sce/workbench/art_src/materials/
COPY scripts/iso_sprites/building_anim_specs.json /opt/sce/workbench/scripts/iso_sprites/building_anim_specs.json

RUN chmod +x /opt/sce/docker-entrypoint.sh \
    && mkdir -p /config/caddy /data/caddy /opt/sce/workbench/art_src/meshes /opt/sce/workbench/art_cache /opt/sce/workbench/assets \
    && ln -s /usr/share/caddy/sprites /opt/sce/workbench/assets/sprites

ENV XDG_CONFIG_HOME=/config \
    XDG_DATA_HOME=/data \
    RELAY_HOST=127.0.0.1 \
    RELAY_PORT=8767 \
    MCP_ENABLED=false \
    MCP_HOST=127.0.0.1 \
    MCP_PORT=8768 \
    WORKBENCH_ENABLED=false \
    WORKBENCH_HOST=127.0.0.1 \
    WORKBENCH_PORT=8769 \
    WORKBENCH_ROOT=/opt/sce/workbench

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:80/healthz || exit 1

EXPOSE 80

ENTRYPOINT ["dumb-init", "--"]
CMD ["/opt/sce/docker-entrypoint.sh"]