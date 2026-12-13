/*
 * The card's folder under the session root, `.odg/<card>/`: the refinement (its source and the Touched areas that
 * name the repositories), card.md (the title), the developer's `summary.md`, the reviewer's
 * `review/<N>/<repo>/output.md`, the QA agent's `qa/manual.md` (the steps only a person can verify, each one marked
 * `passou` or `falhou` by that person) and `delivery.json` (what the person saw at plan time and what each confirmed
 * step did). Each Markdown file is read once per instance.
 */
import path from "node:path";

import { TeamConfig } from "./config.ts";
import {
    isPresent,
    listFolder,
    readTextIfPresent,
    writeText,
} from "./files.ts";
import { MarkdownDocument } from "./markdown.ts";
import { Repository } from "./repository.ts";

interface DeliveredCommitInterface {
    sha: string;
    message: string;
    date: string;
}

interface RepositoryDeliveryInterface {
    plannedTree?: string;
    plannedHead?: string;
    plannedAt?: string;
    commits: DeliveredCommitInterface[];
    pushed?: { sha: string; branch: string; date: string };
    mergeRequest?: {
        url: string;
        title: string;
        branch: string;
        date: string;
    };
}

interface DeliveryInterface {
    card: string;
    bodyDigest?: string;
    repositories: Record<string, RepositoryDeliveryInterface>;
}

interface ReviewInterface {
    round: number;
    repositories: Array<{ name: string; counts: number[] }>;
}

interface ManualStateInterface {
    total: number;
    pending: number;
    failed: number;
}

const jsonIndent = 2;
const icons = [ "❌", "⚠️", "💬" ];
const outputFile = "output.md";

const summaryFile = "summary.md";
const refinementFile = "refinement.md";
const missingSummary = "missing: the development did not reach its report";

/* A manual step is a checklist line; the person marks it by writing its result after `resultado:` (or `result:`). */
const manualFile = path.join("qa", "manual.md");
const manualResult = /\b(?:result|resultado):\s*(?<result>failed|falhou|passed|passou)\b/iu;
const failedResults = new Set([ "falhou", "failed" ]);

/**
 * One card's folder, and the questions its files answer.
 */
class CardFolder {

    readonly #card: string;

    readonly #root: string;

    private readonly texts = new Map<string, Promise<string | undefined>>();

    private reviewsRead: Promise<ReviewInterface[]> | undefined;

    /**
     * Names the folder; nothing is read yet.
     *
     * @param {string} root Session root.
     * @param {string} card Task id.
     */
    public constructor(root: string, card: string) {
        this.#root = root;
        this.#card = card;
    }

    /**
     * The task id this folder belongs to.
     *
     * @returns {string} Task id.
     */
    public get card(): string {
        return this.#card;
    }

    /**
     * A path inside the card's folder.
     *
     * @param {string} file Path relative to the folder; empty for the folder itself.
     * @returns {string} `<root>/.odg/<card>/<file>`.
     */
    public path(file = ""): string {
        return path.join(this.#root, ".odg", this.#card, file);
    }

    /**
     * Lists the card's repositories: the Repository column of the refinement's Touched areas, found under the
     * configured `repos_root` (else the session root), in the order they first appear.
     *
     * @returns {Promise<Repository[]>} Each with its artifacts folder and configuration (repository over root); a
     * name with no checkout is left out.
     */
    public async repositories(): Promise<Repository[]> {
        const text = await this.read(refinementFile);

        if (text === undefined) return [];

        const rows = new MarkdownDocument(text).sectionTable(/^## Touched areas$/u);
        const names = [ ...new Set(rows.map((row) => (row.Repository ?? "").trim()).filter((name) => name !== "")) ];
        const config = new TeamConfig(this.#root);

        await config.load();

        const found = await Promise.all(names.map(async (name) => this.repositoryFolder(name, config.reposRoot)));
        const folders = found.filter((folder) => folder !== undefined);

        return Promise.all(folders.map(async (folder) => new Repository({
            artifacts: this.path(path.join("repos", path.basename(folder))),
            config: await config.forRepository(folder),
            name: path.basename(folder),
            path: folder,
        })));
    }

    /**
     * Reads the task's source from the `| Source |` row of refinement.md (`| Card |` in an older file).
     *
     * @returns {Promise<string | undefined>} The source as written (`tracker …`, `file …`, `text`), or nothing when
     * absent.
     */
    public async source(): Promise<string | undefined> {
        const text = await this.read(refinementFile);

        if (text === undefined) return undefined;

        const rows = new MarkdownDocument(text).sectionTable(/^# /u);
        const value = rows.find((row) => row.Field === "Source" || row.Field === "Card")?.Value;

        return value === undefined || value === "" ? undefined : value;
    }

    /**
     * Reads the QA level from the `| QA |` row of refinement.md (`<level> · <model> · <reason>`).
     *
     * @returns {Promise<string | undefined>} `none`, `light` or `full` as written; nothing when the row is absent.
     */
    public async qaLevel(): Promise<string | undefined> {
        const text = await this.read(refinementFile);
        const rows = text === undefined ? [] : new MarkdownDocument(text).sectionTable(/^# /u);
        const level = rows.find((row) => row.Field === "QA")?.Value?.trim().split(/[\s·]/u, 1).at(0);

        return level === undefined || level === "" ? undefined : level.toLowerCase();
    }

    /**
     * Counts the steps of qa/manual.md and the results the person marked.
     *
     * @returns {Promise<ManualStateInterface | undefined>} The counts; nothing when the QA agent wrote no manual steps.
     */
    public async manualState(): Promise<ManualStateInterface | undefined> {
        const text = await this.read(manualFile);
        const steps = text?.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("- [")) ?? [];
        const results = steps.map((step) => manualResult.exec(step)?.groups?.result.toLowerCase());

        return text === undefined
            ? undefined
            : {
                failed: results.filter((result) => result !== undefined && failedResults.has(result)).length,
                pending: results.filter((result) => result === undefined).length,
                total: steps.length,
            };
    }

    /**
     * Tells why the delivery must wait for the person: a manual step with no result marked.
     *
     * @returns {Promise<string[]>} The problem, or none.
     */
    public async manualProblems(): Promise<string[]> {
        const state = await this.manualState();
        const pending = state?.pending ?? 0;

        return pending === 0 ? [] : [ `${this.path(manualFile)}: ${pending} manual step(s) with no result; the person marks each one passou or falhou` ];
    }

    /**
     * Reads the card title from the first heading of card.md (`# <key> — <title>`).
     *
     * @returns {Promise<string>} The title, or the task id when card.md has none.
     */
    public async title(): Promise<string> {
        const text = await this.read("card.md");
        const heading = text?.split("\n").find((line) => line.startsWith("# "));
        const title = heading?.slice("# ".length).replace(this.#card, "").replace(/^\s*[-:—]\s*/u, "").trim();

        return title === undefined || title === "" ? this.#card : title;
    }

    /**
     * Reads the developer's summary without its first heading.
     *
     * @returns {Promise<string | undefined>} The summary body; nothing when the development did not reach its report.
     */
    public async summary(): Promise<string | undefined> {
        const text = await this.read(summaryFile);

        return text?.replace(/^# .*\n+/u, "").trim();
    }

    /**
     * Reads every review the developer ran: `review/<N>/<repo>/output.md`.
     *
     * @returns {Promise<ReviewInterface[]>} Reviews in order, each with its count per repository.
     */
    public async reviews(): Promise<ReviewInterface[]> {
        this.reviewsRead ??= this.readReviews();

        return this.reviewsRead;
    }

    /**
     * Describes the reviews in one line each.
     *
     * @returns {Promise<string[]>} `review <N>: <repo> ❌ n ⚠️ n 💬 n · …`, or `none`.
     */
    public async reviewLines(): Promise<string[]> {
        const found = await this.reviews();
        const reviews = found.map((review) => {
            const repositories = review.repositories.map((entry) => `${entry.name} ${this.countText(entry.counts)}`);

            return `review ${review.round}: ${repositories.join(" · ")}`;
        });

        return reviews.length === 0 ? [ "none" ] : reviews;
    }

    /**
     * Describes the development the person decides on before anything is delivered.
     *
     * @returns {Promise<string>} The summary's path or `missing`, one line per review, the QA level and the manual
     * steps.
     */
    public async workLines(): Promise<string> {
        const file = this.path(summaryFile);
        const summary = await isPresent(file) ? file : missingSummary;
        const lines = await this.reviewLines();
        const reviews = lines.map((line) => "reviews: ".concat(line));
        const level = await this.qaLevel();
        const manual = await this.manualState();
        const steps = manual === undefined
            ? "none"
            : `${manual.total} step(s): ${manual.failed} falhou, ${manual.pending} with no result — ${this.path(manualFile)}`;

        return `summary: ${summary}\n${reviews.join("\n")}\nqa: ${level ?? "not set"}\nmanual: ${steps}\n`;
    }

    /**
     * Reads delivery.json, or starts it.
     *
     * @returns {Promise<DeliveryInterface>} The recorded delivery.
     */
    public async loadDelivery(): Promise<DeliveryInterface> {
        const text = await readTextIfPresent(this.path("delivery.json"));

        return text === undefined ? { card: this.#card, repositories: {} } : JSON.parse(text) as DeliveryInterface;
    }

    /**
     * Writes delivery.json.
     *
     * @param {DeliveryInterface} delivery Planned facts and the steps done, per repository.
     */
    public async saveDelivery(delivery: DeliveryInterface): Promise<void> {
        await writeText(this.path("delivery.json"), `${JSON.stringify(delivery, null, jsonIndent)}\n`);
    }

    /**
     * Reads a file of the folder once.
     *
     * @param {string} file Path relative to the folder.
     * @returns {Promise<string | undefined>} Its content, or nothing when it does not exist.
     */
    private async read(file: string): Promise<string | undefined> {
        const known = this.texts.get(file) ?? readTextIfPresent(this.path(file));

        this.texts.set(file, known);

        return known;
    }

    /**
     * Tells whether a folder is the top level of a Git repository.
     *
     * @param {string} directory Folder that may hold a `.git` entry.
     * @returns {Promise<boolean>} True for a repository top level.
     */
    private async isRepositoryRoot(directory: string): Promise<boolean> {
        return isPresent(path.join(directory, ".git"));
    }

    /**
     * Finds a repository's top level from its Touched areas cell: the session root itself, a folder under the
     * repositories root, or the same name in another case.
     *
     * @param {string} name Repository cell.
     * @param {string} repositoriesRoot Folder holding the checkouts.
     * @returns {Promise<string | undefined>} Repository top level.
     */
    private async repositoryFolder(name: string, repositoriesRoot: string): Promise<string | undefined> {
        const isRootName = [ "", ".", path.basename(this.#root) ].includes(name);
        const isRootItself = isRootName && await this.isRepositoryRoot(this.#root);

        if (isRootItself) return this.#root;
        if (await this.isRepositoryRoot(path.join(repositoriesRoot, name))) return path.join(repositoriesRoot, name);

        const entries = await listFolder(repositoriesRoot);
        const match = entries.find((entry) => entry.toLowerCase() === name.toLowerCase());

        if (match === undefined) return;

        const folder = path.join(repositoriesRoot, match);

        return await this.isRepositoryRoot(folder) ? folder : undefined;
    }

    /**
     * Reads the review rounds from disk.
     *
     * @returns {Promise<ReviewInterface[]>} Reviews in order, each with its count per repository.
     */
    private async readReviews(): Promise<ReviewInterface[]> {
        const base = this.path("review");
        const entries = await listFolder(base);
        const rounds = entries
            .filter((name) => /^\d+$/u.test(name))
            .map(Number)
            .toSorted((left, right) => left - right);

        return Promise.all(rounds.map(async (round) => {
            const roundFolder = path.join(base, String(round));
            const names = await listFolder(roundFolder);
            const texts = await Promise.all(names.map(async (name) => readTextIfPresent(
                path.join(roundFolder, name, outputFile),
            )));
            const repositories = names.flatMap((name, index) => {
                const text = texts[index];

                return text === undefined ? [] : { counts: this.iconCounts(text), name };
            });

            return { repositories, round };
        }));
    }

    /**
     * Counts the findings of one review output by icon.
     *
     * @param {string} text An `output.md`.
     * @returns {number[]} Count of ❌, ⚠️ and 💬, in that order.
     */
    private iconCounts(text: string): number[] {
        const lines = text.split("\n").map((line) => line.trimStart());

        return icons.map((icon) => lines.filter((line) => line.startsWith(`- ${icon}`)).length);
    }

    /**
     * Writes one repository's counts.
     *
     * @param {number[]} counts Count of ❌, ⚠️ and 💬.
     * @returns {string} `❌ n ⚠️ n 💬 n`.
     */
    private countText(counts: number[]): string {
        return icons.map((icon, index) => `${icon} ${counts[index] ?? 0}`).join(" ");
    }

}

export type { DeliveryInterface, RepositoryDeliveryInterface };

export { CardFolder, missingSummary, summaryFile };
