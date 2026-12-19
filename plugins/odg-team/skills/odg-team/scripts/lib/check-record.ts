/*
 * What check.ts records for each repository, under the session root (`.odg/<card>/repos/<repo>/check.json`: the
 * last check; `history.jsonl`: one line per check, with the type errors and lint rules it found, so what the
 * developer broke on the way is not lost), and how deliver.ts reads it to refuse a commit, push or merge request whose
 * working tree was not checked.
 */
import path from "node:path";

import { appendText, readTextIfPresent, writeText } from "./files.ts";
import type { Repository } from "./repository.ts";

type CheckNameType = "lint" | "test" | "tsc";

type CheckStatusType = "failed" | "passed" | "skipped";

interface CheckResultInterface {
    name: CheckNameType;
    command: string;
    status: CheckStatusType;
    seconds: number;
    tail: string;
    problems: string[];
}

interface CheckRecordInterface {
    tree: string;
    head: string;
    isPassing: boolean;
    checkedAt: string;
    results: CheckResultInterface[];
}

/* One line of history.jsonl: a check, and the type error codes and lint rules it found (`(on base)` left out). */
interface CheckHistoryInterface {
    checkedAt: string;
    head: string;
    isPassing: boolean;
    problems: string[];
}

const jsonIndent = 2;

/* A tsc problem of check.ts: `file:line TS1234 message`. */
const tscProblem = /^[^:]+:\d+ (?<code>TS\d+) /u;

/* A lint problem of check.ts: `file:line message rule`, marked ` (new)` or ` (on base)` when the base was linted. */
const lintProblem = /^[^:]*:\d+ (?<message>.*?) (?<rule>\S+)(?<mark> \(new\)| \(on base\))?$/u;

/* A rule id: `rule-name`, `plugin/rule-name` or `@scope/plugin/rule-name`; a core rule of one word is listed. */
const ruleName = /^@?[a-z][\w\-./]*$/u;
const singleWordRules = new Set([
    "camelcase",
    "complexity",
    "curly",
    "eqeqeq",
    "indent",
    "quotes",
    "radix",
    "semi",
    "strict",
    "yoda",
]);

/* The old record format, `file|TS1234|message` for tsc and `file|message|rule` for lint. */
const minimumOldParts = 3;

/**
 * Tells whether a lint rule id looks like one (a message's last word does not).
 *
 * @param {string} rule The last word of a lint problem.
 * @returns {boolean} True for a rule id.
 */
function isRuleName(rule: string): boolean {
    return ruleName.test(rule) && (/[-/]/u.test(rule) || singleWordRules.has(rule));
}

/**
 * The type error code or lint rule of a problem line of check.json, in the current format or the old `a|b|c` one.
 *
 * @param {string} problem One problem line.
 * @returns {string | undefined} `TS1234` or the rule; undefined for `(on base)`, a warning with no rule or no problem.
 */
function problemCode(problem: string): string | undefined {
    const tsc = tscProblem.exec(problem)?.groups;

    if (tsc !== undefined) return tsc.code;

    const lint = lintProblem.exec(problem)?.groups;

    if (lint !== undefined) {
        const isOnBase = lint.mark === " (on base)";

        return isOnBase || lint.message.startsWith("File ignored") || !isRuleName(lint.rule) ? undefined : lint.rule;
    }

    const parts = problem.split("|");
    const code = /^TS\d+$/u.test(parts[1] ?? "") ? parts[1] : parts.at(-1);

    return code === undefined || parts.length < minimumOldParts || /\s/u.test(code) ? undefined : code;
}

/**
 * The type error codes and lint rules of a check, one per problem, `(on base)` left out.
 *
 * @param {CheckResultInterface[]} results The check's results.
 * @returns {string[]} Codes and rules, in the order of the problems.
 */
function problemCodes(results: CheckResultInterface[]): string[] {
    return results
        .filter((result) => result.name === "tsc" || result.name === "lint")
        .flatMap((result) => result.problems)
        .flatMap((problem) => problemCode(problem) ?? []);
}

/**
 * Path of a repository's check record.
 *
 * @param {Repository} repository One of the card's repositories.
 * @returns {string} `<root>/.odg/<card>/repos/<repo>/check.json`.
 */
function recordFile(repository: Repository): string {
    return path.join(repository.artifacts, "check.json");
}

/**
 * Reads a repository's last check.
 *
 * @param {Repository} repository One of the card's repositories.
 * @returns {Promise<CheckRecordInterface | undefined>} The record, if any.
 */
async function readCheck(repository: Repository): Promise<CheckRecordInterface | undefined> {
    const text = await readTextIfPresent(recordFile(repository));

    return text === undefined ? undefined : JSON.parse(text) as CheckRecordInterface;
}

/**
 * Writes a repository's last check and appends it to the repository's check history.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {CheckRecordInterface} record Results.
 */
async function writeCheck(repository: Repository, record: CheckRecordInterface): Promise<void> {
    const entry: CheckHistoryInterface = {
        checkedAt: record.checkedAt,
        head: record.head,
        isPassing: record.isPassing,
        problems: problemCodes(record.results),
    };

    await writeText(recordFile(repository), `${JSON.stringify(record, null, jsonIndent)}\n`);
    await appendText(path.join(repository.artifacts, "history.jsonl"), `${JSON.stringify(entry)}\n`);
}

/**
 * Tells why one repository's last check does not cover its current working tree.
 *
 * @param {Repository} repository One of the card's repositories.
 * @returns {Promise<string[]>} Its problem, or none.
 */
async function repositoryCheckProblems(repository: Repository): Promise<string[]> {
    const record = await readCheck(repository);
    const failed = record?.results.filter((result) => result.status === "failed")
        .map((result) => result.name) ?? [];

    if (record === undefined) {
        const files = await repository.changedFiles();

        return files.length === 0 ? [] : [ `${repository.name}: check.ts never ran` ];
    }

    if (record.tree !== await repository.workingTree()) return [ `${repository.name}: the working tree changed after the last check` ];
    if (!record.isPassing) return [ `${repository.name}: ${failed.join(", ") || "a partial check (--only)"} did not pass` ];

    return [];
}

/**
 * Tells why the repositories' last check does not cover their current working trees. A repository with no change
 * of the card and no check needs none.
 *
 * @param {Repository[]} repositories The card's repositories, from the refinement's Touched areas.
 * @returns {Promise<string[]>} Problems; none when every repository passed a full check on its current tree.
 */
async function checkProblems(repositories: Repository[]): Promise<string[]> {
    const problems = await Promise.all(repositories.map(async (repository) => repositoryCheckProblems(repository)));

    return problems.flat();
}

export type {
    CheckHistoryInterface,
    CheckNameType,
    CheckRecordInterface,
    CheckResultInterface,
    CheckStatusType,
};

export {
    checkProblems,
    problemCode,
    problemCodes,
    writeCheck,
};
