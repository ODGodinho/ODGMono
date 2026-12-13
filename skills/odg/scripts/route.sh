#!/usr/bin/env bash
# route.sh [--root <projeto>] [--json] <caminho>...
#
# Aplica o Routing map do SKILL.md aos caminhos que a tarefa toca e imprime o que ler:
#   runtime: <runtime detectado>
#   MUST   references/pages.md — Pages: path src/Pages/LoginPage.ts
#   SHOULD $$PROJECT_ROOT/node_modules/@odg/chemical-x/AGENTS.md — @odg/chemical-x imported by src/...
# --root: raiz do projeto (padrão: a pasta atual); caminhos relativos partem dela; --json: a mesma resposta em JSON.
# Sai 0; 1 para uso errado; 2 quando a tabela do SKILL.md deixou de ser legível (os problemas vão para o stderr).
# A lógica mora no route.mts (TypeScript rodado direto pelo Bun; sem Bun, pelo Node.js 22.18 ou mais novo).
set -euo pipefail

runtime="$(command -v bun || command -v node || true)"
if [[ -z "$runtime" ]]; then
    printf 'route.sh: instale o Bun (ou o Node.js 22.18+)\n' >&2
    exit 1
fi

exec "$runtime" "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/route.mts" "$@"
