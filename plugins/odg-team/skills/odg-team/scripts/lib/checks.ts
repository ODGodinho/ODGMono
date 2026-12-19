/*
 * Runs a repository's type check, lint and tests for the developer:
 * - lint runs only on the files the card changed (odg skill, Before you deliver: the files you touched); when it
 *   fails, the same files are linted as they were at the merge-base, in a throwaway copy of that commit, and each
 *   problem is marked `(new)` (the card caused it, even on a line it did not change) or `(on base)`, new first;
 * - tsc and the tests run on the whole project, and every type error fails, pre-existing ones included: code that
 *   does not build cannot be published;
 * - when the tests fail, only the failed files run again, then the ones still failing run at the merge-base (same
 *   throwaway copy as lint); each failure is marked `(new)`, `(on base)` (it fails at the merge-base too) or
 *   `(intermittent)` (it passed on the second run, in a file the card did not change). The test check fails while one
 *   failure is new or unmarked, or the run failed for a reason its `FAIL` lines do not show;
 * - a repository with no test command fails the test check, unless the refinement's QA level is `none` (a card with
 *   no effect at run time): a project without tests gets them in the card (odg skill, testing.md → No test setup).
 * Problems are kept one line each, with their location (tsc `file:line code message`, lint `file:line message
 * rule`, tests the `FAIL` lines), so the developer gets a short list instead of the whole output.
 */
import fs from "node:fs/promises";
import path from "node:path";

import {
    type CheckNameType,
    type CheckRecordInterface,
    type CheckResultInterface,
    type CheckStatusType,
    writeCheck,
} from "./check-record.ts";
import {
    copyFile,
    isPresent,
    listFolder,
    readTextIfPresent,
    remove,
    symlink,
    temporaryFolder,
    writeText,
} from "./files.ts";
import { type ProgramResultInterface, runProgram } from "./process.ts";
import type { Repository } from "./repository.ts";

interface PackageManifestInterface {
    scripts?: Record<string, string>;
}

interface FailureInterface {
    command: string | undefined;
    deadline: number;
    found: string[];
    output: string;
}

interface JudgedInterface {
    problems: string[];
    status: CheckStatusType;
}

interface CheckedInterface {
    isPassing: boolean;
    text: string;
}

interface CheckRunInterface {
    names: CheckNameType[];

    /** False only when the refinement's QA level is `none`: then a repository with no tests may skip them. */
    isTestRequired: boolean;

    /** Time (ms since the epoch) by which every command must have ended. */
    deadline: number;
}

const checkNames: CheckNameType[] = [ "tsc", "lint", "test" ];
const tailLines = 40;
const shownProblems = 20;
const noCommand = "nothing to run: no configured command, package.json script or installed tool, or (lint) no change";
const millisecondsPerSecond = 1000;

/* The package.json scripts of each check, the first one present wins; all run with `bun run`. */
const checkScripts: Record<CheckNameType, string[]> = {
    lint: [ "lint" ],
    test: [ "test" ],
    tsc: [ "tsc:check", "typecheck" ],
};

/* Without a script, the tool itself through Bun, when the repository has it installed. */
const directCommands: Partial<Record<CheckNameType, { binary: string; command: string }>> = {
    lint: { binary: "eslint", command: "bunx --bun --no-install eslint" },
    tsc: { binary: "tsc", command: "bunx --bun --no-install tsc --noEmit" },
};
const tscLine = /^(?<file>.+?)\((?<line>\d+),\d+\): error (?<code>TS\d+): (?<message>.*)$/u;
const lintLine = /^ +(?<line>\d+):\d+ +(?:error|warning) +(?<rest>\S.*)$/u;
const outOfTime = "not run: check.ts spent its 570 s; check this repository alone with --repo";
const missingTest = [
    "no test command: create the test setup from the odg skill's reference project (testing.md → No test setup),",
    "or set the refinement's QA level to none when the card has no effect at run time",
].join(" ");
const problemLocation = /^(?<file>[^:]+):\d+ /u;
const newMark = " (new)";
const baseMark = " (on base)";
const intermittentMark = " (intermittent)";
const excusedMarks = [ baseMark, intermittentMark ];

/* A test run whose `FAIL` lines may not show every cause: an error outside any test, or a run cut by its time. */
const unexplainedFailure = /unhandled (?:error|rejection)|\[odg-team\]/iu;
const testDuration = / \(?[\d.]+ ?m?s\)?$/u;

/* `FAIL` and the test file: the words of a test failure line before its test name. */
const failLineFields = 2;

/**
 * Decides the command of one check: the configured `check_<name>`, else its package.json script with `bun run`,
 * else (tsc, lint) the tool installed in the repository, through Bun.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckNameType} name Which check: tsc, lint or test.
 * @returns {Promise<string | undefined>} Command line, or nothing when the repository has none.
 */
async function commandFor(repository: Repository, name: CheckNameType): Promise<string | undefined> {
    const configured = repository.config.text(`check_${name}`);
    const manifest = configured === undefined
        ? await readTextIfPresent(path.join(repository.path, "package.json"))
        : undefined;

    if (configured !== undefined || manifest === undefined) return configured;

    const scripts = (JSON.parse(manifest) as PackageManifestInterface).scripts ?? {};
    const script = checkScripts[name].find((candidate) => candidate in scripts);
    const direct = directCommands[name];

    if (script !== undefined) return `bun run ${script}`;

    const isInstalled = direct !== undefined
        && await isPresent(path.join(repository.path, "node_modules", ".bin", direct.binary));

    return isInstalled ? direct.command : undefined;
}

/**
 * Reads the problems of a check's output.
 *
 * @param {CheckNameType} name Which check: tsc, lint or test.
 * @param {string} output Standard output and error.
 * @param {string} directory Repository top level, stripped from absolute paths.
 * @returns {string[]} One line per problem, with its location.
 */
function problemLines(name: CheckNameType, output: string, directory: string): string[] {
    let file = "";

    return output.split("\n").flatMap((line) => {
        const tsc = tscLine.exec(line)?.groups;
        const lint = lintLine.exec(line)?.groups;

        if (name === "lint" && line.startsWith("/")) file = path.relative(directory, line.trim());
        if (name === "tsc" && tsc !== undefined) return `${tsc.file}:${tsc.line} ${tsc.code} ${tsc.message}`;
        if (name === "lint" && lint !== undefined) return `${file}:${lint.line} ${lint.rest.replaceAll(/ {2,}/gu, " ")}`;
        if (name === "test" && line.trimStart().startsWith("FAIL ")) return line.trim();

        return [];
    });
}

/**
 * Quotes a path for bash.
 *
 * @param {string} file Path.
 * @returns {string} The path in single quotes.
 */
function quoted(file: string): string {
    return "'".concat(file.replaceAll("'", String.raw`'\''`), "'");
}

/**
 * Identifies a lint problem without its line number, which the card's change shifts.
 *
 * @param {string} problem Problem line, `file:line message rule`.
 * @returns {string} `file message rule`.
 */
function problemKey(problem: string): string {
    return problem.replace(problemLocation, "$<file> ");
}

/**
 * Runs a shell command line in a folder, capturing everything.
 *
 * @param {string} cwd Folder.
 * @param {string} command Command line.
 * @param {number} timeout Milliseconds before it is killed.
 * @returns {Promise<ProgramResultInterface>} Exit status and output.
 */
async function shell(cwd: string, command: string, timeout: number): Promise<ProgramResultInterface> {
    return runProgram("bash", [ "-c", command ], { cwd, timeout });
}

/**
 * Copies the repository as it is at the merge-base into a folder, sharing its node_modules, so type-aware rules
 * see the base types too.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} copy Empty folder.
 * @param {number} deadline Time (ms since the epoch) by which the copy must have ended.
 * @returns {Promise<boolean>} Whether the copy is ready.
 */
async function didCopyBase(repository: Repository, copy: string, deadline: number): Promise<boolean> {
    const archive = `git archive ${await repository.mergeBase()} | tar -x -C ${quoted(copy)}`;
    const extraction = await shell(repository.path, archive, deadline - Date.now());
    const isExtracted = extraction.status === 0;

    if (isExtracted) await symlink(path.join(repository.path, "node_modules"), path.join(copy, "node_modules"));

    return isExtracted;
}

/**
 * Lints the given files as they are at the merge-base, in a throwaway copy of that commit.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} command Lint command line, without files.
 * @param {string[]} files Files the card changed.
 * @param {number} deadline Time (ms since the epoch) by which the commands must have ended.
 * @returns {Promise<string[] | undefined>} The base's problems, or nothing when the base could not be linted.
 */
async function lintAtBase(
    repository: Repository,
    command: string,
    files: string[],
    deadline: number,
): Promise<string[] | undefined> {
    const copy = await temporaryFolder("odg-team-base-");

    try {
        if (!await didCopyBase(repository, copy, deadline)) return undefined;

        const presence = await Promise.all(files.map(async (file) => isPresent(path.join(copy, file))));
        const present = files.filter((_file, index) => presence[index]);

        if (present.length === 0) return present;

        const line = [ command, ...present.map((file) => quoted(file)) ].join(" ");
        const result = await shell(copy, line, deadline - Date.now());
        const problems = problemLines("lint", result.out + result.err, copy);

        return result.status !== 0 && problems.length === 0 ? undefined : problems;
    } catch {
        return undefined;
    } finally {
        await remove(copy);
    }
}

/**
 * Marks each lint problem as caused by the card or already at the base, new ones first. A problem counts as on
 * the base while the base has as many of the same file, message and rule.
 *
 * @param {string[]} problems Problems of the changed files.
 * @param {string[] | undefined} atBase Problems of the same files at the base; nothing leaves the list unmarked.
 * @returns {string[]} The problems, each ending in `(new)` or `(on base)`.
 */
function markNew(problems: string[], atBase: string[] | undefined): string[] {
    const remaining = new Map<string, number>();

    if (atBase === undefined) return problems;

    for (const problem of atBase) remaining.set(problemKey(problem), (remaining.get(problemKey(problem)) ?? 0) + 1);

    const marked = problems.map((problem) => {
        const count = remaining.get(problemKey(problem)) ?? 0;

        remaining.set(problemKey(problem), count - 1);

        return problem.concat(count > 0 ? baseMark : newMark);
    });

    const caused = marked.filter((problem) => problem.endsWith(newMark));

    return [ ...caused, ...marked.filter((problem) => !caused.includes(problem)) ];
}

/**
 * Counts the marked lint problems, for the headings of the log and the summary.
 *
 * @param {string[]} problems Problems of one check.
 * @returns {string} ` (N new, M on base)`, or nothing when the problems are not marked.
 */
function markCount(problems: string[]): string {
    const caused = problems.filter((problem) => problem.endsWith(newMark)).length;
    const onBase = problems.filter((problem) => problem.endsWith(baseMark)).length;
    const intermittent = problems.filter((problem) => problem.endsWith(intermittentMark)).length;
    const counts = intermittent === 0 ? "" : `, ${intermittent} intermittent`;

    return caused + onBase + intermittent === 0 ? "" : ` (${caused} new, ${onBase} on base${counts})`;
}

/**
 * Decides the command line of a check: lint gets the files the card changed as arguments, so only they are
 * judged; tsc and the tests always run on the whole project (a project that does not build cannot ship).
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckNameType} name Which check: tsc, lint or test.
 * @returns {Promise<string | undefined>} Command line, or nothing when there is nothing to run.
 */
async function scopedCommand(repository: Repository, name: CheckNameType): Promise<string | undefined> {
    const command = await commandFor(repository, name);
    const files = name === "lint" ? await repository.changedFiles() : [];

    if (command === undefined || name !== "lint") return command;

    return files.length === 0 ? undefined : [ command, ...files.map((file) => quoted(file)) ].join(" ");
}

/**
 * Marks a failed lint's problems against the merge-base, when there are some and the lint command is known.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string[]} found Problems of the changed files.
 * @param {number} deadline Time (ms since the epoch) by which the base lint must have ended.
 * @returns {Promise<string[]>} The problems, marked `(new)` or `(on base)` when the base could be linted.
 */
async function lintProblems(repository: Repository, found: string[], deadline: number): Promise<string[]> {
    const command = await commandFor(repository, "lint");

    return command === undefined || found.length === 0
        ? found
        : markNew(found, await lintAtBase(repository, command, await repository.changedFiles(), deadline));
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
 * Identifies a test failure without the time it took.
 *
 * @param {string} problem A `FAIL` line: `FAIL  tests/a.test.ts > suite > name 12ms`.
 * @returns {string} The line without its duration, its spaces collapsed.
 */
function testKey(problem: string): string {
    return problem.replace(testDuration, "").replaceAll(/\s+/gu, " ");
}

/**
 * The test file of a failure.
 *
 * @param {string} problem A `FAIL` line.
 * @returns {string} The path after `FAIL`, as the runner prints it.
 */
function failedFile(problem: string): string {
    return problem.split(/\s+/u, failLineFields).at(-1) ?? "";
}

/**
 * Runs the given test files and lists what failed.
 *
 * @param {string} cwd Where to run: the repository or the merge-base copy.
 * @param {string} command Test command, without files.
 * @param {string[]} files Paths of the test files, from the top level.
 * @param {number} deadline Time (ms since the epoch) by which the run must have ended.
 * @returns {Promise<Set<string> | undefined>} The failures (testKey), or nothing when the run failed without a `FAIL`
 * line to show why.
 */
async function testFailures(
    cwd: string,
    command: string,
    files: string[],
    deadline: number,
): Promise<Set<string> | undefined> {
    const result = await shell(cwd, [ command, ...files.map((file) => quoted(file)) ].join(" "), deadline - Date.now());
    const output = result.out + result.err;
    const failures = problemLines("test", output, cwd).map((problem) => testKey(problem));
    const isUnexplained = result.status !== 0 && (failures.length === 0 || unexplainedFailure.test(output));

    return isUnexplained ? undefined : new Set(failures);
}

/**
 * Runs the given test files at the merge-base, in a throwaway copy of that commit with the working tree's `.env*`.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} command Test command, without files.
 * @param {string[]} files Test files; the ones the base lacks are left out.
 * @param {number} deadline Time (ms since the epoch) by which the commands must have ended.
 * @returns {Promise<Set<string> | undefined>} The base's failures, or nothing when the base could not tell.
 */
async function testsAtBase(
    repository: Repository,
    command: string,
    files: string[],
    deadline: number,
): Promise<Set<string> | undefined> {
    const copy = await temporaryFolder("odg-team-base-");

    try {
        if (!await didCopyBase(repository, copy, deadline)) return undefined;

        await copyLocalEnvironment(repository.path, copy);

        const presence = await Promise.all(files.map(async (file) => isPresent(path.join(copy, file))));
        const present = files.filter((_file, index) => presence[index]);

        return present.length === 0 ? new Set() : await testFailures(copy, command, present, deadline);
    } catch {
        return undefined;
    } finally {
        await remove(copy);
    }
}

/**
 * Tells whether a test failure is intermittent: its file had no failure when it ran again, and the card did not change
 * it (the card's own tests must pass every run).
 *
 * @param {string} problem A `FAIL` line of the first run.
 * @param {Set<string> | undefined} again The failures of the second run; nothing when it could not tell.
 * @param {string[]} changed Files the card changed.
 * @returns {boolean} True for an intermittent failure.
 */
function isIntermittent(problem: string, again: Set<string> | undefined, changed: string[]): boolean {
    const file = failedFile(problem);

    const isGone = again !== undefined && [ ...again ].every((failure) => failedFile(failure) !== file);

    return isGone && !changed.includes(file);
}

/**
 * Marks each test failure: `(intermittent)` when the failed files pass a second run and the card did not change that
 * file, `(on base)` when it still fails and fails at the merge-base too, else `(new)`. New ones first.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} command Test command, without files.
 * @param {string[]} found The `FAIL` lines of the run.
 * @param {number} deadline Time (ms since the epoch) by which the reruns must have ended.
 * @returns {Promise<string[]>} The failures, marked; unmarked when nothing could be rerun.
 */
async function testProblems(
    repository: Repository,
    command: string,
    found: string[],
    deadline: number,
): Promise<string[]> {
    const files = [ ...new Set(found.map((problem) => failedFile(problem))) ];

    if (files.length === 0 || deadline <= Date.now()) return found;

    const [ again, changed ] = await Promise.all([
        testFailures(repository.path, command, files, deadline),
        repository.changedFiles(),
    ]);
    const failing = found.filter((problem) => !isIntermittent(problem, again, changed));
    const failingFiles = [ ...new Set(failing.map((problem) => failedFile(problem))) ];
    const atBase = failing.length === 0 ? undefined : await testsAtBase(repository, command, failingFiles, deadline);
    const marked = found.map((problem) => {
        if (isIntermittent(problem, again, changed)) return problem.concat(intermittentMark);

        return problem.concat(atBase?.has(testKey(problem)) === true ? baseMark : newMark);
    });

    const caused = marked.filter((problem) => problem.endsWith(newMark));

    return [ ...caused, ...marked.filter((problem) => !caused.includes(problem)) ];
}

/**
 * Tells whether a failed test run is fully explained by failures that are not the card's.
 *
 * @param {string} output What the run printed.
 * @param {string[]} problems Its failures, marked.
 * @returns {boolean} True when every failure is `(on base)` or `(intermittent)` and the output shows no other cause.
 */
function isExcusedTestRun(output: string, problems: string[]): boolean {
    const isMarked = problems.length > 0
        && problems.every((problem) => excusedMarks.some((mark) => problem.endsWith(mark)));

    return isMarked && !unexplainedFailure.test(output);
}

/**
 * Marks the problems of a failed check: lint against the merge-base; tests rerun, then against the merge-base, and
 * passed when no failure is the card's.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckNameType} name Which check: tsc, lint or test.
 * @param {FailureInterface} failure The command, what it printed, its problems and the run's deadline.
 * @returns {Promise<JudgedInterface>} The problems, marked when they could be, and the check's status.
 */
async function judgeFailure(
    repository: Repository,
    name: CheckNameType,
    failure: FailureInterface,
): Promise<JudgedInterface> {
    const {
        command,
        deadline,
        found,
        output,
    } = failure;

    if (name === "lint") return { problems: await lintProblems(repository, found, deadline), status: "failed" };
    if (name !== "test" || command === undefined) return { problems: found, status: "failed" };

    const problems = await testProblems(repository, command, found, deadline);

    return { problems, status: isExcusedTestRun(output, problems) ? "passed" : "failed" };
}

/**
 * The result of a check with no command: a failure for the tests when the card requires them, else nothing (skipped).
 *
 * @param {boolean} isMissingTest Whether the tests are required and the repository has none.
 * @returns {ProgramResultInterface | undefined} The failure, or nothing.
 */
function missingResult(isMissingTest: boolean): ProgramResultInterface | undefined {
    return isMissingTest ? { err: missingTest, out: "", status: 1 } : undefined;
}

/**
 * Runs one check within what is left of the run's time.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckNameType} name Which check: tsc, lint or test.
 * @param {CheckRunInterface} run The run's deadline, and whether a repository with no tests fails.
 * @returns {Promise<CheckResultInterface>} Its status, time, problems and output tail.
 */
async function runCheck(
    repository: Repository,
    name: CheckNameType,
    run: CheckRunInterface,
): Promise<CheckResultInterface> {
    const command = await scopedCommand(repository, name);
    const started = Date.now();
    const remaining = run.deadline - started;
    const isMissingTest = command === undefined && name === "test" && run.isTestRequired;
    const unrun = remaining > 0 ? undefined : { err: outOfTime, out: "", status: 1 };
    const result = command === undefined
        ? missingResult(isMissingTest)
        : unrun ?? await shell(repository.path, command, remaining);
    const output = result === undefined ? noCommand : (result.out + result.err).trimEnd();
    const status = result?.status === 0 ? "passed" : "failed";
    const found = isMissingTest ? [ missingTest ] : problemLines(name, output, repository.path);
    const failure = {
        command,
        deadline: run.deadline,
        found,
        output,
    };
    const judged = status === "failed" ? await judgeFailure(repository, name, failure) : { problems: found, status };

    return {
        command: command ?? "",
        name,
        problems: judged.problems,
        seconds: Math.round((Date.now() - started) / millisecondsPerSecond),
        status: result === undefined ? "skipped" : judged.status,
        tail: output.split("\n").slice(-tailLines).join("\n"),
    };
}

/**
 * Writes the human log of a repository's check next to its record, under the session root's `.odg/`, which the
 * tree snapshot and the changed files leave out.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckRecordInterface} record Results.
 * @returns {Promise<string>} Path of the log: `<root>/.odg/<card>/repos/<repo>/check.log`.
 */
async function writeLog(repository: Repository, record: CheckRecordInterface): Promise<string> {
    const log = path.join(repository.artifacts, "check.log");
    const sections = record.results.map((result) => [
        `## ${result.name} — ${result.status} (${result.seconds}s, ${result.problems.length} problems)${markCount(result.problems)}`,
        `$ ${result.command}`,
        ...result.problems.slice(0, shownProblems).map((problem) => "PROBLEM ".concat(problem)),
        result.tail,
        "",
    ].join("\n"));
    const header = [ `# Check — ${repository.name} — ${record.checkedAt}`, "", `HEAD ${record.head} · tree ${record.tree}`, "" ];

    await writeText(log, [ ...header, ...sections ].join("\n"));

    return log;
}

/**
 * Tells whether a check's problems go to the summary: a failed check, or tests whose failures were excused.
 *
 * @param {CheckResultInterface} result One check of the repository.
 * @returns {boolean} True when the developer must see its problems.
 */
function isShown(result: CheckResultInterface): boolean {
    const hasTestFailures = result.name === "test" && result.problems.length > 0;

    return result.status === "failed" || hasTestFailures;
}

/**
 * Checks one repository, records it and describes it.
 *
 * @param {CheckRunInterface} run Checks to run and the deadline of the whole run.
 * @param {Repository} repository One of the card's repositories.
 * @returns {Promise<CheckedInterface>} Whether no check failed, and the lines to print.
 */
async function checkRepository(run: CheckRunInterface, repository: Repository): Promise<CheckedInterface> {
    const tree = await repository.workingTree();
    const head = await repository.git([ "rev-parse", "HEAD" ]);
    const results: CheckResultInterface[] = [];

    /* One check after the other: they share the run's deadline and the repository's files. */
    for (const name of run.names) results.push(await runCheck(repository, name, run));

    const failed = results.filter((result) => result.status === "failed");
    const record: CheckRecordInterface = {
        checkedAt: new Date().toISOString(),
        head,
        isPassing: failed.length === 0 && run.names.length === checkNames.length,
        results,
        tree,
    };
    const summary = results.map((result) => `${result.name} ${result.status}`).join(", ");
    const shown = results.filter((result) => isShown(result));
    const details = shown.map((result) => {
        const lines = result.problems.length > 0 ? result.problems.slice(0, shownProblems) : [ result.tail ];

        return [ `--- ${repository.name} ${result.name}${markCount(result.problems)}: ${result.command}`, ...lines, "" ].join("\n");
    });

    await writeCheck(repository, record);

    const log = await writeLog(repository, record);

    return { isPassing: failed.length === 0, text: `${repository.name}: ${summary} — ${log}\n${details.join("")}` };
}

export type { CheckRunInterface };

export {
    checkNames,
    checkRepository,
    commandFor,
    copyLocalEnvironment,
    didCopyBase,
    quoted,
    shell,
};
