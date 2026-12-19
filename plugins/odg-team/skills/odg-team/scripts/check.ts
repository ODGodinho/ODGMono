/*
 * Check: runs each of the card's repositories' type check, lint and tests, and records the result (rules in
 * lib/checks.ts: lint on the changed files, each problem marked `(new)` or `(on base)`; tsc on the whole project,
 * every error failing; tests on the whole project, each failure marked `(new)`, `(on base)` or `(intermittent)`, only
 * new ones failing). The developer runs it before each review and before the report; `deliver.ts`
 * reads the record.
 *
 * Usage: bun check.ts <card> [--root <directory>] [--repo <name>]... [--only tsc,lint,test]
 * Commands: `check_tsc`, `check_lint`, `check_test` from the configuration (repository over root); unset,
 * `bun run` of the package.json script `tsc:check` or `typecheck`, `lint`, `test`; without the script, the
 * repository's own `tsc --noEmit` or `eslint` through `bunx --bun`. Nothing to run is skipped and reported, except
 * the tests: no test command fails, unless the refinement's QA level is `none`.
 * `--only` runs a subset, which never counts as a passing check for deliver.ts. The whole run has 570 s: a
 * command still running then is killed and fails, and the next ones fail unrun; check one repository at a time
 * with `--repo` then.
 * Writes, under the session root, .odg/<card>/repos/<repo>/check.json and check.log.
 * The repositories come from the refinement's Touched areas (lib/card.ts); without `--repo`, one that is
 * not on the card branch or has no change is skipped (nothing of the card to check there).
 * Exit: 0 every check passed · 1 a check failed, a usage error or a Git failure · 2 no repository found for the card.
 */
import path from "node:path";
import { parseArgs } from "node:util";

import { CardFolder } from "./lib/card.ts";
import type { CheckNameType } from "./lib/check-record.ts";
import { checkNames, checkRepository, type CheckRunInterface } from "./lib/checks.ts";
import type { Repository } from "./lib/repository.ts";

interface SelectionInterface {
    listed: Repository[];
    repositories: Repository[];
    skipped: string[];
}

const exitMissing = 2;

/* 570 s: the whole run fits in the Bash tool's 10-minute limit, so the record is always written. */
const runBudget = 570_000;
const usage = "usage: check.ts <card> [--root <directory>] [--repo <name>]... [--only tsc,lint,test]";

/**
 * Tells whether a repository holds the card's work: on the card branch with a change of its own.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} card Task id.
 * @returns {Promise<boolean>} True when there is something of the card to check.
 */
async function hasCardWork(repository: Repository, card: string): Promise<boolean> {
    const branch = await repository.git([ "branch", "--show-current" ]);

    if (branch !== repository.config.branchFor(card)) return false;

    const files = await repository.changedFiles();

    return files.length > 0;
}

/**
 * Picks the repositories to check: the ones named with `--repo`, else every one holding the card's work.
 *
 * @param {CardFolder} folder The card's folder.
 * @param {string[] | undefined} names Names given with `--repo`.
 * @returns {Promise<SelectionInterface>} To check, and the names left out.
 */
async function selectRepositories(folder: CardFolder, names?: string[]): Promise<SelectionInterface> {
    const listed = await folder.repositories();
    const selected = await Promise.all(listed.map(async (entry) => names?.includes(entry.name)
        ?? hasCardWork(entry, folder.card)));
    const repositories = listed.filter((_entry, index) => selected[index]);

    return {
        listed,
        repositories,
        skipped: listed.filter((entry) => !repositories.includes(entry)).map((entry) => entry.name),
    };
}

/**
 * Explains why nothing is checked.
 *
 * @param {string} card Task id.
 * @param {SelectionInterface} selection The card's repositories and the ones left out.
 * @param {boolean} isNamed Whether `--repo` was given.
 * @returns {number} Exit code.
 */
function refuse(card: string, selection: SelectionInterface, isNamed: boolean): number {
    const names = selection.listed.map((entry) => entry.name).join(", ");
    const named = isNamed ? `--repo must be one of: ${names}` : undefined;
    const missing = selection.listed.length === 0
        ? `no repository found for ${card}: check the Touched areas of .odg/${card}/refinement.md and repos_root`
        : named ?? `no repository of ${card} is on the card branch with a change (name one with --repo)`;

    process.stderr.write(`check: ${missing}\n`);

    return selection.listed.length === 0 ? exitMissing : 1;
}

/**
 * Reads `--only`.
 *
 * @param {string | undefined} only Comma-separated check names.
 * @returns {CheckNameType[] | undefined} The checks to run, in their usual order, or nothing when a name is unknown.
 */
function onlyChecks(only: string | undefined): CheckNameType[] | undefined {
    const names = only?.split(",").map((name) => name.trim()) ?? checkNames;

    const isKnown = names.every((name) => checkNames.includes(name as CheckNameType));

    return isKnown ? checkNames.filter((name) => names.includes(name)) : undefined;
}

/**
 * Checks the selected repositories within the run's time.
 *
 * @param {SelectionInterface} selection Repositories to check, and the ones left out.
 * @param {CheckNameType[]} names Checks to run.
 * @param {string | undefined} level The refinement's QA level.
 * @returns {Promise<number>} Exit code: 0 when every check passed.
 */
async function checkSelection(selection: SelectionInterface, names: CheckNameType[], level?: string): Promise<number> {
    const run: CheckRunInterface = { deadline: Date.now() + runBudget, isTestRequired: level !== "none", names };
    const skipped = selection.skipped.length === 0
        ? ""
        : `skipped, not on the card branch or no change: ${selection.skipped.join(", ")}\n`;
    const checked: Array<Awaited<ReturnType<typeof checkRepository>>> = [];

    /* One repository after the other, within the same deadline. */
    for (const repository of selection.repositories) checked.push(await checkRepository(run, repository));

    process.stdout.write(skipped + checked.map((entry) => entry.text).join(""));

    return checked.every((entry) => entry.isPassing) ? 0 : 1;
}

/**
 * Runs the command line.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            only: { type: "string" },
            repo: { multiple: true, type: "string" },
            root: { type: "string" },
        },
    });
    const card = positionals.at(0) ?? "";
    const names = onlyChecks(values.only);

    if (card === "" || names === undefined) {
        process.stderr.write(`${usage}\n`);

        return 1;
    }

    const folder = new CardFolder(path.resolve(values.root ?? process.cwd()), card);
    const selection = await selectRepositories(folder, values.repo);

    return selection.repositories.length === 0
        ? refuse(card, selection, values.repo !== undefined)
        : checkSelection(selection, names, await folder.qaLevel());
}

try {
    process.exitCode = await main();
} catch (error) {
    process.stderr.write(`check: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
}
