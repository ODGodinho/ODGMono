/*
 * Deliver: takes the card's staged change to an open merge request, one confirmed step at a time,
 * and writes the final report. It commits the index only: unstaged and untracked files stay out of the commit.
 * It never calls the tracker: the card's status and fields stay with the people.
 *
 * Usage (from the session root, or with --root <directory>):
 *   bun deliver.ts plan <card>      each repository's facts and next step; records what the person sees
 *   bun deliver.ts commit <card> --repo <name> --message <text> [--unchecked]
 *   bun deliver.ts push <card> --repo <name> [--unchecked]
 *   bun deliver.ts mr <card> --repo <name> --title <text> [--unchecked]      body: .odg/<card>/mr.md
 *   bun deliver.ts report <card>    rewrites report.md without network calls
 * `commit`, `push` and `mr` run only after the person confirms that step. Every step refuses a repository whose
 * branch is detached or is the target branch, whose target is unknown or whose remote cannot be read (`plan`
 * prints these as `problem:` and `next: blocked`), and so does a step of the QA agent's `qa/manual.md` the person
 * has not marked `passou` or `falhou` yet; a VCS CLI that cannot list merge requests blocks only `mr`.
 * `commit` and `push` also refuse when the repository changed since the last `plan` (commit: the working tree;
 * push: HEAD) and — unless --unchecked, which only the person may
 * ask for — when check.ts did not pass on the current working tree; push never forces. `mr` refuses until the
 * branch on the remote is at HEAD, and on an unchecked tree unless --unchecked. A run that gets past these checks
 * rewrites `.odg/<card>/report.md` and `.odg/<card>/mr.md` (mr.md is kept when the person edited it).
 * Configuration: `vcs`, `vcs_cli`, `vcs_env`, `vcs_remote`, `vcs_target_branch`; `branch` is only compared with
 * the current branch (references/config.md).
 * Exit: 0 done · 1 usage, a refused step or a failed command (the reason is printed) · 2 no repository for the card.
 */
import path from "node:path";
import { parseArgs } from "node:util";

import {
    CardFolder,
    type DeliveryInterface,
    type RepositoryDeliveryInterface,
} from "./lib/card.ts";
import { checkProblems } from "./lib/check-record.ts";
import { TeamConfig } from "./lib/config.ts";
import {
    mergeRequestTitle,
    repositoryDelivery,
    type RepositorySnapshotInterface,
    type StepType,
    writeReport,
} from "./lib/delivery.ts";
import { isPresent, readText } from "./lib/files.ts";
import { CardLearning } from "./lib/learning.ts";
import type { Repository } from "./lib/repository.ts";

type SnapshotFactsType = Omit<RepositorySnapshotInterface, "next">;

type LocalFactType = "ahead" | "checkProblems" | "head" | "recentSubjects" | "staged" | "tree" | "unstaged";

interface ContextInterface {
    folder: CardFolder;
    card: string;
    repositories: Repository[];
    delivery: DeliveryInterface;
    isOffline: boolean;
}

interface RefreshedInterface {
    snapshots: RepositorySnapshotInterface[];
    isBodyEdited: boolean;
}

interface OptionsInterface {
    repo: string | undefined;
    message: string | undefined;
    title: string | undefined;
    isUnchecked: boolean;
}

interface SelectedInterface {
    repository: Repository;
    facts: RepositorySnapshotInterface;
    record: RepositoryDeliveryInterface;
}

interface RemoteSideInterface {
    remote: string | undefined;
    mergeRequest: string | undefined;
    mergeRequestProblem?: string;
}

interface CommandInterface {
    name: string;
    context: ContextInterface;
    options: OptionsInterface;
}

const exitRefused = 1;
const exitMissing = 2;
const shortHead = 8;
const recentCount = 5;
const usage = [
    "usage: deliver.ts plan|commit|push|mr|report <card> [--repo <name>] [--message <text>] [--title <text>]",
    "[--unchecked] [--root <directory>]",
].join(" ");

/**
 * Prints a refusal.
 *
 * @param {string} reason Why the step did not run.
 * @returns {number} Exit code 1.
 */
function refuse(reason: string): number {
    process.stderr.write(`deliver: ${reason}\n`);

    return exitRefused;
}

/**
 * The current time for the delivery record.
 *
 * @returns {string} ISO timestamp.
 */
function now(): string {
    return new Date().toISOString();
}

/**
 * Lists a repository's files, `.odg/` left out.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string[]} gitArguments A Git command that prints one path per line.
 * @returns {Promise<string[]>} Paths relative to the top level.
 */
async function listedFiles(repository: Repository, gitArguments: string[]): Promise<string[]> {
    const output = await repository.git(gitArguments);

    return output.split("\n").filter((file) => file !== "" && !file.startsWith(".odg/"));
}

/**
 * Lists the files the next commit takes (the index) and the uncommitted ones it leaves out.
 *
 * @param {Repository} repository One of the card's repositories.
 * @returns {Promise<{ staged: string[]; unstaged: string[] }>} Staged files; unstaged and untracked files not in
 * the index.
 */
async function uncommittedFiles(repository: Repository): Promise<{ staged: string[]; unstaged: string[] }> {
    const staged = await listedFiles(repository, [ "diff", "--cached", "--name-only" ]);
    const changed = await listedFiles(repository, [ "diff", "--name-only" ]);
    const untracked = await listedFiles(repository, [ "ls-files", "--others", "--exclude-standard" ]);

    return { staged, unstaged: [ ...new Set(changed).union(new Set(untracked)) ] };
}

/**
 * Decides the repository's next delivery step: a repository with nothing staged and no commit over the target
 * holds nothing of the card and is done, whatever its branch.
 *
 * @param {SnapshotFactsType} facts Facts gathered so far.
 * @returns {StepType} blocked, commit, push, mr or done.
 */
function nextStep(facts: SnapshotFactsType): StepType {
    if (facts.staged.length === 0 && facts.ahead === 0) return "done";
    if (facts.problems.length > 0) return "blocked";
    if (facts.staged.length > 0) return "commit";
    if (facts.remoteHead !== facts.head) return "push";
    if (facts.mergeRequest !== undefined) return "done";

    return facts.mergeRequestProblem === undefined ? "mr" : "blocked";
}

/**
 * Keeps the last line of a failed call's error output.
 *
 * @param {string} text Standard error.
 * @returns {string} Its last non-empty line.
 */
function lastLine(text: string): string {
    return text.trim().split("\n").at(-1) ?? "";
}

/**
 * Reads the remote side: the branch's commit there and its open merge request.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string} branch Current branch.
 * @param {string[]} problems Problems found so far; a remote that cannot be read is added (it stops every step).
 * @returns {Promise<RemoteSideInterface>} Remote commit (empty when the branch is not there), merge request URL,
 * and why the merge requests could not be listed (it stops only `mr`).
 */
async function remoteSide(
    repository: Repository,
    branch: string,
    problems: string[],
): Promise<RemoteSideInterface> {
    const remote = await repository.remoteHead(branch);

    if (typeof remote !== "string") {
        problems.push(`cannot read ${repository.remote}: ${lastLine(remote.err)}`);

        return { mergeRequest: undefined, remote: undefined };
    }

    if (remote === "") return { mergeRequest: undefined, remote };

    const found = await repository.mergeRequest(branch);

    if (typeof found === "object") {
        return {
            mergeRequest: undefined,
            mergeRequestProblem: `cannot list merge requests with ${repository.cli}: ${lastLine(found.err)}`,
            remote,
        };
    }

    return { mergeRequest: found, remote };
}

/**
 * Counts the commits HEAD has over the remote target branch.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string | undefined} target Target branch.
 * @returns {Promise<number | undefined>} The count, or nothing when the remote branch is not fetched.
 */
async function aheadOfTarget(repository: Repository, target: string | undefined): Promise<number | undefined> {
    if (target === undefined) return undefined;

    const reference = await repository.git([ "rev-parse", "--verify", "--quiet", `refs/remotes/${repository.remote}/${target}` ]);

    return reference === "" ? undefined : Number(await repository.git([ "rev-list", "--count", `${reference}..HEAD` ]));
}

/**
 * Lists what stops every step in a repository.
 *
 * @param {string} branch Current branch, empty when detached.
 * @param {string | undefined} target Branch merge requests target, from the remote's HEAD.
 * @param {string} remote Remote name.
 * @returns {string[]} Detached HEAD, unknown target, or delivering from the target itself.
 */
function branchProblems(branch: string, target: string | undefined, remote: string): string[] {
    return [
        ...branch === "" ? [ "detached HEAD: check out the card's branch" ] : [],
        ...target === undefined ? [ `the target branch is unknown: ${remote} has no HEAD` ] : [],
        ...branch !== "" && branch === target ? [ `on the target branch ${branch}: deliver from the card's branch` ] : [],
    ];
}

/**
 * Reads the remote side of a repository, or what the delivery recorded of it when offline or detached.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {Repository} repository One of the card's repositories.
 * @param {string} branch Current branch, empty when detached.
 * @param {string[]} problems Problems found so far; a remote that cannot be read is added.
 * @returns {Promise<RemoteSideInterface>} Remote commit, merge request URL and why merge requests are unknown.
 */
async function remoteFacts(
    context: ContextInterface,
    repository: Repository,
    branch: string,
    problems: string[],
): Promise<RemoteSideInterface> {
    const record = context.delivery.repositories[repository.name] as RepositoryDeliveryInterface | undefined;
    const recorded = record?.mergeRequest?.branch === branch ? record.mergeRequest.url : undefined;
    const pushed = record?.pushed?.branch === branch ? record.pushed.sha : undefined;

    return branch === "" || context.isOffline
        ? { mergeRequest: recorded, remote: pushed }
        : remoteSide(repository, branch, problems);
}

/**
 * Reads the local side of a repository, one Git call after the other.
 *
 * @param {Repository} repository One of the card's repositories.
 * @param {string | undefined} target Target branch.
 * @returns {Promise<Pick<SnapshotFactsType, LocalFactType>>} Commits ahead, check, HEAD, subjects, tree and files.
 */
async function localFacts(
    repository: Repository,
    target: string | undefined,
): Promise<Pick<SnapshotFactsType, LocalFactType>> {
    const ahead = await aheadOfTarget(repository, target);
    const checked = await checkProblems([ repository ]);
    const head = await repository.git([ "rev-parse", "HEAD" ]);
    const recent = await repository.git([ "log", `-${recentCount}`, "--format=%s" ]);
    const tree = await repository.workingTree();
    const files = await uncommittedFiles(repository);

    return {
        ahead,
        checkProblems: checked,
        head,
        recentSubjects: recent.split("\n").filter(Boolean),
        tree,
        ...files,
    };
}

/**
 * Gathers the delivery facts of one repository.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {Repository} repository One of the card's repositories.
 * @returns {Promise<RepositorySnapshotInterface>} Branches, tree, remote state, check and the next step.
 */
async function snapshotOf(context: ContextInterface, repository: Repository): Promise<RepositorySnapshotInterface> {
    const branch = await repository.git([ "branch", "--show-current" ]);
    const target = await repository.targetBranch(context.isOffline);
    const problems = [ ...branchProblems(branch, target, repository.remote), ...await context.folder.manualProblems() ];
    const side = await remoteFacts(context, repository, branch, problems);
    const facts: SnapshotFactsType = {
        branch,
        expectedBranch: repository.config.branchFor(context.card),
        mergeRequest: side.mergeRequest,
        mergeRequestProblem: side.mergeRequestProblem,
        name: repository.name,
        path: repository.path,
        problems,
        remote: repository.remote,
        remoteHead: side.remote,
        target,
        ...await localFacts(repository, target),
    };

    return { ...facts, next: nextStep(facts) };
}

/**
 * Describes a repository's branch line.
 *
 * @param {RepositorySnapshotInterface} facts One repository's snapshot.
 * @returns {string} Branch, target, HEAD, commits ahead and the remote state.
 */
function branchLine(facts: RepositorySnapshotInterface): string {
    const { remote } = facts;
    const expected = facts.branch === facts.expectedBranch ? "" : ` (the configured pattern gives ${facts.expectedBranch})`;
    const sameHead = facts.remoteHead === facts.head ? " (= HEAD)" : " (≠ HEAD)";
    const remoteState = facts.remoteHead === undefined || facts.remoteHead === ""
        ? `not on ${remote}`
        : `${remote} at ${facts.remoteHead.slice(0, shortHead)}${sameHead}`;
    const branch = facts.branch === "" ? "detached" : facts.branch;
    const ahead = facts.ahead === undefined ? "?" : String(facts.ahead);

    return `  branch: ${branch}${expected} → target ${facts.target ?? "unknown"}; HEAD ${facts.head.slice(0, shortHead)}, ${ahead} commit(s) ahead of the target; ${remoteState}`;
}

/**
 * Lists files in one line.
 *
 * @param {string[]} files Paths.
 * @returns {string} `none`, or the count and the paths.
 */
function fileList(files: string[]): string {
    return files.length === 0 ? "none" : [ String(files.length), files.join(", ") ].join(" — ");
}

/**
 * Describes a snapshot in a few lines.
 *
 * @param {RepositorySnapshotInterface} facts One repository's snapshot.
 * @returns {string} The lines, ending with `next:`.
 */
function describe(facts: RepositorySnapshotInterface): string {
    const { checkProblems: problems } = facts;
    const check = problems.length === 0 ? "passed on the current working tree" : problems.join("; ");
    const subjects = facts.recentSubjects.map((subject) => `"${subject}"`).join(" · ");
    const blockers = facts.next === "done" ? [] : [ ...facts.problems, facts.mergeRequestProblem ?? [] ].flat();
    const lines = [
        `repository ${facts.name} (${facts.path})`,
        branchLine(facts),
        `  check: ${check}`,
        `  staged (the commit takes these): ${fileList(facts.staged)}`,
        `  not staged (left out of the commit): ${fileList(facts.unstaged)}`,
        `  recent commit subjects: ${subjects === "" ? "none" : subjects}`,
        `  merge request: ${facts.mergeRequest ?? "none"}`,
        ...blockers.map((problem) => `  problem: ${problem}`),
        `  next: ${facts.next}`,
    ];

    return `${lines.join("\n")}\n`;
}

/**
 * Checks every repository's VCS configuration.
 *
 * @param {ContextInterface} context Card, folder and repositories.
 * @returns {string | undefined} The first configuration problem, or nothing.
 */
function configProblem(context: ContextInterface): string | undefined {
    return context.repositories.map((repository) => repository.vcsProblem()).find((found) => found !== undefined);
}

/**
 * Snapshots every repository, rewrites report.md and mr.md, and saves delivery.json (the body digest).
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @returns {Promise<RefreshedInterface>} One snapshot per repository, and whether mr.md was kept as the person
 * edited it.
 */
async function refresh(context: ContextInterface): Promise<RefreshedInterface> {
    const snapshots: RepositorySnapshotInterface[] = [];

    /* One repository after the other, as the plan prints them. */
    for (const repository of context.repositories) snapshots.push(await snapshotOf(context, repository));

    const { isBodyEdited } = await writeReport(context.folder, {
        card: context.card,
        delivery: context.delivery,
        snapshots,
        source: await context.folder.source(),
        title: await context.folder.title(),
    });

    await context.folder.saveDelivery(context.delivery);

    return { isBodyEdited, snapshots };
}

/**
 * Prints the plan: the summary and reviews, each repository, the suggested title and where the body and the report are.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {RefreshedInterface} refreshed One snapshot per repository, and whether mr.md was kept.
 */
async function printPlan(context: ContextInterface, refreshed: RefreshedInterface): Promise<void> {
    const { folder } = context;
    const kept = refreshed.isBodyEdited ? " (edited by the person: kept as is, not regenerated)" : "";
    const work = await folder.workLines();
    const source = await folder.source();
    const title = await folder.title();

    process.stdout.write(work + refreshed.snapshots.map(describe).join(""));
    process.stdout.write(`source: ${source ?? "unknown"}\n`);
    process.stdout.write(`merge request title (suggested): ${mergeRequestTitle(context.card, title)}\n`);
    process.stdout.write(`merge request body: ${folder.path("mr.md")}${kept}\nreport: ${folder.path("report.md")}\n`);
}

/**
 * Prints every repository and records what the person sees, so a later step can refuse a changed repository.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @returns {Promise<number>} Exit code.
 */
async function plan(context: ContextInterface): Promise<number> {
    const problem = configProblem(context);

    if (problem !== undefined) return refuse(problem);

    const refreshed = await refresh(context);

    for (const facts of refreshed.snapshots) {
        Object.assign(repositoryDelivery(context.delivery, facts.name), {
            plannedAt: now(),
            plannedHead: facts.head,
            plannedTree: facts.tree,
        });
    }

    await context.folder.saveDelivery(context.delivery);
    await printPlan(context, refreshed);

    return 0;
}

/**
 * Finds the repository a step acts on, with its current facts and delivery record.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {OptionsInterface} options Parsed options.
 * @returns {Promise<SelectedInterface | string>} The repository, or the refusal.
 */
async function select(context: ContextInterface, options: OptionsInterface): Promise<SelectedInterface | string> {
    const repository = context.repositories.find((candidate) => candidate.name === options.repo);
    const names = context.repositories.map((candidate) => candidate.name).join(", ");

    if (repository === undefined) return `--repo must be one of: ${names}`;

    const vcsProblem = repository.vcsProblem();

    if (vcsProblem !== undefined) return vcsProblem;

    const facts = await snapshotOf(context, repository);

    const record = repositoryDelivery(context.delivery, facts.name);

    return facts.problems.length > 0 ? facts.problems.join("; ") : { facts, record, repository };
}

/**
 * Refuses a step on an unchecked tree, unless the person asked for it.
 *
 * @param {RepositorySnapshotInterface} facts Current facts.
 * @param {OptionsInterface} options Parsed options.
 * @returns {string | undefined} The refusal, or nothing.
 */
function uncheckedProblem(facts: RepositorySnapshotInterface, options: OptionsInterface): string | undefined {
    return options.isUnchecked || facts.checkProblems.length === 0 ? undefined : `${facts.checkProblems.join("; ")}: run check.ts first (--unchecked only when the person asks to deliver without it)`;
}

/**
 * Finishes a step: records it, rewrites the report and prints the repository's new facts.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {Repository} repository The repository the step acted on.
 * @param {string} done What the step did.
 * @returns {Promise<number>} Exit code 0.
 */
async function finish(context: ContextInterface, repository: Repository, done: string): Promise<number> {
    await context.folder.saveDelivery(context.delivery);

    const refreshed = configProblem(context) === undefined ? await refresh(context) : undefined;
    const snapshots = refreshed?.snapshots ?? [];
    const facts = snapshots.find((candidate) => candidate.name === repository.name);

    process.stdout.write(`${done}\n${facts === undefined ? "" : describe(facts)}`);
    process.stdout.write(`report: ${context.folder.path("report.md")}\n`);

    return 0;
}

/**
 * Tells why a commit must not run.
 *
 * @param {SelectedInterface} selected Repository, facts and record.
 * @param {OptionsInterface} options Parsed options.
 * @returns {string | undefined} The refusal, or nothing.
 */
function commitProblem(selected: SelectedInterface, options: OptionsInterface): string | undefined {
    const { facts, record } = selected;

    if ((options.message?.trim() ?? "") === "") return "--message is required";
    if (facts.staged.length === 0) return `${facts.name}: nothing staged to commit`;
    if (record.plannedTree !== facts.tree) return `${facts.name}: the working tree changed since the last plan: run plan and confirm again`;

    return uncheckedProblem(facts, options);
}

/**
 * Commits the index the last plan showed: the staged files only.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {OptionsInterface} options Parsed options (`--repo`, `--message`, `--unchecked`).
 * @returns {Promise<number>} Exit code.
 */
async function commit(context: ContextInterface, options: OptionsInterface): Promise<number> {
    const selected = await select(context, options);
    const problem = typeof selected === "string" ? selected : commitProblem(selected, options);

    if (typeof selected === "string" || problem !== undefined) return refuse(problem ?? "");

    const { facts, record, repository } = selected;
    const message = options.message?.trim() ?? "";
    const committed = await repository.commit(message);

    if (committed.status !== 0) return refuse(`${facts.name}: git failed:\n${committed.out}${committed.err}`.trim());

    const sha = await repository.git([ "rev-parse", "HEAD" ]);

    record.commits.push({ date: now(), message, sha });
    Object.assign(record, { plannedHead: sha, plannedTree: await repository.workingTree() });

    return finish(context, repository, `committed ${facts.name}@${sha.slice(0, shortHead)}: ${message.split("\n", 1).at(0) ?? ""}`);
}

/**
 * Tells why a push must not run.
 *
 * @param {SelectedInterface} selected Repository, facts and record.
 * @param {OptionsInterface} options Parsed options.
 * @returns {string | undefined} The refusal, or nothing.
 */
function pushProblem(selected: SelectedInterface, options: OptionsInterface): string | undefined {
    const { facts, record, repository } = selected;

    if (facts.staged.length > 0) return `${facts.name}: staged files would not be pushed: commit first`;
    if (record.plannedHead !== facts.head) return `${facts.name}: HEAD changed since the last plan: run plan and confirm again`;
    if (facts.ahead === 0) return `${facts.name}: no commit ahead of ${facts.target ?? "the target"}`;
    if (facts.remoteHead === facts.head) return `${facts.name}: ${facts.branch} is already on ${repository.remote} at HEAD`;

    return uncheckedProblem(facts, options);
}

/**
 * Pushes the card's branch, never forcing.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {OptionsInterface} options Parsed options (`--repo`, `--unchecked`).
 * @returns {Promise<number>} Exit code.
 */
async function push(context: ContextInterface, options: OptionsInterface): Promise<number> {
    const selected = await select(context, options);
    const problem = typeof selected === "string" ? selected : pushProblem(selected, options);

    if (typeof selected === "string" || problem !== undefined) return refuse(problem ?? "");

    const { facts, record, repository } = selected;
    const pushed = await repository.push(facts.branch);

    if (pushed.status !== 0) return refuse(`${facts.name}: git push failed (never forced):\n${pushed.err}`.trim());

    record.pushed = { branch: facts.branch, date: now(), sha: facts.head };

    return finish(context, repository, `pushed ${facts.name} ${facts.branch}@${facts.head.slice(0, shortHead)} to ${repository.remote}`);
}

/**
 * Tells why a merge request must not be opened.
 *
 * @param {SelectedInterface} selected Repository, facts and record.
 * @param {OptionsInterface} options Parsed options.
 * @param {string} bodyFile Path of mr.md.
 * @returns {Promise<string | undefined>} The refusal, or nothing.
 */
async function mergeRequestProblem(
    selected: SelectedInterface,
    options: OptionsInterface,
    bodyFile: string,
): Promise<string | undefined> {
    const { facts, repository } = selected;

    if ((options.title?.trim() ?? "") === "") return "--title is required";
    if (facts.remoteHead !== facts.head) return `${facts.name}: push first: ${facts.branch} on ${repository.remote} is not at HEAD`;
    if (facts.mergeRequestProblem !== undefined) return `${facts.name}: ${facts.mergeRequestProblem}`;
    if (!await isPresent(bodyFile)) return `${bodyFile} missing: run plan`;

    return uncheckedProblem(facts, options);
}

/**
 * Opens the merge request through the configured CLI and records it.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {SelectedInterface} selected Repository, facts and record.
 * @param {string} title Merge request title the person confirmed.
 * @param {string} bodyFile Path of mr.md.
 * @returns {Promise<number>} Exit code.
 */
async function openMergeRequest(
    context: ContextInterface,
    selected: SelectedInterface,
    title: string,
    bodyFile: string,
): Promise<number> {
    const { facts, record, repository } = selected;
    const input = {
        body: await readText(bodyFile),
        bodyFile,
        branch: facts.branch,
        target: facts.target ?? "",
        title,
    };
    const created = await repository.openMergeRequest(input);

    if (typeof created === "object") return refuse(`${facts.name}: ${repository.cli} failed:\n${created.out}${created.err}`.trim());

    record.mergeRequest = {
        branch: facts.branch,
        date: now(),
        title,
        url: created,
    };

    return finish(context, repository, `opened the merge request of ${facts.name}: ${created}`);
}

/**
 * Opens the merge request of the card's branch, or records the one already open.
 *
 * @param {ContextInterface} context Card, folder and delivery.
 * @param {OptionsInterface} options Parsed options (`--repo`, `--title`).
 * @returns {Promise<number>} Exit code.
 */
async function mergeRequest(context: ContextInterface, options: OptionsInterface): Promise<number> {
    const bodyFile = context.folder.path("mr.md");
    const selected = await select(context, options);
    const title = options.title?.trim() ?? "";

    if (typeof selected === "string") return refuse(selected);

    const { facts, record, repository } = selected;

    if (facts.mergeRequest !== undefined) {
        record.mergeRequest = {
            branch: facts.branch,
            date: now(),
            title,
            url: facts.mergeRequest,
        };

        return finish(context, repository, `${facts.name}: a merge request is already open: ${facts.mergeRequest}`);
    }

    const problem = await mergeRequestProblem(selected, options, bodyFile);

    return problem === undefined ? openMergeRequest(context, selected, title, bodyFile) : refuse(problem);
}

/**
 * Records what the card taught (`.odg/learn/cards/<card>.json`) and prints how many cards wait for a learn.
 * A failure here never fails the report: learning is a by-product of the delivery.
 *
 * @param {ContextInterface} context Card and folder.
 * @returns {Promise<void>}
 */
async function collectLearning(context: ContextInterface): Promise<void> {
    const root = path.dirname(path.dirname(context.folder.path()));
    const config = new TeamConfig(root);

    try {
        await config.load();

        const skills = await config.odgSkillFolders();

        await new CardLearning(root, context.card).collect(skills.at(0));
        process.stdout.write(`learn: ${await CardLearning.pendingCount(root)} cards wait for /odg-team:learn\n`);
    } catch (error: unknown) {
        process.stdout.write(`learn: not collected (${String(error)})\n`);
    }
}

/**
 * Rewrites report.md without network calls.
 *
 * @param {ContextInterface} context Card, folder and delivery (offline).
 * @returns {Promise<number>} Exit code.
 */
async function report(context: ContextInterface): Promise<number> {
    const problem = configProblem(context);

    if (problem !== undefined) return refuse(problem);

    await refresh(context);
    process.stdout.write(`report: ${context.folder.path("report.md")}\n`);
    await collectLearning(context);

    return 0;
}

/**
 * Reads the command line.
 *
 * @returns {Promise<CommandInterface | number>} The command, or an exit code.
 */
async function parseCommand(): Promise<CommandInterface | number> {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            message: { type: "string" },
            repo: { type: "string" },
            root: { type: "string" },
            title: { type: "string" },
            unchecked: { type: "boolean" },
        },
    });
    const [ name = "", card = "" ] = positionals;
    const folder = new CardFolder(path.resolve(values.root ?? process.cwd()), card);
    const repositories = card === "" ? [] : await folder.repositories();

    if (name === "" || card === "") return refuse(usage);

    if (repositories.length === 0) {
        process.stderr.write(`deliver: no repository found for ${card}: check the Touched areas of .odg/${card}/refinement.md and repos_root\n`);

        return exitMissing;
    }

    return {
        context: {
            card,
            delivery: await folder.loadDelivery(),
            folder,
            isOffline: name === "report",
            repositories,
        },
        name,
        options: {
            isUnchecked: values.unchecked === true,
            message: values.message,
            repo: values.repo,
            title: values.title,
        },
    };
}

/**
 * Runs the command line.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const parsed = await parseCommand();

    if (typeof parsed === "number") return parsed;

    const { context, options } = parsed;

    switch (parsed.name) {
        case "plan": return plan(context);
        case "commit": return commit(context, options);
        case "push": return push(context, options);
        case "mr": return mergeRequest(context, options);
        case "report": return report(context);
        default: return refuse(usage);
    }
}

try {
    process.exitCode = await main();
} catch (error) {
    process.stderr.write(`deliver: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = exitRefused;
}
