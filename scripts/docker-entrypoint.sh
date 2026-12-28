#!/bin/sh
set -eu

node /opt/sce/mp-relay.mjs &

case "${WORKBENCH_ENABLED:-false}" in
  true|1|yes|on|TRUE|YES|ON)
    node /opt/sce/workbench-server.mjs &
    ;;
  *)
    echo "Asset Workbench disabled (set WORKBENCH_ENABLED=true to enable)"
    ;;
esac

case "${MCP_ENABLED:-false}" in
  true|1|yes|on|TRUE|YES|ON)
    node /opt/sce/sce-mcp.mjs &
    ;;
  *)
    echo "MCP server disabled (set MCP_ENABLED=true to enable)"
    ;;
esac

echo "SCE single-port gateway listening on :80 (/, /healthz, /ws, /mcp, /workbench, /api/workbench/*)"
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
