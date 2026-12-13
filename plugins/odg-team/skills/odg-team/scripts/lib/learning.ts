/*
 * What one card teaches the team, read from its `.odg/<card>/` artifacts with no model: every review finding with
 * the rule it cites and the developer's answer to it, the later reviews' verdict on each answer, the QA agent's
 * criteria results, the decisions taken alone, the lint rules and type errors the checks failed on, the manual steps
 * and the delivery. The record is the raw material of `/odg-team:learn`, which turns what repeats across cards into
 * changes to the odg skill, the lint configuration or a project's AGENTS.md.
 *
 * Files: `<root>/.odg/learn/cards/<card>.json` (one per card, rewritten on each collect; the skill version and the
 * first collect date stay those of the first collect, the one deliver.ts runs) and
 * `<root>/.odg/learn/consolidated.json` (the cards a learn already went through, with the date and the record's
 * signature then).
 */
import { createHash } from "node:crypto";
import path from "node:path";

import { type CheckHistoryInterface, problemCode } from "./check-record.ts";
import {
    isPresent,
    listFolder,
    readTextIfPresent,
    writeText,
} from "./files.ts";
import { MarkdownDocument } from "./markdown.ts";

type IconType = "⚠️" | "❌" | "💡" | "💬";

type OutcomeType = "answered" | "contested" | "decided" | "fixed" | "unanswered";

type VerdictType = "answered" | "applied" | "not-applied" | "raised-again";

interface FindingInterface {
    repository: string;
    round: number;
    file: string;
    line: number;
    icon: IconType;

    /* The checklist section the finding cites, the first part of `(Section | source:line …)`. */
    section: string;

    /* The skill or project files cited after the section, `card.md` left out; line numbers dropped. */
    sources: string[];

    /* The finding starts with `QA test:`: it is about a test the QA agent wrote. */
    isOnQaTest: boolean;

    /* A strategy change (`Decisão:` / `Decision:` options) rather than a defect. */
    isStrategy: boolean;
    outcome: OutcomeType;

    /* What the next review said of the answer, when one ran. */
    verdict?: VerdictType;

    /* Where that verdict is: `review/<N>/<repo>/output.md:<line>`. */
    verdictAt?: string;

    /* The developer's answer, after the outcome word; cut. */
    answer?: string;

    /* Where the finding is: `review/<N>/<repo>/output.md:<line of the bullet>`. */
    output: string;
    text: string;
}

interface QaInterface {
    repository: string;
    level: string;
    criteria: number;
    passed: number;
    failed: number;
    manual: number;

    /* Criteria whose test fails on the old code: the change is what makes them pass. */
    failingOnBase: number;
}

interface CheckInterface {
    repository: string;
    isPassing: boolean;

    /* The lint rules and type errors of the last check record, counted; `(on base)` left out. */
    problems: Record<string, number>;

    /* How many checks ran: the lines of history.jsonl, or 1 for check.json alone. */
    runs?: number;

    /* Each lint rule or type error, and in how many of those checks it appeared. */
    rounds?: Record<string, number>;
}

interface CardRecordInterface {
    version: 1;
    card: string;
    collectedAt: string;

    /* The first collect's date, kept by later collects. */
    firstCollectedAt?: string;

    /* The odg skill of the first collect, kept by later collects: the version the card worked with. */
    skill?: { folder: string; digest: string };
    qaLevel?: string;
    reviews: number;
    findings: FindingInterface[];
    qa: QaInterface[];
    qaContested: number;
    decisions: number;
    checks: CheckInterface[];
    manual?: { total: number; failed: number };
    hasSummary: boolean;
    isDelivered: boolean;

    /* Lines of answers.md that look like an answer and that the parser did not understand; cut. */
    answersNotUnderstood?: string[];
}

/* A consolidated card: the date, and the record's signature then (a record that changed is pending again). */
interface ConsolidatedEntryInterface {
    date: string;
    signature: string;
}

interface ConsolidatedInterface {

    /* A plain date is the format before the signature: it stays consolidated. */
    cards: Partial<Record<string, ConsolidatedEntryInterface | string>>;
}

/* A developer's answer to a finding. */
interface AnswerInterface {
    outcome: OutcomeType;
    text: string;
}

/* What answers.md holds: the answers by key, whether it names rounds, and the lines not understood. */
interface AnswersInterface {
    map: Map<string, AnswerInterface>;
    hasRounds: boolean;
    notUnderstood: string[];
}

/* The bullet a finding sits under: the cited place, what it cites and where the bullet is. */
interface FindingHeadInterface {
    file: string;
    line: number;
    section: string;
    sources: string[];
    output: string;
}

/* Where an output.md comes from. */
interface FindingOriginInterface {
    repository: string;
    round: number;
}

/* A finding as output.md shows it, before the developer's answer is joined. */
type RawFindingType = Omit<FindingInterface, "outcome">;

/* A delta review's verdict: the `<file:line>` it is about, the verdict and the line of output.md it is on. */
type VerdictEntryType = [ string, VerdictType, number ];

/* One review's output.md, with where it comes from. */
type ReviewOutputType = FindingOriginInterface & { text: string };

const jsonIndent = 2;
const recordVersion = 1;
const excerptLimit = 240;
const notUnderstoodLimit = 10;
const digestLength = 12;
const dateLength = 10;

const findingHead = /^- `(?<file>[^:`]+):(?<line>\d+)` — `\((?<cite>[^)]*)\)`/u;
const findingBody = /^\s+- (?<icon>[❌💡💬]|⚠️) (?<text>.*)$/u;
const verdictLine = /^- `(?<file>[^:`]+):(?<line>\d+)` — (?<verdict>applied|answered|não aplicado|levantado de novo|not applied|raised again)\b/u;
const answerLine = /^- (?<repo>\S+) (?<file>[^\s:]+):(?<line>\d+) (?<icon>❌|⚠️|💬)\s*[-–—]\s*(?<outcome>answered|contested|decided|fixed)\b/u;

/* A note between the icon and the dash, `❌ (review 2) — fixed`; `(review N)` names the round answered. */
const answerNote = /(?<icon>❌|⚠️|💬) ?\((?<note>[^)]*)\)/u;

/* What separates the outcome word from the answer's text. */
const answerTextStart = /^[\s,\-.:;–—]+/u;
const qaAnswerLine = /^- qa \S+ — contested:/u;
const roundHeading = /^#{1,3}\s*(?:Review|Revisão)\s+(?<round>\d+)/iu;
const roundNote = /\b(?:review|revisão)\s+(?<round>\d+)/iu;

/* A line that looks like an answer: a top-level bullet with a finding icon or a `path:line`. */
const answerLike = /^- (?:.*(?:[❌💬]|⚠️)|\S+ \S+:\d+)/u;
const strategyMark = /\b(?:Decisão|Decision):/u;

/* A cited line, `:12`, or a range, `:12-30`, at the end of a source. */
const lineRange = /:\d+-\d+$/u;
const singleLine = /:\d+$/u;

/* A delta review's verdict words; any other one (`levantado de novo`, `raised again`) is raised-again. */
const verdictWords: Partial<Record<string, VerdictType>> = {
    "answered": "answered",
    "applied": "applied",
    "não aplicado": "not-applied",
    "not applied": "not-applied",
};

/**
 * Orders two texts by their UTF-16 code units, as a sort with no compare function does.
 *
 * @param {string} left One text.
 * @param {string} right The other text.
 * @returns {number} Negative, zero or positive.
 */
function compareCodeUnits(left: string, right: string): number {
    return Number(left > right) - Number(left < right);
}

/**
 * Lists the Markdown files under a folder, relative to the skill.
 *
 * @param {string} folder Absolute folder.
 * @param {string} relative Its path relative to the skill.
 * @returns {Promise<string[]>} Relative paths.
 */
async function walk(folder: string, relative: string): Promise<string[]> {
    const names = await listFolder(folder);
    const nested = await Promise.all(names.map(async (name) => {
        if (name.endsWith(".md")) return [ path.join(relative, name) ];
        if (name.includes(".")) return [];

        return walk(path.join(folder, name), path.join(relative, name));
    }));

    return nested.flat();
}

/**
 * Digest of the skill's text files, to tell skill versions apart without Git.
 *
 * @param {string} folder The odg skill folder.
 * @returns {Promise<string>} The first 12 hex characters of a SHA-256 over SKILL.md and references/.
 */
async function skillDigest(folder: string): Promise<string> {
    const hash = createHash("sha256");
    const files = [ "SKILL.md", ...await walk(path.join(folder, "references"), "references") ];

    for (const file of files.toSorted(compareCodeUnits)) {
        hash.update(file);
        hash.update(await readTextIfPresent(path.join(folder, file)) ?? "");
    }

    return hash.digest("hex").slice(0, digestLength);
}

/**
 * Drops the cited line or line range from the end of a source.
 *
 * @param {string} source A cited file, as `a.md:3` or `a.md:3-9`.
 * @returns {string} The file alone.
 */
function withoutLine(source: string): string {
    return source.replace(lineRange.test(source) ? lineRange : singleLine, "");
}

/**
 * Splits `(Section | a.md:3 | card.md:9)` into the section and the cited files.
 *
 * @param {string} cite The text inside the parentheses.
 * @returns {{ section: string; sources: string[] }} Section, and the files other than the card, without lines.
 */
function parseCite(cite: string): { section: string; sources: string[] } {
    const [ section = "", ...rest ] = cite.split("|").map((part) => part.trim());
    const sources = rest
        .map((source) => withoutLine(source))
        .filter((source) => source !== "" && !source.endsWith("card.md") && !source.endsWith("refinement.md"));

    return { section, sources: [ ...new Set(sources) ] };
}

/**
 * The QA level, the first word of the refinement's QA row.
 *
 * @param {string} refinement The text of refinement.md; empty when the card has none.
 * @returns {string | undefined} `none`, `light`, `full` or undefined.
 */
function qaLevel(refinement = ""): string | undefined {
    const match = /^\|\s*QA\s*\|\s*`?(?<level>full|light|none)\b/imu.exec(refinement);

    return match?.groups?.level;
}

/**
 * Counts the manual steps and the failed ones.
 *
 * @param {string} text qa/manual.md.
 * @returns {{ total: number; failed: number }} How many steps there are, and how many a person marked as failed.
 */
function manualCounts(text: string): { total: number; failed: number } {
    const steps = text.split("\n").filter((line) => /^- \[[ x]\]/u.test(line));

    return {
        failed: steps.filter((line) => /\b(?:failed|falhou)\s*$/iu.test(line)).length,
        total: steps.length,
    };
}

/**
 * Reads one line under a located bullet: an icon line becomes a finding; a `Decisão:` line under a finding marks it
 * as a strategy change.
 *
 * @param {RawFindingType[]} found The findings read so far, appended to.
 * @param {string} line One line of output.md.
 * @param {FindingHeadInterface | undefined} head The bullet the line is under, if any.
 * @param {FindingOriginInterface} origin The repository and the review number.
 * @returns {void}
 */
function addFinding(
    found: RawFindingType[],
    line: string,
    head: FindingHeadInterface | undefined,
    origin: FindingOriginInterface,
): void {
    const body = findingBody.exec(line)?.groups;

    if (body === undefined || body.icon === "💡") {
        const last = found.at(-1);

        if (last !== undefined && head !== undefined && strategyMark.test(line)) last.isStrategy = true;

        return;
    }

    if (head === undefined) return;

    found.push({
        ...head,
        icon: body.icon as IconType,
        isOnQaTest: body.text.startsWith("QA test:"),
        isStrategy: strategyMark.test(body.text),
        repository: origin.repository,
        round: origin.round,
        text: body.text.slice(0, excerptLimit),
    });
}

/**
 * The path of a review's output.md, relative to the card's folder.
 *
 * @param {FindingOriginInterface} origin The repository and the review number.
 * @returns {string} `review/<N>/<repo>/output.md`.
 */
function outputPath(origin: FindingOriginInterface): string {
    return `review/${origin.round}/${origin.repository}/output.md`;
}

/**
 * Parses the GitLab Comments of one output.md.
 *
 * @param {string} text output.md.
 * @param {FindingOriginInterface} origin The repository and the review number.
 * @returns {RawFindingType[]} One per icon line under a located bullet.
 */
function parseFindings(text: string, origin: FindingOriginInterface): RawFindingType[] {
    const found: RawFindingType[] = [];
    let head: FindingHeadInterface | undefined;

    for (const [ index, line ] of text.split("\n").entries()) {
        const located = findingHead.exec(line)?.groups;

        if (located !== undefined) {
            head = {
                file: located.file,
                line: Number(located.line),
                output: `${outputPath(origin)}:${index + 1}`,
                ...parseCite(located.cite),
            };

            continue;
        }

        if (line.startsWith("#")) head = undefined;

        addFinding(found, line, head, origin);
    }

    return found;
}

/**
 * Parses a delta review's verdicts on the previous findings.
 *
 * @param {string} text output.md of a later review.
 * @returns {VerdictEntryType[]} `<file:line>` and the verdict.
 */
function parseVerdicts(text: string): VerdictEntryType[] {
    const verdicts: VerdictEntryType[] = [];

    for (const [ index, line ] of text.split("\n").entries()) {
        const match = verdictLine.exec(line)?.groups;

        if (match === undefined) continue;

        verdicts.push([ `${match.file}:${match.line}`, verdictWords[match.verdict] ?? "raised-again", index + 1 ]);
    }

    return verdicts;
}

/**
 * The result column of a QA criteria row, normalized.
 *
 * @param {Record<string, string | undefined>} row One row of the Criteria table.
 * @returns {string} `PASS…`, `FAIL…`, `MANUAL…` or what else the row says, upper-cased.
 */
function criterionResult(row: Record<string, string | undefined>): string {
    return (row.Result ?? "").trim().toUpperCase();
}

/**
 * The QA agent's criteria results of one repository.
 *
 * @param {string} repository Repository name.
 * @param {string} text qa/<repository>/output.md.
 * @returns {QaInterface} Counts per result.
 */
function qaResult(repository: string, text: string): QaInterface {
    const rows = new MarkdownDocument(text).sectionTable(/^## Criteria$/u);

    return {
        criteria: rows.length,
        failed: rows.filter((row) => criterionResult(row).startsWith("FAIL")).length,
        failingOnBase: rows.filter((row) => (row.Base ?? "").trim().toUpperCase().startsWith("FAIL")).length,
        level: /^# QA (?<level>\w+)/u.exec(text)?.groups?.level ?? "",
        manual: rows.filter((row) => criterionResult(row).startsWith("MANUAL")).length,
        passed: rows.filter((row) => criterionResult(row).startsWith("PASS")).length,
        repository,
    };
}

/**
 * Counts codes and rules.
 *
 * @param {string[]} codes Type error codes and lint rules, one per problem.
 * @returns {Record<string, number>} Each one, and how often it appears.
 */
function countCodes(codes: string[]): Record<string, number> {
    const counts: Record<string, number> = {};

    for (const code of codes) counts[code] = (counts[code] ?? 0) + 1;

    return counts;
}

/**
 * The lint rules and type errors of a check.json, counted.
 *
 * @param {string} text repos/<repository>/check.json.
 * @returns {{ isPassing: boolean; problems: Record<string, number> }} Whether it passed, and its problems counted.
 */
function lastCheck(text: string): { isPassing: boolean; problems: Record<string, number> } {
    const parsed = JSON.parse(text) as {
        isPassing?: boolean;
        results?: Array<{ name?: string; problems?: string[] }>;
    };
    const typed = (parsed.results ?? []).filter((result) => result.name === "tsc" || result.name === "lint");
    const lines = typed.flatMap((result) => result.problems ?? []);

    const codes = lines.flatMap((line) => problemCode(line) ?? []);

    return { isPassing: parsed.isPassing === true, problems: countCodes(codes) };
}

/**
 * The lint rules and type errors of one repository's checks: the last record, and every check of history.jsonl.
 *
 * @param {string} repository Repository name.
 * @param {string | undefined} last repos/<repository>/check.json.
 * @param {string} history repos/<repository>/history.jsonl; empty when there is none.
 * @returns {CheckInterface} Whether the last check passed, its problems, and in how many checks each appeared.
 */
function checkResult(repository: string, last: string | undefined, history: string): CheckInterface {
    const entries = history.split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as CheckHistoryInterface);
    const { isPassing, problems } = last === undefined
        ? { isPassing: entries.at(-1)?.isPassing === true, problems: {} }
        : lastCheck(last);
    const hasHistory = entries.length > 0;

    return {
        isPassing,
        problems,
        repository,
        rounds: hasHistory
            ? countCodes(entries.flatMap((entry) => [ ...new Set(entry.problems) ]))
            : Object.fromEntries(Object.keys(problems).map((code) => [ code, 1 ])),
        runs: hasHistory ? entries.length : 1,
    };
}

/**
 * What a learn saw of a card: a record that changes after it was consolidated is pending again.
 *
 * @param {CardRecordInterface} record One card's record.
 * @returns {string} `<findings>/<reviews>/<delivered>`.
 */
function signature(record: CardRecordInterface): string {
    return `${record.findings.length}/${record.reviews}/${String(record.isDelivered)}`;
}

/**
 * Adds one line of answers.md to the answers read so far: an answer, or a line not understood.
 *
 * @param {AnswersInterface} state The answers so far.
 * @param {string} line One line.
 * @param {number} round The round of the last `Review N` heading, 1 before any.
 * @returns {void}
 */
function addAnswer(state: AnswersInterface, line: string, round: number): void {
    const note = answerNote.exec(line)?.groups?.note ?? "";
    const plain = line.replace(answerNote, "$<icon>");
    const found = answerLine.exec(plain);

    if (found?.groups === undefined) {
        if (answerLike.test(line) && !qaAnswerLine.test(line)) state.notUnderstood.push(line.slice(0, excerptLimit));

        return;
    }

    const {
        file,
        line: cited,
        outcome,
        repo,
    } = found.groups;
    const noted = roundNote.exec(note)?.groups;
    const answer = {
        outcome: outcome as OutcomeType,
        text: plain.slice(found.index + found[0].length).replace(answerTextStart, "").slice(0, excerptLimit),
    };

    if (noted !== undefined) state.hasRounds = true;

    state.map.set(`${noted?.round ?? round}|${repo}|${file}:${cited}`, answer);
    state.map.set(`${repo}|${file}:${cited}`, answer);
}

/**
 * Reads answers.md: each answer by its finding's place, with the round it answers when answers.md names rounds.
 *
 * @param {string} text answers.md.
 * @returns {AnswersInterface} Keys `<round>|<repo>|<file:line>` (rounds named) or `<repo>|<file:line>` (none).
 */
function parseAnswers(text: string): AnswersInterface {
    const state: AnswersInterface = { hasRounds: false, map: new Map(), notUnderstood: [] };
    let round = 1;

    for (const line of text.split("\n")) {
        const heading = roundHeading.exec(line)?.groups;

        if (heading !== undefined) {
            round = Number(heading.round);
            state.hasRounds = true;
        }

        addAnswer(state, line, round);
    }

    return state;
}

/**
 * Reads one card's artifacts into a learning record.
 */
class CardLearning {

    readonly #root: string;

    readonly #card: string;

    /**
     * Names the card; nothing is read yet.
     *
     * @param {string} root Session root.
     * @param {string} card Task id.
     */
    public constructor(root: string, card: string) {
        this.#root = root;
        this.#card = card;
    }

    /**
     * The folder every learning file lives in.
     *
     * @param {string} root Session root.
     * @returns {string} `<root>/.odg/learn`.
     */
    public static folder(root: string): string {
        return path.join(root, ".odg", "learn");
    }

    /**
     * The cards a learn already consolidated.
     *
     * @param {string} root Session root.
     * @returns {Promise<ConsolidatedInterface>} Card id to the date it was consolidated.
     */
    public static async consolidated(root: string): Promise<ConsolidatedInterface> {
        const text = await readTextIfPresent(path.join(this.folder(root), "consolidated.json"));

        return text === undefined ? { cards: {} } : JSON.parse(text) as ConsolidatedInterface;
    }

    /**
     * Marks cards as consolidated today.
     *
     * @param {string} root Session root.
     * @param {string[]} cards Task ids.
     * @returns {Promise<void>}
     */
    public static async markConsolidated(root: string, cards: string[]): Promise<void> {
        const [ state, records ] = await Promise.all([ this.consolidated(root), this.records(root) ]);
        const today = new Date().toISOString().slice(0, dateLength);

        for (const card of cards) {
            const record = records.find((candidate) => candidate.card === card);

            state.cards[card] = { date: today, signature: record === undefined ? "" : signature(record) };
        }

        await writeText(
            path.join(this.folder(root), "consolidated.json"),
            `${JSON.stringify(state, undefined, jsonIndent)}\n`,
        );
    }

    /**
     * Every collected record.
     *
     * @param {string} root Session root.
     * @returns {Promise<CardRecordInterface[]>} One per card, by card id.
     */
    public static async records(root: string): Promise<CardRecordInterface[]> {
        const folder = path.join(this.folder(root), "cards");
        const listed = await listFolder(folder);
        const names = listed.filter((name) => name.endsWith(".json")).toSorted(compareCodeUnits);
        const texts = await Promise.all(names.map(async (name) => readTextIfPresent(path.join(folder, name))));

        return texts.filter((text) => text !== undefined).map((text) => JSON.parse(text) as CardRecordInterface);
    }

    /**
     * The records still to consolidate.
     *
     * @param {string} root Session root.
     * @returns {Promise<CardRecordInterface[]>} Cards with a summary or delivered, not consolidated or changed since.
     */
    public static async pending(root: string): Promise<CardRecordInterface[]> {
        const [ records, consolidated ] = await Promise.all([
            this.records(root),
            this.consolidated(root),
        ]);

        return records.filter((record) => {
            const entry = consolidated.cards[record.card];
            const isConsolidated = typeof entry === "string" || entry?.signature === signature(record);

            return !isConsolidated && (record.hasSummary || record.isDelivered);
        });
    }

    /**
     * How many records wait for a learn.
     *
     * @param {string} root Session root.
     * @returns {Promise<number>} Records of cards with a summary or delivered, not consolidated yet or changed since.
     */
    public static async pendingCount(root: string): Promise<number> {
        const records = await this.pending(root);

        return records.length;
    }

    /**
     * Reads the card's artifacts and writes its record.
     *
     * @param {string | undefined} skillFolder The odg skill in use, to stamp its version.
     * @returns {Promise<CardRecordInterface | undefined>} The record; undefined when the card has no folder.
     */
    public async collect(skillFolder: string | undefined): Promise<CardRecordInterface | undefined> {
        if (!await isPresent(this.path())) return undefined;

        const file = path.join(CardLearning.folder(this.#root), "cards", `${this.#card}.json`);
        const previousText = await readTextIfPresent(file);
        const previous = previousText === undefined ? undefined : JSON.parse(previousText) as CardRecordInterface;
        const now = new Date().toISOString();
        const [
            { findings, notUnderstood },
            qaResults,
            checks,
            decisions = "",
            refinement,
            manual,
            summary,
            delivery,
        ] = await Promise.all([
            this.findings(),
            this.qaResults(),
            this.checks(),
            this.read("decisions.md"),
            this.read("refinement.md"),
            this.read(path.join("qa", "manual.md")),
            this.read("summary.md"),
            this.read("delivery.json"),
        ]);
        const answers = await this.read("answers.md") ?? "";
        const reviewFolders = await listFolder(this.path("review"));
        const record: CardRecordInterface = {
            answersNotUnderstood: notUnderstood,
            card: this.#card,
            checks,
            collectedAt: now,
            decisions: decisions.split("\n").filter((line) => line.startsWith("- ")).length,
            findings,
            firstCollectedAt: previous?.firstCollectedAt ?? previous?.collectedAt ?? now,
            hasSummary: summary !== undefined,
            isDelivered: delivery?.includes("\"mergeRequest\"") === true,
            manual: manual === undefined ? undefined : manualCounts(manual),
            // eslint-disable-next-line id-length -- `qa` is a field of the saved records; a rename changes the format
            qa: qaResults,
            qaContested: answers.split("\n").filter((line) => qaAnswerLine.test(line)).length,
            qaLevel: qaLevel(refinement),
            reviews: reviewFolders.filter((name) => /^\d+$/u.test(name)).length,
            version: recordVersion,
            skill: previous?.skill ?? (skillFolder === undefined
                ? undefined
                : { digest: await skillDigest(skillFolder), folder: skillFolder }),
        };

        await writeText(file, `${JSON.stringify(record, undefined, jsonIndent)}\n`);

        return record;
    }

    /**
     * A path inside the card's folder.
     *
     * @param {string} file Relative path.
     * @returns {string} Absolute path.
     */
    private path(file = ""): string {
        return path.join(this.#root, ".odg", this.#card, file);
    }

    /**
     * Reads a file of the card's folder.
     *
     * @param {string} file Relative path.
     * @returns {Promise<string | undefined>} Its text, or undefined.
     */
    private async read(file: string): Promise<string | undefined> {
        return readTextIfPresent(this.path(file));
    }

    /**
     * The text of each review's output.md, per round and repository.
     *
     * @returns {Promise<ReviewOutputType[]>} In round order.
     */
    private async reviewOutputs(): Promise<ReviewOutputType[]> {
        const folders = await listFolder(this.path("review"));
        const rounds = folders
            .map(Number)
            .filter((round) => Number.isSafeInteger(round) && round > 0)
            .toSorted((left, right) => left - right);
        const perRound = await Promise.all(rounds.map(async (round) => {
            const repositories = await listFolder(this.path(path.join("review", String(round))));

            return Promise.all(repositories.map(async (repository) => ({
                repository,
                round,
                text: await this.read(path.join("review", String(round), repository, "output.md")) ?? "",
            })));
        }));

        return perRound.flat();
    }

    /**
     * Every finding of every review, with the developer's answer and the next review's verdict. When answers.md names
     * rounds (a `Review N` heading or a `(review N)` note), an answer only joins the finding of its round, so a finding
     * raised again does not inherit the answer to the first one.
     *
     * @returns {Promise<{ findings: FindingInterface[]; notUnderstood: string[] }>} Findings, and lines not understood.
     */
    private async findings(): Promise<{ findings: FindingInterface[]; notUnderstood: string[] }> {
        const outputs = await this.reviewOutputs();
        const answers = parseAnswers(await this.read("answers.md") ?? "");
        const findings: FindingInterface[] = outputs.flatMap((output) => parseFindings(output.text, output)
            .map((finding) => {
                const place = `${finding.repository}|${finding.file}:${finding.line}`;
                const answer = answers.map.get(answers.hasRounds ? `${finding.round}|${place}` : place);

                return { ...finding, answer: answer?.text, outcome: answer?.outcome ?? "unanswered" };
            }));

        for (const output of outputs) {
            for (const [ key, verdict, line ] of parseVerdicts(output.text)) {
                const previous = findings.findLast((finding) => finding.round < output.round
                    && finding.repository === output.repository
                    && `${finding.file}:${finding.line}` === key);

                if (previous === undefined) continue;

                previous.verdict = verdict;
                previous.verdictAt = `${outputPath(output)}:${line}`;
            }
        }

        return { findings, notUnderstood: answers.notUnderstood.slice(0, notUnderstoodLimit) };
    }

    /**
     * The QA agent's criteria results per repository.
     *
     * @returns {Promise<QaInterface[]>} One per repository with an output.md.
     */
    private async qaResults(): Promise<QaInterface[]> {
        const names = await listFolder(this.path("qa"));
        const repositories = names.filter((name) => !name.includes("."));
        const outputs = await Promise.all(repositories.map(async (repository) => ({
            repository,
            text: await this.read(path.join("qa", repository, "output.md")),
        })));

        return outputs.flatMap((output) => output.text === undefined
            ? []
            : [ qaResult(output.repository, output.text) ]);
    }

    /**
     * The lint rules and type errors of each repository's checks: history.jsonl when there is one, check.json else.
     *
     * @returns {Promise<CheckInterface[]>} One per repository with a check.json or a history.jsonl.
     */
    private async checks(): Promise<CheckInterface[]> {
        const repositories = await listFolder(this.path("repos"));
        const records = await Promise.all(repositories.map(async (repository) => ({
            history: await this.read(path.join("repos", repository, "history.jsonl")) ?? "",
            last: await this.read(path.join("repos", repository, "check.json")),
            repository,
        })));

        return records.flatMap((record) => record.last === undefined && record.history === ""
            ? []
            : [ checkResult(record.repository, record.last, record.history) ]);
    }

}

export type { CardRecordInterface, CheckInterface, FindingInterface };

export { CardLearning };
