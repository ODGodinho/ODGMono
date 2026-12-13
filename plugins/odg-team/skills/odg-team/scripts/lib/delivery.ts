/*
 * The delivery's outputs under `.odg/<card>/`: `report.md` (the developer's summary plus the delivery table) and
 * `mr.md` (the merge request body draft, which the person may edit before confirming), both built from the card's
 * folder (lib/card.ts), plus the per-repository record of `delivery.json`.
 */
import { createHash } from "node:crypto";

import {
    type CardFolder,
    type DeliveryInterface,
    missingSummary,
    type RepositoryDeliveryInterface,
    summaryFile,
} from "./card.ts";
import { readTextIfPresent, writeText } from "./files.ts";
import { MarkdownDocument } from "./markdown.ts";

type StepType = "blocked" | "commit" | "done" | "mr" | "push";

interface RepositorySnapshotInterface {
    name: string;
    path: string;
    branch: string;
    expectedBranch: string;
    target: string | undefined;
    remote: string;
    head: string;
    tree: string;
    staged: string[];
    unstaged: string[];
    ahead: number | undefined;
    remoteHead: string | undefined;
    mergeRequest: string | undefined;
    mergeRequestProblem: string | undefined;
    checkProblems: string[];
    recentSubjects: string[];
    problems: string[];
    next: StepType;
}

interface WrittenReportInterface {
    isBodyEdited: boolean;
}

interface ReportInputInterface {
    card: string;
    source?: string;
    title: string;
    snapshots: RepositorySnapshotInterface[];
    delivery: DeliveryInterface;
}

const shortHead = 8;

/**
 * The delivery record of one repository, created when missing.
 *
 * @param {DeliveryInterface} delivery Planned facts and the steps done, per repository.
 * @param {string} name Repository folder name.
 * @returns {RepositoryDeliveryInterface} Its record: planned tree and HEAD, commits, push, merge request.
 */
function repositoryDelivery(delivery: DeliveryInterface, name: string): RepositoryDeliveryInterface {
    delivery.repositories[name] ??= { commits: [] };

    return delivery.repositories[name];
}

/* A tracker key such as `ABC-123`; a task id slugged from a file or a text never has this shape. */
const trackerKeyPattern = /^[A-Z][0-9A-Z]*-\d+$/u;

/**
 * Builds the merge request title: the tracker key leads it only when the task id is one.
 *
 * @param {string} card Task id.
 * @param {string} title Task title from card.md.
 * @returns {string} The suggested title.
 */
function mergeRequestTitle(card: string, title: string): string {
    return title !== card && trackerKeyPattern.test(card) ? `${card} — ${title}` : title;
}

/**
 * Renders one repository's delivery state.
 *
 * @param {RepositorySnapshotInterface} snapshot What the repository looks like now.
 * @param {RepositoryDeliveryInterface | undefined} record What the delivery did there.
 * @returns {string} Table row.
 */
function deliveryRow(snapshot: RepositorySnapshotInterface, record: RepositoryDeliveryInterface | undefined): string {
    const shas = record?.commits.map((commit) => commit.sha.slice(0, shortHead)) ?? [];
    const commits = shas.length === 0 ? "—" : shas.join(", ");
    const pushed = record?.pushed === undefined ? "—" : `${record.pushed.branch}@${record.pushed.sha.slice(0, shortHead)}`;
    const { checkProblems } = snapshot;
    const check = checkProblems.length === 0
        ? "passed on the current tree"
        : MarkdownDocument.cell(checkProblems.join("; "));
    const mergeRequest = snapshot.mergeRequest ?? "—";

    const branch = `${snapshot.branch === "" ? "detached" : snapshot.branch} → ${snapshot.target ?? "?"}`;

    return `| ${[ snapshot.name, branch, check, commits, pushed, mergeRequest, snapshot.next ].join(" | ")} |`;
}

/**
 * Renders report.md.
 *
 * @param {ReportInputInterface} input Card, repositories and delivery.
 * @param {CardFolder} folder The card's folder.
 * @returns {Promise<string>} Markdown: facts, the developer's summary and the delivery table.
 */
async function renderReport(input: ReportInputInterface, folder: CardFolder): Promise<string> {
    const summary = await folder.summary();
    const reviews = await folder.reviewLines();

    return `${[
        `# Delivery report — ${input.card}: ${input.title}`,
        "",
        "Written by `deliver.ts` from `summary.md`, `review/` and `delivery.json`; rewritten on every run.",
        "",
        "| Field | Value |",
        "| --- | --- |",
        `| Summary | ${summary === undefined ? missingSummary : summaryFile} |`,
        `| Reviews | ${MarkdownDocument.cell(reviews.join("; "), Infinity)} |`,
        `| Written | ${new Date().toISOString()} |`,
        "",
        "## Development summary",
        "",
        summary === undefined ? "None." : summary.replaceAll(/^(?<level>#+) /gmu, "#$<level> "),
        "",
        "## Delivery",
        "",
        "| Repository | Branch → target | Check | Commits by deliver | Pushed | Merge request | Next |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        ...input.snapshots.map((snapshot) => deliveryRow(snapshot, input.delivery.repositories[snapshot.name])),
    ].join("\n")}\n`;
}

/**
 * Renders the merge request body draft.
 *
 * @param {ReportInputInterface} input Card, repositories and delivery.
 * @param {CardFolder} folder The card's folder.
 * @returns {Promise<string>} Markdown body: the developer's summary and the reviews.
 */
async function renderMergeRequestBody(input: ReportInputInterface, folder: CardFolder): Promise<string> {
    const reviews = await folder.reviews();
    const reviewCount = String(reviews.length);
    const lines = await folder.reviewLines();
    const reviewText = lines.join("; ");
    const summary = await folder.summary();

    const source = input.source === undefined || input.source === "text" ? [] : [ `Source: ${input.source}`, "" ];

    return `${[
        mergeRequestTitle(input.card, input.title),
        "",
        ...source,
        summary ?? "No development summary.",
        "",
        "## Review",
        "",
        reviews.length === 0 ? "No odg-team review." : `${reviewCount} odg-team review(s) with the \`odg\` skill: ${reviewText}.`,
    ].join("\n")}\n`;
}

/**
 * Hashes a text.
 *
 * @param {string} text Content.
 * @returns {string} SHA-256 in hex.
 */
function digestOf(text: string): string {
    return createHash("sha256").update(text).digest("hex");
}

/**
 * Writes report.md, and rewrites mr.md from the summary and the reviews unless the person edited it since it was last
 * generated (its digest is in delivery.json); the caller saves delivery.json.
 *
 * @param {CardFolder} folder The card's folder.
 * @param {ReportInputInterface} input Card, repositories and delivery.
 * @returns {Promise<WrittenReportInterface>} Whether mr.md was kept because the person edited it.
 */
async function writeReport(folder: CardFolder, input: ReportInputInterface): Promise<WrittenReportInterface> {
    const body = folder.path("mr.md");
    const current = await readTextIfPresent(body);
    const isEdited = current !== undefined && digestOf(current) !== input.delivery.bodyDigest;

    await writeText(folder.path("report.md"), await renderReport(input, folder));

    if (isEdited) return { isBodyEdited: true };

    const generated = await renderMergeRequestBody(input, folder);

    await writeText(body, generated);
    input.delivery.bodyDigest = digestOf(generated);

    return { isBodyEdited: false };
}

export type { RepositorySnapshotInterface, StepType };

export { mergeRequestTitle, repositoryDelivery, writeReport };
