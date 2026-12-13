#!/usr/bin/env bash
# review.sh <outdir> [all|staged|commits|delta]
#
# Escreve <outdir>/index.md (escopo, tabela, pacotes, partes),
# <outdir>/part-N.md (diffs, cortados só em fronteira de arquivo) e
# <outdir>/state (modo, base e o tree que a revisão viu, para a re-revisão).
# Padrão do <outdir>: .odg/<branch>/review (a pasta .odg/ fica fora do diff e do versionamento).
#
# Um único `git diff` por modo, com par fixo de refs:
#   all      merge-base -> working tree (+ untracked)      [padrão]
#   staged   HEAD       -> índice
#   commits  merge-base -> HEAD
#   delta    tree gravado no state da revisão anterior -> working tree (+ untracked)
#
# Knobs: REVIEW_BASE, REVIEW_CONTEXT_LINES (1), REVIEW_MAX_DIFF_LINES_PER_FILE (1200),
#        REVIEW_MAX_LINES_PER_PART (1500), REVIEW_MAX_FILES (200).
# REVIEW_DEPS_NOTE (posto pelo review-task.sh): texto da seção Dependencies do index.md.
# REVIEW_BRANCH (posto pelo review-task.sh): nome da branch no título, quando o HEAD está destacado.
# REVIEW_PREV_STATE=<arquivo>: no modo delta, lê o tree anterior desse state em vez de <outdir>/state
#   (cada rodada na sua pasta).
set -euo pipefail

OUTDIR="${1:?usage: review.sh <outdir> [all|staged|commits|delta]}"
MODE="${2:-all}"

case "$MODE" in
    all|staged|commits|delta) ;;
    *)
        printf 'review.sh: modo inválido "%s" (all|staged|commits|delta)\n' "$MODE" >&2
        exit 2
        ;;
esac

ROOT_DIR="$(git rev-parse --show-toplevel)"
cd "$ROOT_DIR"

# Estes knobs alimentam flags do git (`--unified=N`). Um valor não-numérico
# faz o git falhar e o diff desaparecer do relatório sem aviso, então o
# fallback é explícito e vai para stderr.
require_positive_int() {
    local name="$1"
    local value="$2"
    local fallback="$3"

    if [[ "$value" =~ ^[0-9]+$ ]]; then
        printf '%s' "$value"
        return
    fi

    printf 'review.sh: %s inválido (%s); usando %s\n' "$name" "$value" "$fallback" >&2
    printf '%s' "$fallback"
}

CONTEXT_LINES="$(require_positive_int REVIEW_CONTEXT_LINES "${REVIEW_CONTEXT_LINES:-1}" 1)"
MAX_DIFF_LINES_PER_FILE="$(require_positive_int REVIEW_MAX_DIFF_LINES_PER_FILE \
    "${REVIEW_MAX_DIFF_LINES_PER_FILE:-1200}" 1200)"
MAX_LINES_PER_PART="$(require_positive_int REVIEW_MAX_LINES_PER_PART "${REVIEW_MAX_LINES_PER_PART:-1500}" 1500)"
MAX_FILES="$(require_positive_int REVIEW_MAX_FILES "${REVIEW_MAX_FILES:-200}" 200)"

IGNORE_REGEX='(^yarn.lock$|^pnpm-lock.yaml$|^package-lock.json$|^\.odg/|^dist/|^.next/|^coverage/|^.turbo/|^.git/'
IGNORE_REGEX+='|^.yarn/|\.snap$|\.min\.|bun.lock$|bun.lockb$|.yarn|^\.claude/)'

choose_base_ref() {
    if [[ -n "${REVIEW_BASE:-}" ]]; then
        printf '%s' "$REVIEW_BASE"
        return
    fi

    local candidate

    for candidate in origin/main origin/master origin/develop upstream/main upstream/master \
        main master develop HEAD~1; do
        if git rev-parse --verify --quiet "$candidate" >/dev/null; then
            printf '%s' "$candidate"
            return
        fi
    done

    # Repositório com um único commit: nada commitado para comparar,
    # mas o modo `all` ainda cobre índice + working tree.
    printf 'HEAD'
}

BASE_REF="$(choose_base_ref)"

MERGE_BASE="$(
    git merge-base "$BASE_REF" HEAD 2>/dev/null \
    || git rev-parse "$BASE_REF"
)"

# Tree do working tree inteiro (rastreados e não rastreados, respeitando o .gitignore), montado num
# índice temporário: o índice real, as refs e os arquivos não mudam.
snapshot_tree() {
    local dir tree
    dir="$(mktemp -d)"
    GIT_INDEX_FILE="$dir/index" git read-tree HEAD
    GIT_INDEX_FILE="$dir/index" git add -A
    GIT_INDEX_FILE="$dir/index" git rm -r -q --cached --ignore-unmatch .odg
    tree="$(GIT_INDEX_FILE="$dir/index" git write-tree)"
    rm -rf "$dir"
    printf '%s' "$tree"
}

# O tree que esta revisão vê; vai para o state e é a base do próximo `delta`.
reviewed_tree() {
    local dir tree
    case "$MODE" in
        all|delta) snapshot_tree ;;
        staged)
            dir="$(mktemp -d)"
            cp "$(git rev-parse --git-path index)" "$dir/index"
            tree="$(GIT_INDEX_FILE="$dir/index" git write-tree)"
            rm -rf "$dir"
            printf '%s' "$tree"
            ;;
        commits) git rev-parse 'HEAD^{tree}' ;;
    esac
}

PREVIOUS_TREE=""
if [[ "$MODE" == "delta" ]]; then
    PREVIOUS_STATE="${REVIEW_PREV_STATE:-$OUTDIR/state}"
    if [[ -f "$PREVIOUS_STATE" ]]; then
        PREVIOUS_TREE="$(sed -n 's/^tree=//p' "$PREVIOUS_STATE" | awk 'NR == 1')"
    fi
    if [[ -z "$PREVIOUS_TREE" ]] || ! git cat-file -e "${PREVIOUS_TREE}^{tree}" 2> /dev/null; then
        printf 'review.sh: o modo delta precisa do state de uma revisão anterior (%s); ' "$PREVIOUS_STATE" >&2
        printf 'rode antes o modo all, staged ou commits\n' >&2
        exit 2
    fi
fi
REVIEWED_TREE="$(reviewed_tree)"

# O único ponto que decide o par de refs. Tudo (name-status, numstat, patch)
# passa por aqui, então um arquivo nunca mostra "só um lado".
gdiff() {
    case "$MODE" in
        all)     git -c core.quotePath=false diff --find-renames --find-copies --no-ext-diff "$MERGE_BASE" "$@" ;;
        staged)  git -c core.quotePath=false diff --cached --find-renames --find-copies --no-ext-diff HEAD "$@" ;;
        commits) git -c core.quotePath=false diff --find-renames --find-copies --no-ext-diff "$MERGE_BASE" HEAD "$@" ;;
        delta)
            git -c core.quotePath=false diff --find-renames --find-copies --no-ext-diff \
                "$PREVIOUS_TREE" "$REVIEWED_TREE" "$@"
            ;;
    esac
}

UNTRACKED=""
if [[ "$MODE" == "all" ]]; then
    # .odg/ guarda os artefatos da própria revisão: fica fora até da lista de ignorados.
    UNTRACKED="$(git -c core.quotePath=false ls-files --others --exclude-standard | grep -v '^\.odg/' || true)"
fi

is_untracked_file() {
    [[ -n "$UNTRACKED" ]] || return 1
    grep -Fqx -- "$1" <<< "$UNTRACKED"
}

# Linhas `status<TAB>old<TAB>new`. `old` vazio quando não é rename/copy.
# Untracked entra como `A` só no modo `all`.
NAME_STATUS="$(
    {
        gdiff --name-status
        if [[ -n "$UNTRACKED" ]]; then
            # Uma linha por arquivo: sem aspas, um nome com espaço viraria dois caminhos inexistentes.
            awk '{ print "A\t" $0 }' <<< "$UNTRACKED"
        fi
    } | awk -F'\t' 'BEGIN { OFS = "\t" }
        NF == 0 { next }
        $1 ~ /^[RC]/ { print $1, $2, $3; next }
        { print $1, "", $2 }'
)"

status_of()      { awk -F'\t' -v f="$1" '$3 == f { print substr($1, 1, 1); exit }' <<< "$NAME_STATUS"; }
rename_source()  { awk -F'\t' -v f="$1" '$3 == f { print $2; exit }' <<< "$NAME_STATUS"; }

# Renomeio puro (R100/C100): conteúdo idêntico, nada para revisar dentro.
PURE_RENAME_PAIRS="$(awk -F'\t' '$1 == "R100" || $1 == "C100" { print $2 "\t" $3 }' <<< "$NAME_STATUS" | sort)"

is_ignored_file() {
    git check-ignore -q "$1" || [[ "$1" =~ $IGNORE_REGEX ]]
}

# Arquivos com conteúdo para revisar: nem renomeio puro, nem ignorado, nem diretório.
REVIEWABLE_FILES="$(
    awk -F'\t' '!($1 == "R100" || $1 == "C100") { print $3 }' <<< "$NAME_STATUS" \
    | while IFS= read -r f; do
        [[ -z "$f" || -d "$f" ]] && continue
        if is_ignored_file "$f"; then continue; fi
        printf '%s\n' "$f"
    done
)"

IGNORED_FILES="$(
    awk -F'\t' '{ print $3 }' <<< "$NAME_STATUS" \
    | while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        if is_ignored_file "$f"; then printf '%s\n' "$f"; fi
    done
)"

# Pathspec old+new para o git detectar o rename no diff por arquivo.
PATHSPEC=()
resolve_pathspec() {
    local old
    old="$(rename_source "$1")"
    if [[ -n "$old" && "$old" != "$1" ]]; then
        PATHSPEC=("$old" "$1")
    else
        PATHSPEC=("$1")
    fi
}

numstat_for_file() {
    local file="$1"

    if is_untracked_file "$file"; then
        { git diff --no-index --numstat -- /dev/null "$file" || true; } \
            | awk 'NR == 1 { print $1 "\t" $2 }'
        return
    fi

    resolve_pathspec "$file"
    gdiff --numstat -- "${PATHSPEC[@]}" | awk 'NR == 1 { print $1 "\t" $2 }'
}

# Descarta o cabeçalho do patch mantendo tudo a partir do primeiro `@@`.
# Filtrar por prefixo (`--- `, `+++ `) apagaria linhas de CONTEÚDO cujo texto
# começa com `--`/`++`. `Binary files ... differ` não tem `@@` e precisa sobreviver.
strip_diff_headers() {
    awk '
        /^Binary files / { print; next }
        /^@@/ { body = 1 }
        body { print }
    '
}

# Usa awk em vez de `head`: `head` fecha o pipe e o SIGPIPE derrubaria o
# script sob `pipefail`.
cap_patch_lines() {
    local out="$1"
    local total
    total="$(printf '%s\n' "$out" | awk 'END { print NR }')"

    if (( total <= MAX_DIFF_LINES_PER_FILE )); then
        printf '%s' "$out"
        return
    fi

    printf '%s\n' "$out" | awk -v n="$MAX_DIFF_LINES_PER_FILE" 'NR <= n'
    printf '... [truncated: %s of %s lines]' "$MAX_DIFF_LINES_PER_FILE" "$total"
}

patch_for_file() {
    resolve_pathspec "$1"
    cap_patch_lines "$(gdiff --unified="$CONTEXT_LINES" -- "${PATHSPEC[@]}" | strip_diff_headers)"
}

# Conteúdo do lado "novo" do arquivo, no escopo do modo. É o que o revisor
# também deve ler quando o relatório marca NEW FILE.
read_new_side() {
    case "$MODE" in
        all|delta) cat -- "$1" ;;
        staged)  git show ":$1" ;;
        commits) git show "HEAD:$1" ;;
    esac 2>/dev/null || true
}

new_file_hint() {
    case "$MODE" in
        all|delta) printf 'Read `%s`' "$1" ;;
        staged)  printf '`git show :%s`' "$1" ;;
        commits) printf '`git show HEAD:%s`' "$1" ;;
    esac
}

deleted_file_hint() {
    case "$MODE" in
        all|commits) printf 'old body: `git show %s:%s`' "$MERGE_BASE" "$1" ;;
        staged)      printf 'old body: `git show HEAD:%s`' "$1" ;;
        delta)       printf 'old body: `git show %s:%s`' "$PREVIOUS_TREE" "$1" ;;
    esac
}

pkg_version() {
    sed -nE 's/^[[:space:]]*"version":[[:space:]]*"([^"]+)".*/\1/p' "node_modules/$1/package.json" | head -n 1
}

# Pacotes `@scope/name` com AGENTS.md importados por qualquer arquivo revisado
# (novo ou editado), e quais arquivos os importam. Sem heurística por token:
# a regra do SKILL.md é "importa → lê o AGENTS.md".
PACKAGE_PAIRS="$(
    while IFS= read -r file; do
        [[ -z "$file" ]] && continue
        [[ "$file" =~ \.(ts|tsx|js|jsx|mjs|cjs)$ ]] || continue
        [[ "$(status_of "$file")" == "D" ]] && continue
        read_new_side "$file" \
            | perl -ne '
                while (/(?:from|import|require)\s*\(?\s*["\x27](@[a-z0-9_.-]+\/[a-z0-9_.-]+)["\x27]/g) { print "$1\n" }
            ' \
            | sort -u \
            | while IFS= read -r pkg; do
                if [[ -f "node_modules/$pkg/AGENTS.md" ]]; then
                    printf '%s@%s\t%s\n' "$pkg" "$(pkg_version "$pkg")" "$file"
                fi
            done
    done <<< "$REVIEWABLE_FILES"
)"

# ---------------------------------------------------------------- partes --

mkdir -p "$OUTDIR"
rm -f "$OUTDIR"/index.md "$OUTDIR"/part-*.md
# O output da revisão anterior não é sobrescrito: vira output.prev-<data>.md (com o state que ele viu), e o
# index.md manda lê-lo no modo delta (review.md → Re-review). Sem output.md (review.sh rodado de novo antes
# de escrever o novo), o index.md aponta o output.prev-* mais recente.
PREVIOUS_OUTPUT=""
PREVIOUS_OUTPUT_STATE=""
if [[ -f "$OUTDIR/output.md" ]]; then
    stamp="$(date -u -r "$OUTDIR/output.md" '+%Y%m%dT%H%M%SZ' 2> /dev/null || date -u '+%Y%m%dT%H%M%SZ')"
    PREVIOUS_OUTPUT="$OUTDIR/output.prev-$stamp.md"
    mv "$OUTDIR/output.md" "$PREVIOUS_OUTPUT"
    if [[ -f "$OUTDIR/state" ]]; then cp "$OUTDIR/state" "$OUTDIR/state.prev-$stamp"; fi
else
    PREVIOUS_OUTPUT="$(find "$OUTDIR" -maxdepth 1 -name 'output.prev-*.md' | LC_ALL=C sort | awk 'END { print }')"
fi
if [[ -n "$PREVIOUS_OUTPUT" ]]; then
    stamp="${PREVIOUS_OUTPUT##*/output.prev-}"
    stamp="${stamp%.md}"
    [[ -f "$OUTDIR/state.prev-$stamp" ]] && PREVIOUS_OUTPUT_STATE="$OUTDIR/state.prev-$stamp"
fi

PART=0
PART_LINES=0
PART_FILES=0
PARTS_SUMMARY=""

close_part() {
    (( PART == 0 )) && return
    PARTS_SUMMARY="${PARTS_SUMMARY}- [part-${PART}.md](part-${PART}.md) — ${PART_FILES} files, ${PART_LINES} lines\n"
}

open_part() {
    close_part
    PART=$((PART + 1))
    PART_FILE="$OUTDIR/part-${PART}.md"
    printf '# Code Changes — part %s\n\n' "$PART" > "$PART_FILE"
    PART_LINES=2
    PART_FILES=0
}

emit_block() {
    local block="$1"
    local n
    n="$(printf '%s\n' "$block" | awk 'END { print NR }')"

    if (( PART == 0 )) || (( PART_FILES > 0 && PART_LINES + n > MAX_LINES_PER_PART )); then
        open_part
    fi

    printf '%s\n' "$block" >> "$PART_FILE"
    PART_LINES=$((PART_LINES + n))
    PART_FILES=$((PART_FILES + 1))
}

TABLE_ROWS=""
FILE_COUNT=0

while IFS= read -r file; do
    [[ -z "$file" ]] && continue

    status="$(status_of "$file")"
    old="$(rename_source "$file")"
    IFS=$'\t' read -r added deleted < <(numstat_for_file "$file")
    changes="+${added:--}/-${deleted:--}"

    FILE_COUNT=$((FILE_COUNT + 1))
    if (( FILE_COUNT > MAX_FILES )); then
        TABLE_ROWS="${TABLE_ROWS}| ... | | Truncated after ${MAX_FILES} files |\n"
        break
    fi
    TABLE_ROWS="${TABLE_ROWS}| \`${file}\` | ${status} | ${changes} |\n"

    block="### \`${file}\`"$'\n'

    case "$status" in
        A)
            block+="> _NEW FILE CREATED_ (${changes}) — $(new_file_hint "$file")"$'\n'
            ;;
        D)
            block+="> _FILE DELETED_ (${changes}) — $(deleted_file_hint "$file")"$'\n'
            ;;
        *)
            if [[ -n "$old" && "$old" != "$file" ]]; then
                block+="> _Renamed from \`${old}\` to \`${file}\`_"$'\n\n'
            fi
            diff_output="$(patch_for_file "$file")"
            if [[ -z "$diff_output" ]]; then
                block+="> _Only metadata changes_"$'\n'
            else
                block+='```diff'$'\n'"${diff_output}"$'\n''```'$'\n'
            fi
            ;;
    esac

    emit_block "$block"
done <<< "$REVIEWABLE_FILES"

close_part

# Identifica a skill que gerou esta revisão: hash do conteúdo e, numa cópia git da skill,
# o último commit dela e se há mudanças locais.
skill_version() {
    local dir hash commit dirty
    dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
    hash="$(cd "$dir" && find . -type f \( -name '*.md' -o -name '*.sh' -o -name '*.json' \) \
        -not -path './.playwright-cli/*' -print0 | LC_ALL=C sort -z | xargs -0 cat \
        | { if command -v shasum > /dev/null; then shasum -a 256; else sha256sum; fi; } | cut -c1-12)"
    printf '`%s`' "$hash"
    commit="$(git -C "$dir" log -1 --format=%h -- . 2> /dev/null || true)"
    if [[ -n "$commit" ]]; then
        dirty="$(git -C "$dir" status --porcelain -- . 2> /dev/null || true)"
        printf ' (commit `%s`%s)' "$commit" "${dirty:+, com mudanças locais}"
    fi
}

# Seções do checklist que as linhas adicionadas disparam por token. É piso, não teto: o modelo ainda
# avalia o gatilho das outras, e nenhuma seção listada aqui vai para "Gatilhos ausentes".
ADDED_LINES="$(
    while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        # Untracked ilegível (symlink quebrado, sem permissão) não derruba o script: a última falha do laço
        # viraria o status da substituição e o `set -e` pararia tudo.
        if is_untracked_file "$f"; then
            sed 's/^/+/' "./$f" 2> /dev/null || true
        else
            # Com o caminho antigo no pathspec, o rename com edição não vira arquivo inteiro adicionado.
            resolve_pathspec "$f"
            gdiff --unified=0 -- "${PATHSPEC[@]}" | grep -E '^\+([^+]|$)' || true
        fi
    done <<< "$REVIEWABLE_FILES"
)"
TRIGGERS=""
trigger() {
    local hits
    hits="$(grep -cE -- "$2" <<< "$ADDED_LINES" || true)"
    if (( hits > 0 )); then TRIGGERS+="- **$1** — $hits added line(s) match \`$2\`"$'\n'; fi
    return 0
}
trigger Error 'try \{|catch|\?\?|\|\||retry\(|logger|\.(error|warn)\('
trigger Config 'process\.env|ConfigName\.|\.optional\(|\.nullable\(|\?: |"[^"]+": "[~^]?[0-9]'
trigger Mechanism 'while \(|for \(|setTimeout|setInterval|new (Map|Set|Date|URL)|\.(replace|split)\(|JSON\.parse|throw '
trigger Input '\.json\(\)|\.text\(\)|request\.|params\.|query\.|headers|innerText|textContent|readFile|process\.argv'
trigger Suppression 'eslint-disable|@ts-(ignore|expect-error|nocheck)|(istanbul|c8|v8) ignore|skipLibCheck'

# Gate removido: linha que sai de hook ou CI e rodava lint, tsc ou teste (ou CI que passa a tolerar falha).
GATE_FILES_REGEX='(^|/)(\.husky/|\.lintstagedrc|lint-staged\.config\.|\.pre-commit-config\.yaml$'
GATE_FILES_REGEX+='|\.gitlab-ci\.yml$|\.github/workflows/|package\.json$)'
GATE_LINES="$(
    { grep -E "$GATE_FILES_REGEX" <<< "$REVIEWABLE_FILES" || true; } | while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        is_untracked_file "$f" && continue
        resolve_pathspec "$f"
        gdiff --unified=0 -- "${PATHSPEC[@]}" \
            | grep -E '^-([^-]|$)' | grep -iE 'lint|tsc|type-?check|test|vitest|jest|eslint' \
            | grep -vE '^-[[:space:]]*"[^"]+":[[:space:]]*"([~^<>=]*[0-9x*]|workspace:|npm:|latest)' \
            | sed "s|^|$f: |" || true
        gdiff --unified=0 -- "${PATHSPEC[@]}" | grep -E '^\+[[:space:]]*allow_failure:[[:space:]]*true' \
            | sed "s|^|$f: |" || true
    done
)"

# Lockfile alterado: fica fora das partes, mas é mudança de dependência; o index.md lista as resoluções.
LOCK_FILES="$(grep -E '(^|/)(yarn\.lock|pnpm-lock\.yaml|package-lock\.json|bun\.lock)$' <<< "$IGNORED_FILES" || true)"
if [[ -n "$LOCK_FILES" ]]; then
    TRIGGERS+="- **Config** — lockfile changed (see **Lockfile Changes**)"$'\n'
fi

# Resoluções que saem (-) e entram (+) no lockfile, uma por linha: yarn 2+ (`resolution:`), yarn 1 e npm
# (`resolved` .tgz: nome com escopo pela URL, versão pelo tarball), pnpm (chave `nome@versão:`).
lock_resolutions() {
    if is_untracked_file "$1"; then
        sed 's/^/+/' "./$1" 2> /dev/null || true
    else
        gdiff --text --unified=0 -- "$1"
    fi | sed -nE \
        -e 's/^([-+])[[:space:]]+resolution: "(.+)"$/\1 \2/p' \
        -e 's|^([-+])[[:space:]]+resolved "[a-z]+://[^/"]+/([^"]+)/-/[^"#]+-([0-9][^"#]*)\.tgz[^"]*"$|\1 \2@\3|p' \
        -e 's/^([-+])[[:space:]]+"resolved": "[a-z]+:\/\/[^\/"]+\/([^"]+)\/-\/[^"]+-([0-9][^"]*)\.tgz",?$/\1 \2@\3/p' \
        -e "s/^([-+])[[:space:]]{2}'?\/?([^[:space:]':]+@[^[:space:]':(]+)'?:$/\1 \2/p" \
        | sed -E 's/::__archiveUrl=.*$//' \
        | awk '
            # Sem repetição, e sem a resolução que só mudou de lugar (sai e entra igual).
            !seen[$0]++ { line[++n] = $0; key[$0] = 1 }
            END {
                for (i = 1; i <= n; i++) {
                    other = (substr(line[i], 1, 1) == "-" ? "+" : "-") substr(line[i], 2)
                    if (!(other in key)) print line[i]
                }
            }'
}

# ---------------------------------------------------------------- index --

{
    # Com HEAD destacado (checkout do review-task.sh) a branch vem de REVIEW_BRANCH; sem ela, o SHA curto.
    TITLE_BRANCH="${REVIEW_BRANCH:-$(git branch --show-current 2>/dev/null || true)}"
    printf '# Review: `%s` (mode: %s)\n' "${TITLE_BRANCH:-$(git rev-parse --short HEAD)}" "$MODE"

    printf '\n## Review Scope\n\n'
    case "$MODE" in
        all)     printf -- '- Diff: `%s` (merge-base with `%s`) → **working tree**, plus untracked files\n' \
                     "$MERGE_BASE" "$BASE_REF" ;;
        staged)  printf -- '- Diff: `HEAD` → **index** (staged changes only)\n' ;;
        commits) printf -- '- Diff: `%s` (merge-base with `%s`) → `HEAD` (committed changes only)\n' \
                     "$MERGE_BASE" "$BASE_REF" ;;
        delta)
            printf -- '- Diff: tree `%s` of the previous review (`state`) → **working tree**, ' "${PREVIOUS_TREE:0:12}"
            printf 'plus untracked files: only what changed since that review\n'
            ;;
    esac
    printf -- '- Generated: %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    printf -- '- Skill: odg %s\n' "$(skill_version || printf 'desconhecida')"

    if [[ "$MODE" == "delta" && -n "$PREVIOUS_OUTPUT" ]]; then
        printf '\n## Previous Review\n\n'
        printf -- '- `%s`%s. Read it before writing the new output and give each of its findings a status ' \
            "$PREVIOUS_OUTPUT" "${PREVIOUS_OUTPUT_STATE:+ (state: \`$PREVIOUS_OUTPUT_STATE\`)}"
        printf '(review.md → *Re-review*, step 2).\n'
    fi

    if [[ -n "$PURE_RENAME_PAIRS" ]]; then
        printf '\n## Renamed Paths (no content changes)\n\n'
        printf 'File contents are byte-identical — there is nothing to review inside them.\n'
        printf 'The agent **MUST** still check packaging and reference impact of the move itself\n'
        printf '(stale paths in `package.json` `files`, imports, docs links, case-only renames on\n'
        printf 'case-insensitive filesystems).\n\n'
        printf '%s\n' "$PURE_RENAME_PAIRS" | awk -F'\t' '
            NF < 2 { next }
            {
                old = $1; new = $2
                n = split(old, so, "/")
                m = split(new, sn, "/")
                i = 1
                while (i <= n && i <= m && so[i] == sn[i]) i++
                j = 0
                while (j < (n - i + 1) && j < (m - i + 1) && so[n - j] == sn[m - j]) j++
                old_mid = ""
                for (k = i; k <= n - j; k++) old_mid = old_mid (old_mid == "" ? "" : "/") so[k]
                new_mid = ""
                for (k = i; k <= m - j; k++) new_mid = new_mid (new_mid == "" ? "" : "/") sn[k]
                prefix = ""
                for (k = 1; k < i; k++) prefix = prefix (prefix == "" ? "" : "/") so[k]
                key = prefix "\x1f" old_mid "\x1f" new_mid
                count[key]++
                kprefix[key] = prefix; koldmid[key] = old_mid; knewmid[key] = new_mid
            }
            END {
                for (key in count) {
                    p = kprefix[key]; om = koldmid[key]; nm = knewmid[key]; c = count[key]
                    old_full = (om == "" ? p : (p == "" ? om : p "/" om))
                    new_full = (nm == "" ? p : (p == "" ? nm : p "/" nm))
                    if (c == 1) printf "- `%s` \xe2\x86\x92 `%s`\n", old_full, new_full
                    else        printf "- `%s` \xe2\x86\x92 `%s` (%d files)\n", old_full, new_full, c
                }
            }
        ' | sort
    fi

    printf '\n## Risk Areas\n\n'
    risks=""
    grep -Eq '(Container|Provider|Kernel)' <<< "$REVIEWABLE_FILES" \
        && risks+="- Dependency Injection / Container Wiring\n"
    grep -Eq '(Event|Listener)'            <<< "$REVIEWABLE_FILES" && risks+="- Event Flow / Event Dispatching\n"
    grep -Eq '(Service)'                   <<< "$REVIEWABLE_FILES" && risks+="- Service Behavior / Side Effects\n"
    grep -Eq '(Config)'                    <<< "$REVIEWABLE_FILES" \
        && risks+="- Configuration Contracts / Runtime Configuration\n"
    grep -Eq '(Page|Handler|Selector)'     <<< "$REVIEWABLE_FILES" && risks+="- Crawler Flow / Page Interaction\n"
    grep -Eiq '(Middleware|Cors|Auth|Session|RateLimit|Token|Secret|Crypt|Validator)' <<< "$REVIEWABLE_FILES" \
        && risks+="- Security / Request Boundary (CORS, auth, rate limit, input validation)\n"
    if [[ -n "$GATE_LINES" ]]; then
        risks+="- Gate removed or weakened: a hook or CI line that ran lint, tsc or tests leaves the diff "
        risks+="(checklist **Gate-enforced**, build.md → *Hooks and CI*):\n"
        while IFS= read -r line; do risks+="  - \`${line//\\/\\\\}\`\n"; done <<< "$GATE_LINES"
    fi
    if [[ -z "$risks" ]]; then
        printf '_No obvious high-risk areas detected._\n'
    else
        printf '%b' "$risks"
    fi

    printf '\n## Checklist Sections Triggered\n\n'
    if [[ -z "$TRIGGERS" ]]; then
        printf '_No token of Error, Config, Mechanism, Input or Suppression in the added lines; '
        printf 'judge their triggers from the diff._\n'
    else
        printf '%s' "$TRIGGERS"
        printf '\nEvaluate each section above; none of them goes under `Gatilhos ausentes`.\n'
    fi

    printf '\n## Changed Files\n\n'
    if [[ -z "$TABLE_ROWS" ]]; then
        printf '_No changed files._\n'
    else
        printf '| File | Status | Changes |\n| --- | --- | --- |\n'
        printf '%b' "$TABLE_ROWS"
        printf '\nStatus: A new, M modified, D deleted, R renamed with changes, C copied with changes.\n'
    fi

    if [[ "$MODE" == "all" ]]; then
        INDEX_STATE="$(git -c core.quotePath=false status --short --untracked-files=all 2>/dev/null \
            | grep -vE '^.. \.odg/' || true)"
        if [[ -n "$INDEX_STATE" ]]; then
            printf '\n## Index State\n\n'
            printf '`git status --short` (index column, worktree column). A commit now takes only the first column.\n\n'
            printf '```\n%s\n```\n' "$INDEX_STATE"
            if grep -q '^AD ' <<< "$INDEX_STATE"; then
                printf '\n`AD`: staged as new, deleted on disk, absent from the diff above '
                printf 'but a commit would publish it. Unstage it or review it with `git show :<path>`.\n'
            fi
        fi
    fi

    if [[ -n "$IGNORED_FILES" ]]; then
        printf '\n## Ignored Files\n\n'
        printf 'Changed but not diffed (lockfiles, snapshots, build output). '
        printf 'A changed lockfile is summarized under **Lockfile Changes** below.\n\n'
        while IFS= read -r f; do
            [[ -z "$f" ]] && continue
            printf -- '- `%s` (%s)\n' "$f" "$(status_of "$f")"
        done <<< "$IGNORED_FILES"
    fi

    if [[ -n "$LOCK_FILES" ]]; then
        printf '\n## Lockfile Changes\n\n'
        printf 'Resolutions that left (-) and entered (+) each lockfile, for checklist **Config** (**Version pins**); '
        printf 'not a **Task Scope** finding.\n\n'
        while IFS= read -r lock; do
            [[ -z "$lock" ]] && continue
            changed="$(lock_resolutions "$lock")"
            if [[ -z "$changed" ]]; then
                printf -- '- `%s`: changed, format not parsed; judge the dependencies from `package.json`\n' \
                    "$lock"
                continue
            fi
            total="$(awk 'END { print NR }' <<< "$changed")"
            printf -- '- `%s`: %s removed, %s added\n' "$lock" \
                "$(grep -c '^- ' <<< "$changed" || true)" "$(grep -c '^+ ' <<< "$changed" || true)"
            # awk em vez de `head`: o SIGPIPE derrubaria o script sob `pipefail`.
            awk 'NR <= 80 { sub(/^[-+] /, "  &`"); print $0 "`" }' <<< "$changed"
            if (( total > 80 )); then printf '  - … %s more\n' "$(( total - 80 ))"; fi
        done <<< "$LOCK_FILES"
    fi

    if [[ -n "${REVIEW_DEPS_NOTE:-}" ]]; then
        printf '\n## Dependencies\n\n%s\n' "$REVIEW_DEPS_NOTE"
    fi

    printf '\n## Package References Required\n\n'
    if [[ -z "$PACKAGE_PAIRS" ]]; then
        printf '_No registered packages imported by the reviewed files._\n'
    else
        printf 'Candidates: before emitting findings, read the `AGENTS.md` '
        printf 'of each package below that a changed line calls:\n\n'
        printf '%s\n' "$PACKAGE_PAIRS" | sort -u | awk -F'\t' '
            { files[$1] = (files[$1] == "" ? "" : files[$1] ", ") "`" $2 "`" }
            END {
                for (p in files) {
                    n = p; sub(/@[^@]*$/, "", n)
                    printf "- `%s` — [AGENTS.md](node_modules/%s/AGENTS.md) — imported by %s\n", p, n, files[p]
                }
            }
        ' | sort
    fi

    printf '\n## Parts\n\n'
    if [[ -z "$PARTS_SUMMARY" ]]; then
        printf '_No diff content._\n'
    else
        printf '%b' "$PARTS_SUMMARY"
        printf '\nRead every part before emitting findings.\n'
    fi
} > "$OUTDIR/index.md"

{
    printf 'mode=%s\n' "$MODE"
    printf 'base=%s\n' "$MERGE_BASE"
    printf 'head=%s\n' "$(git rev-parse HEAD)"
    printf 'tree=%s\n' "$REVIEWED_TREE"
    printf 'generated=%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
} > "$OUTDIR/state"

printf 'review.sh: %s files, %s part(s) → %s/index.md\n' "$FILE_COUNT" "$PART" "$OUTDIR" >&2
