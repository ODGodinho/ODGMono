/*
 * QA base: runs the card's test files against the code of the merge-base, for the QA agent at level `full`. A test of a
 * new behavior must fail there (otherwise it would pass without the change and proves nothing), and a test of behavior
 * that must not change must pass. The base is a throwaway copy of the merge-base commit (`git archive`, with the
 * repository's node_modules shared by a symbolic link, as the lint of check.ts does), with the working tree's test
 * files copied over it: the repository, its index and its worktrees do not change.
 *
 * Usage: bun qa-base.ts <card> --repo <name> [--root <directory>] [--script <package.json script>] <test file>...
 * Each test file runs alone, appended to the command: `bun run <script>` when `--script` names a script of the
 * repository's package.json (a runner project, such as `test:browser`; only a name, so the call stays one fixed
 * command), else the repository's test check command (`check_test`, else `bun run test`). Copied over the base: every
 * file of the card's change (changed or untracked) that is a test (a `tests/` folder, a `*.test.*` or `*.spec.*` file,
 * a test runner's config or setup, all outside `src/`), and the working tree's package.json, so the test scripts the
 * card added exist there too. The working tree's `.env*` files the merge-base lacks (ignored by Git) are copied too, so
 * the app boots on the base.
 * Prints one line per file, `PASS`, `FAIL` or `NOT RUN` on the base, and writes the whole output to
 * `.odg/<card>/qa/<repo>/base.log`. Dependencies come from the working tree's node_modules: when package.json or a
 * lockfile changed, it says so, since the base then runs on the new versions.
 * Exit: 0 every file ran (PASS or FAIL is the result, not an error) · 1 usage, a Git failure or a file that could not
 * run · 2 no repository found for the card.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { CardFolder } from "./lib/card.ts";
import {
    commandFor,
    didCopyBase,
    quoted,
    shell,
} from "./lib/checks.ts";
import {
    copyFile,
    isPresent,
    listFolder,
    readTextIfPresent,
    remove,
    temporaryFolder,
    writeText,
} from "./lib/files.ts";
import type { Repository } from "./lib/repository.ts";
import { isTestPath } from "./lib/test-files.ts";

interface ManifestInterface {
    scripts?: Record<string, string>;
}

interface TargetInterface {
    folder: CardFolder;
    repository: Repository;
    command: string;
    files: string[];
}

interface FileRunInterface {
    file: string;
    result: "FAIL" | "NOT RUN" | "PASS";
    output: string;
}

const exitMissing = 2;

/* 570 s: the whole run fits in the Bash tool's 10-minute limit, as in check.ts. */
const runBudget = 570_000;
const usage = [
    "usage: qa-base.ts <card> --repo <name> [--root <directory>]",
    "[--script <package.json script>] <test file>...",
].join(" ");
const dependencyFiles = new Set([
    "bun.lock",
    "bun.lockb",
    "package-lock.json",
    "package.json",
    "pnpm-lock.yaml",
    "yarn.lock",
]);
const manifestFile = "package.json";
const scriptName = /^[\w\-.:]+$/u;
const noTestFound = /did not match any|no test files found|no tests? found/iu;

/**
 * Runs one test file in the base copy.
 *
 * @param {string} copy The base copy.
 * @param {string} command Test command, without files.
 * @param {string} file Test file, relative to the top level.
 * @param {number} deadline Time (ms since the epoch) by which the run must have ended.
 * @returns {Promise<FileRunInterface>} Its result and output.
 */
async function runFile(copy: string, command: string, file: string, deadline: number): Promise<FileRunInterface> {
    const remaining = deadline - Date.now();
    const isFound = await isPresent(path.join(copy, file));
    const result = isFound && remaining > 0 ? await shell(copy, `${command} ${quoted(file)}`, remaining) : undefined;
    const reason = isFound ? "qa-base.ts spent its 570 s" : "no such test file at the base nor in the card's change";
    const output = result === undefined ? `not run: ${reason}` : (result.out + result.err).trimEnd();
    const isUnmatched = result?.status !== 0 && noTestFound.test(output);
    const isNotRun = result === undefined || isUnmatched;
    const passed = result?.status === 0 ? "PASS" : "FAIL";

    return { file, output, result: isNotRun ? "NOT RUN" : passed };
}

/**
 * Copies the working tree's `.env*` files that the archive did not bring (ignored by Git, so absent from the
 * merge-base): without them the app's config validation fails at boot and no test runs on the base.
 *
 * @param {string} source The repository's working tree.
 * @param {string} copy The base copy.
 * @returns {Promise<void>}
 */
async function copyLocalEnvironment(source: string, copy: string): Promise<void> {
    const entries = await listFolder(source);
    const names = entries.filter((name) => name.startsWith(".env"));

    /* Files only: a `.env` folder (a Python virtualenv, a `.env.d/`) is not configuration to copy. */
    const missing = await Promise.all(names.map(async (name) => !await isPresent(path.join(copy, name))
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- a top-level entry of the repository
        && await fs.stat(path.join(source, name)).then((stats) => stats.isFile()).catch(() => false)));

    await Promise.all(names.filter((_name, index) => missing[index])
        .map(async (name) => copyFile(path.join(source, name), path.join(copy, name))));
}

/**
 * Builds the base copy, runs each file in it and removes it.
 *
 * @param {TargetInterface} target The repository, the test command and the files to run.
 * @returns {Promise<FileRunInterface[] | string>} One result per file, or why the base could not be built.
 */
async function runOnBase(target: TargetInterface): Promise<FileRunInterface[] | string> {
    const { command, files, repository } = target;
    const deadline = Date.now() + runBudget;
    const copy = await temporaryFolder("odg-team-qa-base-");
    const changed = await repository.changedFiles();

    try {
        const isCopied = await didCopyBase(repository, copy, deadline);

        if (!isCopied) return "the merge-base could not be copied (git archive failed)";

        await Promise.all([
            ...changed.filter((file) => isTestPath(file) || file === manifestFile)
                .map(async (file) => copyFile(path.join(repository.path, file), path.join(copy, file))),
            copyLocalEnvironment(repository.path, copy),
        ]);

        const runs: FileRunInterface[] = [];

        /* One file after the other: they share the copy and the deadline. */
        for (const file of files) runs.push(await runFile(copy, command, file, deadline));

        return runs;
    } finally {
        await remove(copy);
    }
}

/**
 * Prints the results and writes the log.
 *
 * @param {TargetInterface} target The repository, the test command and the files that ran.
 * @param {FileRunInterface[]} runs One result per file.
 * @returns {Promise<number>} Exit code: 1 when a file did not run.
 */
async function report(target: TargetInterface, runs: FileRunInterface[]): Promise<number> {
    const { command, folder, repository } = target;
    const log = folder.path(path.join("qa", repository.name, "base.log"));
    const changed = await repository.changedFiles();
    const dependencies = changed.filter((file) => dependencyFiles.has(path.basename(file)));
    const warning = dependencies.length === 0
        ? ""
        : `warning: ${dependencies.join(", ")} changed; the base ran on the working tree's node_modules (the new versions)\n`;
    const sections = runs.map((run) => `## ${run.result} ${run.file}\n$ ${command} ${run.file}\n${run.output}\n`);
    const results = runs.map((run) => `${run.result} ${run.file}`);
    const heading = `# QA base — ${repository.name} — ${new Date().toISOString()}`;

    await writeText(log, [ heading, "", warning, ...sections ].join("\n"));
    process.stdout.write(`${warning}${results.join("\n")}\nlog: ${log}\n`);

    return runs.some((run) => run.result === "NOT RUN") ? 1 : 0;
}

/**
 * Decides the test command: `bun run <script>` for a script of the repository's package.json, else the repository's
 * test check command.
 *
 * @param {Repository | undefined} repository The repository named with `--repo`, when the card has it.
 * @param {string | undefined} script The script name the QA agent passed with `--script`, if any.
 * @returns {Promise<string | undefined>} Command line, or nothing when the script is not in package.json.
 */
async function testCommand(repository: Repository | undefined, script?: string): Promise<string | undefined> {
    if (repository === undefined) return undefined;
    if (script === undefined) return commandFor(repository, "test");

    const manifest = await readTextIfPresent(path.join(repository.path, manifestFile));
    const scripts = manifest === undefined ? {} : (JSON.parse(manifest) as ManifestInterface).scripts ?? {};

    return scriptName.test(script) && script in scripts ? `bun run ${script}` : undefined;
}

/**
 * Explains why nothing runs.
 *
 * @param {Repository[]} repositories Every repository of the card's Touched areas.
 * @param {Repository | undefined} repository The repository named with `--repo`, when the card has it.
 * @returns {string} The message: the names --repo accepts, or that no test command was found.
 */
function refusal(repositories: Repository[], repository: Repository | undefined): string {
    const names = repositories.map((entry) => entry.name).join(", ");

    return repository === undefined ? `--repo must be one of: ${names || "none found"}` : "no test command: pass --script with a script of package.json";
}

/**
 * Reads the command line and finds the repository and its test command.
 *
 * @returns {Promise<TargetInterface | number>} What to run, or the exit code of a refusal (printed).
 */
async function resolveTarget(): Promise<TargetInterface | number> {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            repo: { type: "string" },
            script: { type: "string" },
            root: { type: "string" },
        },
    });
    const [ card = "", ...files ] = positionals;
    const folder = new CardFolder(path.resolve(values.root ?? process.cwd()), card);
    const isUsage = [ card, values.repo ?? "", files.join("") ].includes("");
    const repositories = isUsage ? [] : await folder.repositories();
    const repository = repositories.find((entry) => entry.name === values.repo);
    const command = await testCommand(repository, values.script);

    if (repository !== undefined && command !== undefined) {
        return {
            command,
            files,
            folder,
            repository,
        };
    }

    process.stderr.write(isUsage ? `${usage}\n` : `qa-base: ${refusal(repositories, repository)}\n`);

    return !isUsage && repositories.length === 0 ? exitMissing : 1;
}

/**
 * Runs the command line.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const found = await resolveTarget();
    const runs = typeof found === "number" ? undefined : await runOnBase(found);

    if (typeof found === "number" || runs === undefined) return typeof found === "number" ? found : 1;
    if (typeof runs !== "string") return report(found, runs);

    process.stderr.write(`qa-base: ${runs}\n`);

    return 1;
}

try {
    process.exitCode = await main();
} catch (error) {
    process.stderr.write(`qa-base: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
}
