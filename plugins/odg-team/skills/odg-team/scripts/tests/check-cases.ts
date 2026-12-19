/*
 * Regression cases of check.ts's test check: each failure marked `(new)`, `(on base)` or `(intermittent)`, the check
 * passing only when no failure is the card's, and the reruns made only when the tests fail. A throwaway repository
 * runs a fake runner that fails the tests listed in `always.txt` on every run and those in `suite.txt` only in a full
 * run; the merge-base has its own lists.
 *
 * Usage: bun check-cases.ts. Prints the failed cases. Exit: 0 every case passed · 1 a case failed.
 */
import path from "node:path";

import type { CheckResultInterface } from "../lib/check-record.ts";
import { checkRepository } from "../lib/checks.ts";
import { TeamConfig } from "../lib/config.ts";
import {
    readTextIfPresent,
    remove,
    temporaryFolder,
    writeText,
} from "../lib/files.ts";
import { runProgram } from "../lib/process.ts";
import { Repository } from "../lib/repository.ts";

interface ScenarioInterface {
    name: string;

    /** Files of the merge-base and of the card (over the base); `runner.sh` comes with every base. */
    base: Record<string, string>;
    card: Record<string, string>;
    status: string;
    problems: string[];

    /** How many times the runner ran: the suite, the rerun of the failed files, the merge-base. */
    runs: number;
}

interface OutcomeInterface {
    result: CheckResultInterface | undefined;
    runs: number;
}

const oldTest = "tests/old.test.ts";
const oldOnBase = `FAIL  ${oldTest} > case 3ms (on base)`;

/**
 * The fake test runner, committed in every merge-base.
 *
 * @param {string} log File where each run appends a line.
 * @returns {string} The script.
 */
function runner(log: string): string {
    return [
        "#!/bin/sh",
        `echo run >> '${log}'`,
        "status=0",
        "for t in $(cat always.txt 2>/dev/null); do",
        "    if [ $# -eq 0 ] || echo \" $* \" | grep -q \" $t \"; then echo \" FAIL  $t > case 3ms\"; status=1; fi",
        "done",
        "if [ $# -eq 0 ]; then",
        "    for t in $(cat suite.txt 2>/dev/null); do echo \" FAIL  $t > case 9ms\"; status=1; done",
        "fi",
        "cat note.txt 2>/dev/null",
        "exit $(cat exit.txt 2>/dev/null || echo $status)",
    ].join("\n");
}

const scenarios: ScenarioInterface[] = [
    {
        base: {},
        card: { "src/a.ts": "a" },
        name: "passing tests run once",
        problems: [],
        runs: 1,
        status: "passed",
    },
    {
        base: { "always.txt": oldTest, [oldTest]: "old" },
        card: { "src/a.ts": "a" },
        name: "a failure of the merge-base too is on base and does not fail the check",
        problems: [ oldOnBase ],
        runs: 3,
        status: "passed",
    },
    {
        base: { "always.txt": oldTest, "tests/b.test.ts": "b", [oldTest]: "old" },
        card: { "always.txt": `${oldTest} tests/b.test.ts` },
        name: "a failure the merge-base does not have is new",
        problems: [ "FAIL  tests/b.test.ts > case 3ms (new)", oldOnBase ],
        runs: 3,
        status: "failed",
    },
    {
        base: { "tests/c.test.ts": "c" },
        card: { "suite.txt": "tests/c.test.ts" },
        name: "a failure gone on the rerun, in a file the card did not change, is intermittent",
        problems: [ "FAIL  tests/c.test.ts > case 9ms (intermittent)" ],
        runs: 2,
        status: "passed",
    },
    {
        base: {},
        card: { "suite.txt": "tests/d.test.ts", "tests/d.test.ts": "d" },
        name: "a failure gone on the rerun in a file the card changed is new",
        problems: [ "FAIL  tests/d.test.ts > case 9ms (new)" ],
        runs: 2,
        status: "failed",
    },
    {
        base: { "always.txt": oldTest, [oldTest]: "old" },
        card: { "note.txt": "Unhandled Rejection" },
        name: "an error outside the FAIL lines keeps the check failed",
        problems: [ oldOnBase ],
        runs: 3,
        status: "failed",
    },
    {
        base: {},
        card: { "exit.txt": "1" },
        name: "a failure without FAIL lines is not rerun",
        problems: [],
        runs: 1,
        status: "failed",
    },
];

/**
 * Runs Git in the fixture.
 *
 * @param {string} cwd The fixture repository.
 * @param {string[]} gitArguments What to run: `init`, `add`, `commit`…
 * @returns {Promise<string>} Its output.
 */
async function git(cwd: string, gitArguments: string[]): Promise<string> {
    const identity = [ "-c", "user.name=odg", "-c", "user.email=odg@localhost", "-c", "commit.gpgsign=false" ];
    const result = await runProgram("git", [ ...identity, ...gitArguments ], { cwd });

    if (result.status !== 0) throw new Error(`git ${gitArguments.join(" ")}: ${result.err}`);

    return result.out.trim();
}

/**
 * Writes files into a folder.
 *
 * @param {string} folder Where.
 * @param {Record<string, string>} files Path and content of each file.
 * @returns {Promise<void>}
 */
async function writeFiles(folder: string, files: Record<string, string>): Promise<void> {
    await Promise.all(Object.entries(files)
        .map(async ([ file, content ]) => writeText(path.join(folder, file), content)));
}

/**
 * Builds the repository of a scenario (merge-base committed as `origin/main`, the card on top, uncommitted) and runs
 * the test check.
 *
 * @param {ScenarioInterface} scenario The case.
 * @returns {Promise<OutcomeInterface>} The test result and how many times the runner ran.
 */
async function runScenario(scenario: ScenarioInterface): Promise<OutcomeInterface> {
    const root = await temporaryFolder("odg-team-check-");
    const repository = path.join(root, "app");
    const log = path.join(root, "runs.log");

    try {
        await writeFiles(repository, { ...scenario.base, "runner.sh": runner(log) });
        await git(repository, [ "init", "--quiet" ]);
        await git(repository, [ "add", "." ]);
        await git(repository, [ "commit", "--quiet", "-m", "base" ]);
        await git(repository, [ "update-ref", "refs/remotes/origin/main", "HEAD" ]);
        await writeFiles(repository, scenario.card);

        const config = new TeamConfig(root, { check_test: "sh runner.sh", vcs_target_branch: "main" });
        const run = { deadline: Date.now() + 60_000, isTestRequired: true, names: [ "test" as const ] };
        const artifacts = path.join(root, ".odg", "IN-1", "repos", "app");

        await checkRepository(run, new Repository({
            artifacts,
            config,
            name: "app",
            path: repository,
        }));

        const text = await readTextIfPresent(path.join(artifacts, "check.json")) ?? "{}";
        const record = JSON.parse(text) as { results?: CheckResultInterface[] };
        const runs = await readTextIfPresent(log) ?? "";

        return { result: record.results?.at(0), runs: runs.split("\n").filter(Boolean).length };
    } finally {
        await remove(root);
    }
}

/**
 * Runs every scenario.
 *
 * @returns {Promise<string[]>} The failed cases, with what was seen.
 */
async function failedCases(): Promise<string[]> {
    const outcomes = await Promise.all(scenarios.map(async (scenario) => runScenario(scenario)));

    const seen = outcomes.map(({ result, runs }) => JSON.stringify({
        problems: result?.problems,
        runs,
        status: result?.status,
    }));

    return scenarios
        .filter((scenario, index) => seen[index] !== JSON.stringify({
            problems: scenario.problems,
            runs: scenario.runs,
            status: scenario.status,
        }))
        .map((scenario) => `${scenario.name}: ${seen[scenarios.indexOf(scenario)]}`);
}

const failed = await failedCases();

process.stdout.write([ ...failed.map((line) => "FAIL ".concat(line)), `${failed.length} failed`, "" ].join("\n"));
process.exitCode = failed.length === 0 ? 0 : 1;
