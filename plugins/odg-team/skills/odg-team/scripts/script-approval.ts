/*
 * Script-approval: PreToolUse hook of the plugin. Approves, without a prompt, a Bash call that is exactly one
 * of the plugin's own scripts (`bun "<plugin scripts>/<script>.ts" …`; deliver.ts only for `plan` and `report`)
 * or one of the odg skill's review scripts working under `.odg/`:
 * `bash "<odg>/scripts/review.sh" "<…/.odg/…>" all|delta` (in delta mode after `REVIEW_PREV_STATE="<…/.odg/…>"`)
 * and `bash "<odg>/scripts/review-check.sh" <options> < "<…/.odg/…/output.md>"`. Anything else — another
 * program, a second command, a pipe, a substitution (also inside double quotes), an escape, a redirect to a
 * file — gets no decision, so the session's own permission rules apply as usual. Deny rules still win.
 *
 * check.ts runs each repository's `check_*` commands, or its `tsc:check`/`typecheck`, `lint` and `test` scripts, and
 * qa-base.ts runs `check_test` (or `bun run <script>` for the package.json script named with `--script`) on a copy
 * of the merge-base: approving them trusts the configuration and the `package.json` of the repositories the card
 * touches. learn.ts only reads `.odg/` (and the odg skill, for its version) and writes under `.odg/learn/`.
 *
 * Why: the developer runs these scripts over many turns, and the reviewer agent runs the review scripts, where a
 * command's pre-approved tools no longer apply; without this the person approves every call.
 *
 * Input: the hook JSON on stdin (`cwd`, `tool_name`, `tool_input.command`). Output: an `allow` JSON or nothing.
 * Exit 0. Needs Bun.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";

import { TeamConfig } from "./lib/config.ts";
import { missingAsUndefined } from "./lib/files.ts";

interface HookInputInterface {
    cwd?: string;
    tool_name?: string;
    tool_input?: { command?: string };
}

const scriptsFolder = import.meta.dirname;
const scripts = new Set([ "check.ts", "learn.ts", "qa-base.ts", "route.ts" ]);

/* Deliver: only the subcommands that change nothing outside `.odg/`; commit, push and mr keep the prompt. */
const readOnlyDeliver = new Set([ "plan", "report" ]);

/* Quoted text the shell does not expand: single quotes, or double quotes with no `$`, backtick or backslash. */
const inertQuotes = /'[^']*'|"[^"$\\`]*"/gu;
const shellSyntax = /[\n$&;<>\\`|]/u;
const statePrefix = /^REVIEW_PREV_STATE="(?<state>[^"$\\`]+)" /u;
const reviewPattern = /^bash "(?<script>[^"$\\`]+)" "(?<path>[^"$\\`]+)" (?:all|delta)$/u;
const reviewCheckPattern = /^bash "(?<script>[^"$\\`]+)" (?<options>[^<]+) < "(?<path>[^"$\\`]+)"$/u;

/**
 * Removes the quoted parts that the shell does not expand, so only its bare syntax is left.
 *
 * @param {string} command Command line.
 * @returns {string} The command with every inert quoted string emptied.
 */
function bareSyntax(command: string): string {
    return command.replaceAll(inertQuotes, "\"\"");
}

/**
 * Tells whether a path, resolved from the call's working directory, lies inside a `.odg/` folder.
 *
 * @param {string} cwd Working directory of the call.
 * @param {string} target Path.
 * @returns {boolean} True for a path under some `.odg/` folder.
 */
function isUnderOdg(cwd: string, target: string): boolean {
    return path.resolve(cwd, target).split(path.sep).includes(".odg");
}

/**
 * Resolves a path through its symbolic links.
 *
 * @param {string} file Path as written in the command.
 * @returns {Promise<string | undefined>} The real path, or nothing when it does not exist; other errors reject.
 */
async function realPath(file: string): Promise<string | undefined> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the path the command names, only resolved
    return fs.realpath(file).catch(missingAsUndefined);
}

/**
 * Tells whether a command runs one of the plugin's scripts and nothing else.
 *
 * @param {string} command Command line.
 * @returns {boolean} True for `bun "<plugin scripts>/<script>.ts" <arguments without shell syntax>`.
 */
function isPluginScript(command: string): boolean {
    const target = (/^bun "(?<target>[^"]+)"/u).exec(command)?.groups?.target;
    const subcommand = command.slice(command.indexOf("\"", "bun \"".length) + 1).trim().split(" ", 1).at(0) ?? "";
    const name = target === undefined ? "" : path.basename(target);
    const isReadOnlyDeliver = name === "deliver.ts" && readOnlyDeliver.has(subcommand);
    const isApproved = scripts.has(name) || isReadOnlyDeliver;
    const isOwnScript = target !== undefined && path.dirname(target) === scriptsFolder && isApproved;

    return isOwnScript && !shellSyntax.test(bareSyntax(command));
}

/**
 * Tells whether a path is the given script of an `odg` skill this session may use.
 *
 * @param {string} target Script path as written in the command.
 * @param {string} name `review.sh` or `review-check.sh`.
 * @param {string} root Session root, where the configuration names the odg skill.
 * @returns {Promise<boolean>} True when both resolve to the same file.
 */
async function isOdgScript(target: string, name: string, root: string): Promise<boolean> {
    const config = new TeamConfig(root);
    const [ resolved ] = await Promise.all([ realPath(target), config.load() ]);
    const candidates = await config.odgSkillFolders();
    const expected = await Promise.all(candidates
        .map(async (folder) => realPath(path.join(folder, "scripts", name))));

    return resolved !== undefined && expected.includes(resolved);
}

/**
 * Tells whether a command is the odg review.sh writing a review under `.odg/`.
 *
 * @param {string} command Command line.
 * @param {string} cwd Working directory of the call, also the session root for the configuration.
 * @returns {Promise<boolean>} True for `bash "<odg>/scripts/review.sh" "<…/.odg/…>" all|delta`, optionally after
 * `REVIEW_PREV_STATE="<…/.odg/…>"`.
 */
async function isReviewRun(command: string, cwd: string): Promise<boolean> {
    const prefix = statePrefix.exec(command);
    const state = prefix?.groups?.state;
    const review = reviewPattern.exec(command.slice(prefix?.[0].length ?? 0))?.groups;
    const isStateUnderOdg = state === undefined || isUnderOdg(cwd, state);
    const isOutputUnderOdg = review !== undefined && isUnderOdg(cwd, review.path);

    return isStateUnderOdg && isOutputUnderOdg && await isOdgScript(review.script, "review.sh", cwd);
}

/**
 * Tells whether a command is the odg review-check.sh reading an output under `.odg/`.
 *
 * @param {string} command Command line.
 * @param {string} cwd Working directory of the call, also the session root for the configuration.
 * @returns {Promise<boolean>} True for `bash "<odg>/scripts/review-check.sh" <options> < "<…/.odg/…>"`, with nothing
 * else.
 */
async function isReviewCheck(command: string, cwd: string): Promise<boolean> {
    const check = reviewCheckPattern.exec(command)?.groups;
    const isPlain = check !== undefined && !shellSyntax.test(bareSyntax(check.options));

    return isPlain && isUnderOdg(cwd, check.path) && await isOdgScript(check.script, "review-check.sh", cwd);
}

try {
    const input = JSON.parse(await text(process.stdin)) as HookInputInterface;
    const command = input.tool_input?.command?.trim() ?? "";
    const cwd = input.cwd ?? process.cwd();
    const isBash = input.tool_name === "Bash";

    if (isBash && (isPluginScript(command) || await isReviewRun(command, cwd) || await isReviewCheck(command, cwd))) {
        process.stdout.write(JSON.stringify({
            hookSpecificOutput: {
                hookEventName: "PreToolUse",
                permissionDecision: "allow",
                permissionDecisionReason: "odg-team: the plugin's own script",
            },
        }));
    }
} catch {
    // Unreadable input: no decision; the session's permission rules apply.
}
