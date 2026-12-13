/*
 * Learn: the data side of `/odg-team:learn`. It reads what each card's artifacts recorded (lib/learning.ts) and
 * prints what repeats, so the model only judges what a number cannot: whether a pattern is generic, which rule of the
 * odg skill it touches, and what to change.
 *
 * Usage (from the session root):
 *   bun learn.ts collect <card>... [--root <root>]   writes .odg/learn/cards/<card>.json for each card
 *   bun learn.ts collect --all [--root <root>]       the same for every card folder under .odg/
 *   bun learn.ts pending [--root <root>]             cards with a summary or delivered, not consolidated yet (or
 *                                                    changed since); exit 0 always
 *   bun learn.ts digest [--root <root>] [--all]      Markdown digest of the pending cards (all cards with --all)
 *   bun learn.ts done <card>... [--root <root>]      marks the cards as consolidated today
 * Exit: 0 done · 1 usage.
 */
import path from "node:path";

import { TeamConfig } from "./lib/config.ts";
import { listFolder } from "./lib/files.ts";
import {
    CardLearning,
    type CardRecordInterface,
    type FindingInterface,
} from "./lib/learning.ts";

interface OptionsInterface {
    command: string;
    cards: string[];
    root: string;
    isAll: boolean;
}

/* A finding with the card it was raised on. */
type CardFindingType = FindingInterface & { card: string };

const exitUsage = 1;
const firstArgument = 2;
const topLimit = 15;
const percent = 100;
const dateLength = 10;
const reserved = new Set([ "learn" ]);
const usage = "usage: bun learn.ts collect <card>...|--all | pending | digest [--all] | done <card>... [--root <root>]";
const groupHeader = [
    "| Key | Cards | Findings | ❌/⚠️ | Fixed | Contested | Decided | Raised again | Card ids |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
const cardHeader = [
    "| Card | Skill | First collected | QA level | Reviews | ❌ | ⚠️ | 💬 | Contested | Raised again | QA fails"
    + " | QA contested | Decisions | Manual failed | Delivered |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
const sectionNote = "Contested = possible false positive or a rule too strong. Raised again / not applied = the"
    + " developer's answer did not hold: the developer side of the skill missed it.";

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
 * Reads the command line.
 *
 * @returns {OptionsInterface | undefined} Options, or undefined on a usage error.
 */
function parse(): OptionsInterface | undefined {
    const values = process.argv.slice(firstArgument);
    const [ command = "" ] = values;
    const cards: string[] = [];
    let root = process.cwd();
    let isAll = false;

    for (let index = 1; index < values.length; index++) {
        const value = values[index] ?? "";

        if (value === "--root") root = path.resolve(values[++index] ?? root);
        else if (value === "--all") isAll = true;
        else if (value.startsWith("--")) return undefined;
        else cards.push(value);
    }

    if (![ "collect", "pending", "digest", "done" ].includes(command)) return undefined;

    return {
        cards,
        command,
        isAll,
        root,
    };
}

/**
 * The card folders under `.odg/`.
 *
 * @param {string} root Session root.
 * @returns {Promise<string[]>} Task ids.
 */
async function cardFolders(root: string): Promise<string[]> {
    const names = await listFolder(path.join(root, ".odg"));

    return names
        .filter((name) => !name.startsWith(".") && !name.includes(".") && !reserved.has(name))
        .toSorted(compareCodeUnits);
}

/**
 * Counts findings per icon.
 *
 * @param {FindingInterface[]} findings The findings of one card or more.
 * @returns {Record<string, number>} Count per icon.
 */
function countIcons(findings: FindingInterface[]): Record<string, number> {
    const counts: Record<string, number> = { "⚠️": 0, "❌": 0, "💬": 0 };

    for (const finding of findings) counts[finding.icon] = (counts[finding.icon] ?? 0) + 1;

    return counts;
}

/**
 * Tells whether the developer's answer to a finding did not hold in the next review.
 *
 * @param {FindingInterface} finding One finding.
 * @returns {boolean} True when it was raised again or not applied.
 */
function isRaisedAgain(finding: FindingInterface): boolean {
    return finding.verdict === "raised-again" || finding.verdict === "not-applied";
}

/**
 * The collect line of one card.
 *
 * @param {string} card Task id.
 * @param {CardRecordInterface | undefined} record Its record; undefined when the card has no folder.
 * @returns {string} The line, with its line break.
 */
function collectLine(card: string, record: CardRecordInterface | undefined): string {
    if (record === undefined) return `${card}: no folder\n`;

    const counts = countIcons(record.findings);

    return `${card}: reviews ${record.reviews} · ❌ ${counts["❌"]} ⚠️ ${counts["⚠️"]} 💬 ${counts["💬"]}`
        + ` · qa ${record.qa.length} · decisions ${record.decisions}\n`;
}

/**
 * Counts the findings of a group that ended with an outcome.
 *
 * @param {CardFindingType[]} findings The group's findings.
 * @param {string} outcome `fixed`, `contested` or `decided`.
 * @returns {number} How many.
 */
function countOutcome(findings: CardFindingType[], outcome: string): number {
    return findings.filter((finding) => finding.outcome === outcome).length;
}

/**
 * Groups findings by a key and counts cards, findings and outcomes.
 *
 * @param {CardFindingType[]} findings Findings with their card.
 * @param {(finding: FindingInterface) => string[]} keys The groups a finding belongs to.
 * @returns {string[]} Table rows, most cards first.
 */
function groupRows(
    findings: CardFindingType[],
    keys: (finding: FindingInterface) => string[],
): string[] {
    const groups = new Map<string, CardFindingType[]>();

    for (const finding of findings) {
        for (const key of keys(finding)) groups.set(key, [ ...groups.get(key) ?? [], finding ]);
    }

    return [ ...groups ]
        .map(([ key, grouped ]) => ({ cards: new Set(grouped.map((entry) => entry.card)), grouped, key }))
        .toSorted((left, right) => right.cards.size - left.cards.size || right.grouped.length - left.grouped.length)
        .slice(0, topLimit)
        .map(({ cards, grouped, key }) => {
            const severe = grouped.filter((entry) => entry.icon !== "💬").length;

            return `| ${key} | ${cards.size} | ${grouped.length} | ${severe} | ${countOutcome(grouped, "fixed")}`
                + ` | ${countOutcome(grouped, "contested")} | ${countOutcome(grouped, "decided")}`
                + ` | ${grouped.filter((entry) => isRaisedAgain(entry)).length} | ${[ ...cards ].join(" ")} |`;
        });
}

/**
 * Lint rules and type errors counted across cards: in how many cards, and in how many check runs.
 *
 * @param {CardRecordInterface[]} records The records of the cards in the digest.
 * @returns {string[]} Lines, most cards first.
 */
function checkRows(records: CardRecordInterface[]): string[] {
    const cards = new Map<string, Set<string>>();
    const runs = new Map<string, number>();

    for (const record of records) {
        for (const check of record.checks) {
            const rounds = check.rounds ?? Object.fromEntries(Object.keys(check.problems).map((rule) => [ rule, 1 ]));

            for (const [ rule, count ] of Object.entries(rounds)) {
                cards.set(rule, new Set([ ...cards.get(rule) ?? [], record.card ]));
                runs.set(rule, (runs.get(rule) ?? 0) + count);
            }
        }
    }

    return [ ...cards ]
        .toSorted((left, right) => right[1].size - left[1].size || (runs.get(right[0]) ?? 0) - (runs.get(left[0]) ?? 0))
        .slice(0, topLimit)
        .map(([ rule, set ]) => `- ${rule}: ${set.size} cards, ${runs.get(rule) ?? 0} check runs`
            + ` (${[ ...set ].join(" ")})`);
}

/**
 * The date a card was first collected: the one its skill version belongs to.
 *
 * @param {CardRecordInterface} record One card's record.
 * @returns {string} ISO date and time; `collectedAt` for a record from before `firstCollectedAt`.
 */
function firstCollected(record: CardRecordInterface): string {
    return record.firstCollectedAt ?? record.collectedAt;
}

/**
 * The trend row of one skill version.
 *
 * @param {string} version The skill digest.
 * @param {CardRecordInterface[]} records The cards collected with that version.
 * @returns {string} Table row.
 */
function trendRow(version: string, records: CardRecordInterface[]): string {
    const findings = records.flatMap((record) => record.findings);
    const severe = findings.filter((finding) => finding.icon !== "💬").length;
    const contested = findings.filter((finding) => finding.outcome === "contested").length;
    const reviews = records.reduce((sum, record) => sum + record.reviews, 0);
    const dates = records.map((record) => firstCollected(record)).toSorted(compareCodeUnits);
    const first = dates.at(0)?.slice(0, dateLength) ?? "?";
    const share = findings.length === 0 ? 0 : Math.round(contested * percent / findings.length);

    return `| ${version} | ${first} | ${records.length} | ${(severe / records.length).toFixed(1)}`
        + ` | ${(reviews / records.length).toFixed(1)} | ${share}% |`;
}

/**
 * The trend per skill version: severe findings and contested share per card.
 *
 * @param {CardRecordInterface[]} records Every record; only the cards with a review or a summary count.
 * @returns {string[]} Lines.
 */
function trend(records: CardRecordInterface[]): string[] {
    const versions = new Map<string, CardRecordInterface[]>();

    for (const record of records) {
        if (record.reviews === 0 && !record.hasSummary) continue;

        const key = record.skill?.digest ?? "?";

        versions.set(key, [ ...versions.get(key) ?? [], record ]);
    }

    return [
        "",
        "## Trend per skill version (all collected cards)",
        "",
        "| Skill | First collected | Cards | ❌+⚠️ per card | Reviews per card | Contested share |",
        "| --- | --- | --- | --- | --- | --- |",
        ...[ ...versions ].map(([ version, versionRecords ]) => trendRow(version, versionRecords)),
    ];
}

/**
 * The per-card row of the digest.
 *
 * @param {CardRecordInterface} record One card's record.
 * @returns {string} Table row.
 */
function cardRow(record: CardRecordInterface): string {
    const counts = countIcons(record.findings);
    const contested = record.findings.filter((finding) => finding.outcome === "contested").length;
    const again = record.findings.filter((finding) => isRaisedAgain(finding)).length;
    const qaFails = record.qa.reduce((sum, result) => sum + result.failed, 0);

    return `| ${record.card} | ${record.skill?.digest ?? "?"} | ${firstCollected(record).slice(0, dateLength)}`
        + ` | ${record.qaLevel ?? "?"} | ${record.reviews}`
        + ` | ${counts["❌"]} | ${counts["⚠️"]} | ${counts["💬"]} | ${contested} | ${again} | ${qaFails}`
        + ` | ${record.qaContested} | ${record.decisions} | ${record.manual?.failed ?? "-"}`
        + ` | ${record.isDelivered ? "yes" : "no"} |`;
}

/**
 * The place of a finding: card, round, repository, line and where the review wrote it.
 *
 * @param {CardFindingType} finding One finding.
 * @returns {string} `<card> r<round> <repo> \`file:line\` <icon> [review/<N>/<repo>/output.md:<line>]`.
 */
function findingPlace(finding: CardFindingType): string {
    return `${finding.card} r${finding.round} ${finding.repository} \`${finding.file}:${finding.line}\` ${finding.icon}`
        + ` [${finding.output}]`;
}

/**
 * The cite of a finding: its section and, when any, the sources.
 *
 * @param {CardFindingType} finding One finding.
 * @returns {string} `Section` or `Section | a.md | b.md`.
 */
function citeText(finding: CardFindingType): string {
    return [ finding.section, ...finding.sources ].join(" | ");
}

/**
 * Findings of review 2 or later on a line no earlier review of the card raised.
 *
 * @param {CardFindingType[]} findings Every finding of the digest.
 * @returns {string[]} One bullet per finding.
 */
function lateRows(findings: CardFindingType[]): string[] {
    return findings
        .filter((finding) => finding.round > 1 && findings.every((other) => !(other.card === finding.card
            && other.round < finding.round && other.repository === finding.repository && other.file === finding.file
            && other.line === finding.line)))
        .map((finding) => `- ${findingPlace(finding)} (${finding.section}) — ${finding.text}`);
}

/**
 * The developer's answer to a finding, after a separator.
 *
 * @param {CardFindingType} finding One finding.
 * @param {string} separator What goes before the answer.
 * @returns {string} The separator and the answer; nothing when the finding has no answer text.
 */
function answerSuffix(finding: CardFindingType, separator: string): string {
    return finding.answer === undefined || finding.answer === "" ? "" : separator.concat(finding.answer);
}

/**
 * The contested findings.
 *
 * @param {CardFindingType[]} findings Every finding of the digest.
 * @returns {string[]} One bullet per finding, with the next review's verdict.
 */
function contestedRows(findings: CardFindingType[]): string[] {
    return findings
        .filter((finding) => finding.outcome === "contested")
        .map((finding) => `- ${findingPlace(finding)} (${citeText(finding)}) verdict: ${finding.verdict ?? "-"}`
            + ` — ${finding.text}${answerSuffix(finding, " — answer: ")}`);
}

/**
 * The findings whose answer did not hold: the next review said it was not applied, or raised it again.
 *
 * @param {CardFindingType[]} findings Every finding of the digest.
 * @returns {string[]} One bullet per finding, with the verdict, where it is, and the developer's answer.
 */
function raisedAgainRows(findings: CardFindingType[]): string[] {
    return findings
        .filter((finding) => isRaisedAgain(finding))
        .map((finding) => `- ${findingPlace(finding)} (${citeText(finding)}) verdict: ${finding.verdict ?? "-"}`
            + ` [${finding.verdictAt ?? "?"}] — answer: ${finding.outcome}${answerSuffix(finding, ": ")}`);
}

/**
 * The answers.md lines of each card that looked like an answer and were not understood.
 *
 * @param {CardRecordInterface[]} records The records of the cards in the digest.
 * @returns {string[]} A line per card with any, then the lines; nothing when none.
 */
function notUnderstoodRows(records: CardRecordInterface[]): string[] {
    return records.flatMap((record) => {
        const lines = record.answersNotUnderstood ?? [];

        return lines.length === 0 ? [] : [ `- ${record.card}: answers lines not understood: ${lines.length}`, ...lines.map((line) => `  - \`${line}\``) ];
    });
}

/**
 * The digest sections after the trend: findings grouped, late and contested findings, check problems.
 *
 * @param {CardRecordInterface[]} records The records of the cards in the digest.
 * @returns {string[]} Lines.
 */
function findingSections(records: CardRecordInterface[]): string[] {
    const findings = records.flatMap((record) => record.findings.map((finding) => ({ ...finding, card: record.card })));

    return [
        "## By checklist section",
        "",
        sectionNote,
        "",
        ...groupHeader,
        ...groupRows(findings, (finding) => [ finding.section || "(none)" ]),
        "",
        "## By cited source",
        "",
        ...groupHeader,
        ...groupRows(findings, (finding) => finding.sources.length === 0 ? [ "(no source cited)" ] : finding.sources),
        "",
        "## Findings in review 2 or later on lines review 1 did not raise",
        "",
        "Each is a finding the first review probably missed, or one the fix introduced.",
        "",
        ...lateRows(findings),
        "",
        "## Contested findings",
        "",
        ...contestedRows(findings),
        "",
        "## Raised again / not applied",
        "",
        "The next review said the answer did not hold. The verdict's place is in brackets after it.",
        "",
        ...raisedAgainRows(findings),
        "",
        "## Check problems the developer hit (every check run, `(on base)` left out)",
        "",
        ...checkRows(records),
        "",
    ];
}

/**
 * Collects the given cards.
 *
 * @param {OptionsInterface} options Command line.
 * @returns {Promise<number>} Exit code.
 */
async function collect(options: OptionsInterface): Promise<number> {
    const config = new TeamConfig(options.root);

    await config.load();

    const skills = await config.odgSkillFolders();
    const cards = options.isAll ? await cardFolders(options.root) : options.cards;

    if (cards.length === 0) return exitUsage;

    for (const card of cards) {
        const record = await new CardLearning(options.root, card).collect(skills.at(0));

        process.stdout.write(collectLine(card, record));
    }

    return 0;
}

/**
 * Prints the pending cards.
 *
 * @param {OptionsInterface} options Command line.
 * @returns {Promise<number>} Exit code.
 */
async function pending(options: OptionsInterface): Promise<number> {
    const records = await CardLearning.pending(options.root);
    const cardIds = records.length === 0 ? "" : ` (${records.map((record) => record.card).join(" ")})`;

    process.stdout.write(`pending: ${records.length}${cardIds}\n`);

    return 0;
}

/**
 * Prints the Markdown digest of the pending cards (or all of them).
 *
 * @param {OptionsInterface} options Command line.
 * @returns {Promise<number>} Exit code.
 */
async function digest(options: OptionsInterface): Promise<number> {
    const all = await CardLearning.records(options.root);
    const records = options.isAll ? all : await CardLearning.pending(options.root);
    const lines = [
        `# Learn digest — ${records.length} cards`,
        "",
        "## Per card",
        "",
        ...cardHeader,
        ...records.map((record) => cardRow(record)),
        ...notUnderstoodRows(records).length === 0 ? [] : [ "", ...notUnderstoodRows(records) ],
        ...trend(all),
        "",
        ...findingSections(records),
    ];

    process.stdout.write(`${lines.join("\n")}\n`);

    return 0;
}

/**
 * Marks cards as consolidated.
 *
 * @param {OptionsInterface} options Command line.
 * @returns {Promise<number>} Exit code.
 */
async function markDone(options: OptionsInterface): Promise<number> {
    if (options.cards.length === 0) return exitUsage;

    await CardLearning.markConsolidated(options.root, options.cards);
    process.stdout.write(`consolidated: ${options.cards.join(" ")}\n`);

    return 0;
}

/**
 * Runs the command.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const options = parse();

    if (options === undefined) {
        process.stderr.write(`${usage}\n`);

        return exitUsage;
    }

    switch (options.command) {
        case "collect": return collect(options);
        case "pending": return pending(options);
        case "digest": return digest(options);
        default: return markDone(options);
    }
}

process.exitCode = await main();
