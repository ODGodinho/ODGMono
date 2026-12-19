/*
 * Regression cases of the PreToolUse hooks: agent-guard.sh with the hook JSON as Claude Code sends it, and hooks.json's
 * wiring (the guard blocks when it fails; script-approval starts only for `bun` and `bash` calls).
 *
 * Usage: bun hook-cases.ts. Prints the failed cases. Exit: 0 every case passed · 1 a case failed.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { text } from "node:stream/consumers";

import {
    readText,
    remove,
    temporaryFolder,
    writeText,
} from "../lib/files.ts";

interface HookCaseInterface {
    agent?: string;
    command?: string;
    file?: string;
    isDenied: boolean;
}

interface HookRunInterface {
    status: number | null;
    stdout: string;
}

interface HooksFileInterface {
    hooks: { PreToolUse: Array<{ hooks: Array<Record<string, string | undefined>> }> };
}

const scripts = path.resolve(import.meta.dirname, "..");
const launcher = path.join(scripts, "agent-guard.sh");
const qaAgent = "odg-team:qa";
const reviewer = "odg-team:reviewer";
const withoutBun = "/usr/bin:/bin";

/* A repository outside the temporary folder rule: the guard judges paths from its top level. */
const root = await temporaryFolder("odg-team-guard-");

/**
 * Runs the launcher with one hook input.
 *
 * @param {string} input Hook JSON.
 * @param {string | undefined} searchPath PATH of the hook; `withoutBun` runs it as if Bun were missing.
 * @returns {Promise<HookRunInterface>} Exit status and output.
 */
async function runHook(input: string, searchPath?: string): Promise<HookRunInterface> {
    const environment = searchPath === undefined ? process.env : { ...process.env, PATH: searchPath };
    const child = spawn("/bin/sh", [ launcher ], { env: environment });

    child.stdin.end(input);

    const [ stdout ] = await Promise.all([ text(child.stdout), once(child, "close") ]);

    return { status: child.exitCode, stdout };
}

/**
 * Builds the hook input of one case.
 *
 * @param {HookCaseInterface} hookCase The call.
 * @returns {string} Hook JSON.
 */
function hookInput(hookCase: HookCaseInterface): string {
    return JSON.stringify({
        agent_type: hookCase.agent,
        cwd: root,
        tool_input: hookCase.command === undefined ? { file_path: hookCase.file } : { command: hookCase.command },
        tool_name: hookCase.command === undefined ? "Write" : "Bash",
    });
}

const cases: Array<[ string, HookCaseInterface ]> = [
    [ "the main conversation is never judged", { command: "rm -rf src", isDenied: false } ],
    [ "reviewer reads", { agent: reviewer, command: "grep -rn \"=> {\" src | head", isDenied: false } ],
    [ "reviewer writes into src", { agent: reviewer, command: "echo x > src/a.ts", isDenied: true } ],
    [ "reviewer edits in place", { agent: reviewer, command: "sed -i '' s/a/b/ src/a.ts", isDenied: true } ],
    [ "reviewer commits", { agent: reviewer, command: "git -C . commit -m x", isDenied: true } ],
    [ "QA installs a package", { agent: qaAgent, command: "yarn add left-pad", isDenied: true } ],
    [ "QA writes a test file", { agent: qaAgent, file: path.join(root, "tests", "a.test.ts"), isDenied: false } ],
    [ "QA writes production code", { agent: qaAgent, file: path.join(root, "src", "a.ts"), isDenied: true } ],
];

/**
 * Tells whether the hook refused the call.
 *
 * @param {HookRunInterface} run The hook's run.
 * @returns {boolean} True for a deny decision.
 */
function isDenied(run: HookRunInterface): boolean {
    return run.stdout.includes("\"deny\"");
}

/**
 * Reads hooks.json: what each hook runs, and its `if` and `onFailure`.
 *
 * @param {string} script `agent-guard` or `script-approval`.
 * @returns {Promise<string>} One `<file> <if> <onFailure>` per handler of the script, joined by `;`.
 */
async function wiring(script: string): Promise<string> {
    const hooksFile = JSON.parse(await readText(path.join(scripts, "../../../hooks/hooks.json"))) as HooksFileInterface;

    return hooksFile.hooks.PreToolUse.flatMap((entry) => entry.hooks)
        .filter((handler) => handler.command?.includes(script) === true)
        .map((handler) => [ path.basename(handler.command?.replaceAll("\"", "") ?? ""), handler.if, handler.onFailure ])
        .map((fields) => fields.filter((field) => field !== undefined).join(" "))
        .join(";");
}

/**
 * Runs every case.
 *
 * @returns {Promise<string[]>} The names of the failed cases.
 */
async function failedCases(): Promise<string[]> {
    const runs = await Promise.all(cases.map(async ([ , hookCase ]) => runHook(hookInput(hookCase))));
    const [ unreadable, agentCall, otherCall, guard, approval ] = await Promise.all([
        runHook(`{"agent_type":"${qaAgent}",`),
        runHook(hookInput({ agent: reviewer, command: "ls", isDenied: false }), withoutBun),
        runHook(hookInput({ command: "ls", isDenied: false }), withoutBun),
        wiring("agent-guard"),
        wiring("script-approval"),
    ]);
    const checks: Array<[ string, boolean ]> = [
        ...cases.map(([ name, hookCase ], index): [ string, boolean ] => [
            name,
            runs[index].status === 0 && isDenied(runs[index]) === hookCase.isDenied,
        ]),
        [ "unreadable input naming an agent is denied", isDenied(unreadable) ],
        [ "without Bun an agent's call fails, so hooks.json blocks it", agentCall.status !== 0 ],
        [ "without Bun any other call passes", otherCall.status === 0 && otherCall.stdout === "" ],
        [ "hooks.json: the guard runs agent-guard.sh and blocks on failure", guard === "agent-guard.sh block" ],
        [
            "hooks.json: script-approval only for bun and bash",
            approval === "script-approval.ts Bash(bun *);script-approval.ts Bash(bash *)",
        ],
    ];

    return checks.filter(([ , isPassing ]) => !isPassing).map(([ name ]) => name);
}

try {
    await writeText(path.join(root, ".git", "HEAD"), "");

    const failed = await failedCases();

    process.stdout.write([ ...failed.map((name) => "FAIL ".concat(name)), `${failed.length} failed`, "" ].join("\n"));
    process.exitCode = failed.length === 0 ? 0 : 1;
} finally {
    await remove(root);
}
