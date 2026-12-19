/*
 * Agent-guard: PreToolUse hook of the plugin. It acts only inside the plugin's two agents; every other caller (the
 * person, the developer, other agents) passes untouched, so the hook never gets in the way of other sessions.
 * - `odg-team:reviewer`: a file write whose resolved path is not inside a `.odg/` folder is denied, and so is a Bash
 *   command that changes the code or the repository (Git commands that move refs, the index or the tree; in-place
 *   edits; deletes and moves; output redirected to a file outside `.odg/`).
 * - `odg-team:qa`: it writes only tests (outside `src/`: a `tests/` folder, a `*.test.*` or `*.spec.*` file, a test
 *   runner's config or setup), its evidence under `.odg/` and temporary files; never production code, package.json or
 *   a lockfile. In Bash it runs tests and the app, but never installs a package, never runs a Git command that moves
 *   refs, the index or the tree, never edits in place (`sed -i`, `--fix`, `--write`), and deletes, moves, copies onto
 *   or redirects into only those same paths.
 * The Bash checks are a guard against mistakes, not a sandbox.
 *
 * Paths written through a variable the command itself assigns (`O=<path>; … > $O/run.log`) are judged expanded; a
 * path that keeps another expansion (`$`, a backtick) is refused.
 *
 * Input: the hook JSON on stdin (`agent_type`, `cwd`, `tool_name`, `tool_input`), through agent-guard.sh.
 * Output: a `permissionDecision: deny` JSON when refused; nothing otherwise. Exit 0. Needs Bun;
 * input it cannot read is denied when it names one of the two agents.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

import { isTestPath } from "./lib/test-files.ts";

interface HookInputInterface {
    agent_type?: string;
    cwd?: string;
    tool_name?: string;
    tool_input?: ToolInputInterface;
}

interface ToolInputInterface {
    command?: string;
    file_path?: string;
    notebook_path?: string;
}

type PathRuleType = (cwd: string, target: string) => boolean;

const reviewerType = "odg-team:reviewer";
const qaType = "odg-team:qa";

/* Changes the files or the dependencies whatever the paths: refused to both agents. */
const editingCommands = [
    /\s(?:--fix|--write|-delete)\b/u,
    /\b(?:bun|npm|pnpm|yarn)\s+(?:add|install|remove|update|upgrade)\b/u,
];
const fileCommands = new Set([ "chmod", "cp", "mv", "rm", "rmdir", "tee", "truncate", "unlink" ]);
const reviewerMutating = [ /(?:^|[\s&/;|])(?:chmod|cp|mv|rm|rmdir|tee|truncate|unlink)\s/u, ...editingCommands ];
const gitMutating = new Set([
    "add",
    "am",
    "apply",
    "checkout",
    "cherry-pick",
    "clean",
    "commit",
    "fetch",
    "merge",
    "mv",
    "pull",
    "push",
    "rebase",
    "reset",
    "restore",
    "revert",
    "rm",
    "stash",
    "switch",
    "tag",
    "update-ref",
    "worktree",
]);
const gitOptionsWithValue = new Set([ "-C", "-c", "--git-dir", "--work-tree" ]);
const optionAndValue = 2;
const temporaryFolders = [ os.tmpdir(), "/tmp", "/private/tmp", "/var/folders", "/private/var/folders" ]
    .map((folder) => path.resolve(folder));
const qaRefusedCommand = [
    "The odg-team QA agent runs tests and the app only: no package install, no Git change, no in-place edit,",
    "and it deletes, moves or writes files only under .odg/, in test files or in the temporary folder.",
    "Ask the developer in your reply for anything else.",
].join(" ");
const qaRefusedWrite = [
    "The odg-team QA agent writes only tests (outside src/: a tests/ folder, *.test.*, *.spec.*, a test runner's",
    "config or setup), its evidence under .odg/ and temporary files; production code, package.json and lockfiles",
    "are the developer's: ask for the change in your reply",
].join(" ");
const reviewerRefusedWrite = "The odg-team reviewer writes only its review outputs under .odg/";

/* Quoted text the shell does not expand: a `>` inside it is an argument, not a redirect. */
const inertQuotes = /'[^']*'|"[^"$\\`]*"/gu;

/* An assignment at the start of the command (`O=<value>;`, `export O=<value> &&`), with the value it can expand. */
const leadingAssignment = /^\s*(?:export )?(?<name>[A-Z_a-z]\w*)=(?<value>"[^"\\`]*"|'[^']*'|[^\s"&'();<>\\`|]*)\s*(?:&&|[\n;])/u;
const variableOrLiteral = /'[^']*'|\$\{(?<braced>[A-Z_a-z]\w*)\}|\$(?<name>[A-Z_a-z]\w*)/gu;

/* A name not read through `$`: a later assignment, `read`, `for`, `unset`… makes the leading value unreliable. */
const bareName = /(?<![\w${])[A-Z_a-z]\w*/gu;
const placeholder = /\0(?<index>\d+)\0/gu;
const unresolved = /[$`]/u;

/**
 * Replaces each `$NAME` and `${NAME}` of a known variable by its value; text in single quotes stays as it is.
 *
 * @param {string} shellText Part of a command line.
 * @param {Map<string, string>} values Known variables.
 * @returns {string} The text with the known variables expanded.
 */
function expandKnown(shellText: string, values: Map<string, string>): string {
    return shellText.replaceAll(variableOrLiteral, (match: string, ...parts: unknown[]) => {
        const groups = parts.at(-1) as Partial<Record<"braced" | "name", string>>;

        return values.get(groups.braced ?? groups.name ?? "") ?? match;
    });
}

/**
 * Expands the variables the command assigns at its start (`O=<path>; … > $O/run.log`), as the shell would, so the
 * paths it writes are judged where they land. A variable the rest of the command can change (any use of its name not
 * read through `$`), or whose value keeps an expansion, stays unexpanded; the leading assignments are dropped.
 *
 * @param {string} command Shell command.
 * @returns {string} The command after its leading assignments, with their variables expanded.
 */
function expandVariables(command: string): string {
    const values = new Map<string, string>();
    let rest = command;

    for (let match = leadingAssignment.exec(rest); match?.groups !== undefined; match = leadingAssignment.exec(rest)) {
        const value = expandKnown(match.groups.value, values).replace(/^(?<quote>["'])(?<inner>.*)\k<quote>$/su, "$<inner>");

        values.set(match.groups.name, value);
        rest = rest.slice(match[0].length);
    }

    const rebound = new Set(rest.match(bareName));

    for (const [ name, value ] of values) {
        if (rebound.has(name) || unresolved.test(value)) values.delete(name);
    }

    return expandKnown(rest, values);
}

/**
 * Tells whether one simple command (no `;`, `&` or `|`) is a Git call that changes refs, the index or the tree:
 * global options such as `-C <path>` may come before the subcommand.
 *
 * @param {string[]} words The command's words.
 * @returns {boolean} True for a mutating Git subcommand, or `branch` with a create, delete or move flag.
 */
function isMutatingGit(words: string[]): boolean {
    const start = words.findIndex((word) => path.basename(word) === "git");
    let index = start + 1;

    if (start === -1) return false;

    while (words.at(index)?.startsWith("-") === true) {
        index += gitOptionsWithValue.has(words[index]) ? optionAndValue : 1;
    }

    const subcommand = words.at(index) ?? "";
    const isBranchChange = subcommand === "branch" && words.slice(index + 1).some((word) => (/^-[CDMcdm]$/u).test(word));

    return gitMutating.has(subcommand) || isBranchChange;
}

/**
 * Tells whether one simple command is `sed` editing in place, whatever the position of the option.
 *
 * @param {string[]} words The command's words.
 * @returns {boolean} True for `sed … -i…` or `sed … --in-place`.
 */
function isInPlaceSed(words: string[]): boolean {
    const start = words.findIndex((word) => path.basename(word) === "sed");

    return start !== -1 && words.slice(start + 1).some((word) => word === "--in-place" || (/^-[A-Za-z]*i/u).test(word));
}

/**
 * Splits a shell command into its simple commands, each as words.
 *
 * @param {string} command Shell command.
 * @returns {string[][]} The words of each simple command.
 */
function simpleCommands(command: string): string[][] {
    return command.split(/[\n&;|]/u).map((part) => part.trim().split(/\s+/u));
}

/**
 * Tells whether a path, resolved from the tool's working directory, lies inside a `.odg/` folder.
 *
 * @param {string} cwd Working directory of the call.
 * @param {string} target Path the tool writes.
 * @returns {boolean} True for a path under some `.odg/` folder.
 */
function isUnderOdg(cwd: string, target: string): boolean {
    return path.resolve(cwd, target).split(path.sep).includes(".odg");
}

/**
 * Finds the repository a path belongs to: the nearest folder above it holding `.git`.
 *
 * @param {string} resolved Absolute path.
 * @returns {string | undefined} The repository's top level, or nothing outside a repository.
 */
function repositoryTop(resolved: string): string | undefined {
    let folder = path.dirname(resolved);

    while (folder !== path.dirname(folder)) {
        // eslint-disable-next-line n/no-sync, security/detect-non-literal-fs-filename -- short hook, above the path
        if (fs.existsSync(path.join(folder, ".git"))) return folder;

        folder = path.dirname(folder);
    }

    return undefined;
}

/**
 * Tells whether a path is one the QA agent may write: its evidence under `.odg/`, a test file, a test runner's config
 * or setup, or a temporary file outside any repository. A path inside a repository is judged from its top level, so a
 * `src` folder above the repository does not count, and a repository under the temporary folder keeps the rule.
 *
 * @param {string} cwd Working directory of the call.
 * @param {string} target Path the tool writes.
 * @returns {boolean} True for a test or evidence path; false for production code, package.json and lockfiles.
 */
function isQaPath(cwd: string, target: string): boolean {
    const resolved = path.resolve(cwd, target);
    const top = repositoryTop(resolved);
    const isInTemporary = temporaryFolders.some((folder) => resolved.startsWith(folder.concat(path.sep)));
    const isTemporary = top === undefined && isInTemporary;
    const fromTop = top === undefined ? resolved : path.relative(top, resolved);

    return isTemporary || isUnderOdg(cwd, target) || isTestPath(fromTop);
}

/**
 * Tells whether a shell command redirects output to a file the rule refuses. Only the bare syntax counts: a `>`
 * inside inert quotes is an argument (`grep "=> {"`); a quoted target is judged without its quotes, and a target that
 * keeps an expansion (`$`, a backtick) is refused.
 *
 * @param {string} cwd Working directory of the call.
 * @param {string} command Shell command, its variables expanded.
 * @param {PathRuleType} isAllowed Paths the caller may write.
 * @returns {boolean} True when one `>`, `>>`, `>|`, `&>` or `n>` target is refused and is not /dev/null.
 */
function hasRefusedRedirect(cwd: string, command: string, isAllowed: PathRuleType): boolean {
    const quoted: string[] = [];
    const bare = command.replaceAll(inertQuotes, (quote) => {
        quoted.push(quote.slice(1, -1));

        return `\0${quoted.length - 1}\0`;
    });
    const targets = bare.matchAll(/(?<!<)(?:&|\d)?>{1,2}\|?\s*(?<target>[^\s&;|]+)/gu)
        .map((match) => match.groups?.target ?? "")
        .map((target) => target.replaceAll(placeholder, (_mark, index: string) => quoted[Number(index)]));

    return targets.some((target) => target !== "/dev/null"
        && !target.startsWith("&")
        && (unresolved.test(target) || !isAllowed(cwd, target)));
}

/**
 * Tells whether one simple command deletes, moves or writes a file outside the QA agent's paths. `cp` is judged by
 * its destination, `chmod` by the files after its mode, the others by every argument that is not an option.
 *
 * @param {string} cwd Working directory of the call.
 * @param {string[]} words The command's words.
 * @returns {boolean} True when one path it changes is refused.
 */
function isQaFileChangeRefused(cwd: string, words: string[]): boolean {
    const start = words.findIndex((word) => fileCommands.has(path.basename(word)));
    const program = path.basename(words.at(start) ?? "");
    const operands = words.slice(start + 1)
        .filter((word) => word !== "" && !word.startsWith("-"))
        .map((word) => word.replaceAll(/^["']|["']$/gu, ""));
    const judged = new Map([ [ "chmod", operands.slice(1) ], [ "cp", operands.slice(-1) ] ]);
    const changed = judged.get(program) ?? operands;

    return start !== -1 && changed.some((target) => unresolved.test(target) || !isQaPath(cwd, target));
}

/**
 * Decides on one tool call of the reviewer: read-only commands and writes under `.odg/` only.
 *
 * @param {string} cwd Working directory of the call.
 * @param {ToolInputInterface | undefined} input The tool's input.
 * @returns {string | undefined} Reason to deny, or nothing to let it pass.
 */
function reviewerDecision(cwd: string, input: ToolInputInterface | undefined): string | undefined {
    const command = input?.command === undefined ? undefined : expandVariables(input.command);
    const target = input?.file_path ?? input?.notebook_path;

    if (command !== undefined) {
        const isMutating = reviewerMutating.some((pattern) => pattern.test(command))
            || simpleCommands(command).some((words) => isMutatingGit(words) || isInPlaceSed(words))
            || hasRefusedRedirect(cwd, command, isUnderOdg);

        return isMutating ? "The odg-team reviewer runs only read-only commands." : undefined;
    }

    const isAllowed = target !== undefined && isUnderOdg(cwd, target);

    return isAllowed ? undefined : `${reviewerRefusedWrite} (refused: ${target ?? "no path"}).`;
}

/**
 * Decides on one tool call of the QA agent: tests, evidence and temporary files only.
 *
 * @param {string} cwd Working directory of the call.
 * @param {ToolInputInterface | undefined} input The tool's input.
 * @returns {string | undefined} Reason to deny, or nothing to let it pass.
 */
function qaDecision(cwd: string, input: ToolInputInterface | undefined): string | undefined {
    const command = input?.command === undefined ? undefined : expandVariables(input.command);
    const target = input?.file_path ?? input?.notebook_path;

    if (command !== undefined) {
        const isRefused = editingCommands.some((pattern) => pattern.test(command))
            || simpleCommands(command).some((words) => isMutatingGit(words)
                || isInPlaceSed(words)
                || isQaFileChangeRefused(cwd, words))
            || hasRefusedRedirect(cwd, command, isQaPath);

        return isRefused ? qaRefusedCommand : undefined;
    }

    const isAllowed = target !== undefined && isQaPath(cwd, target);

    return isAllowed ? undefined : `${qaRefusedWrite} (refused: ${target ?? "no path"}).`;
}

/**
 * Decides on one tool call.
 *
 * @param {HookInputInterface} input Hook input.
 * @returns {string | undefined} Reason to deny, or nothing to let it pass.
 */
function decide(input: HookInputInterface): string | undefined {
    const cwd = input.cwd ?? process.cwd();

    if (input.agent_type === reviewerType) return reviewerDecision(cwd, input.tool_input);
    if (input.agent_type === qaType) return qaDecision(cwd, input.tool_input);

    return undefined;
}

/**
 * Prints a deny decision.
 *
 * @param {string} reason Why the call is refused, for the agent.
 */
function deny(reason: string): void {
    process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: reason,
        },
    }));
}

const raw = await text(process.stdin);

try {
    const reason = decide(JSON.parse(raw) as HookInputInterface);

    if (reason !== undefined) deny(reason);
} catch {
    const isAgent = raw.includes(reviewerType) || raw.includes(qaType);

    if (isAgent) deny("odg-team agent-guard could not read the hook input; the call is refused.");
}
