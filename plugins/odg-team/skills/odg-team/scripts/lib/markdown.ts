/*
 * Markdown tables of the odg-team artifacts: reads a section's table with the cell escapes of
 * assets/refinement.md (`\|` for `|`, `<br>` for a line break) and flattens free text into one report cell.
 */

type TableRowType = Partial<Record<string, string>>;

interface SectionRangeInterface {
    start: number;
    end: number;
}

const escapedPipe = "\0";
const maxCells = 100;
const rowsAfterHeader = 2;
const cellLimit = 160;

/**
 * A Markdown document read by heading, and the writer of its table cells.
 */
class MarkdownDocument {

    private readonly lines: string[];

    /**
     * Splits the document into lines once, for every read.
     *
     * @param {string} text Whole document.
     */
    public constructor(text: string) {
        this.lines = text.split("\n");
    }

    /**
     * Escapes free text for one table cell.
     *
     * @param {string} text Free text.
     * @param {number} limit Characters kept.
     * @returns {string} One-line cell.
     */
    public static cell(text: string, limit = cellLimit): string {
        const flat = text.replaceAll("|", String.raw`\|`).replaceAll(/\s*\n\s*/gu, " ").trim();

        return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat;
    }

    /**
     * Reads the first table of a section.
     *
     * @param {RegExp} heading Pattern the whole heading line must match.
     * @returns {TableRowType[]} Its rows, or none when the section or the table is missing.
     */
    public sectionTable(heading: RegExp): TableRowType[] {
        const range = this.section(heading);

        return range ? this.tableAt(range.start, range.end) ?? [] : [];
    }

    /**
     * Splits one table row into its cells, honouring `\|` escapes.
     *
     * @param {string} line Row line, with or without the outer pipes.
     * @returns {string[]} Cells, trimmed, with `\|` turned back into `|` and `<br>` into a line break.
     */
    private splitRow(line: string): string[] {
        const body = line.trim().replaceAll(String.raw`\|`, () => escapedPipe).replace(/^\|/u, "").replace(/\|$/u, "");

        return body.split("|", maxCells)
            .map((text) => text.replaceAll(escapedPipe, "|").trim().replaceAll(/<br\s*\/?>/giu, "\n"));
    }

    /**
     * Tells the level of a heading line.
     *
     * @param {string} line A line that may start with `#` marks.
     * @returns {number} Count of leading `#`, or Infinity when the line is not a heading.
     */
    private headingLevel(line: string): number {
        return (/^(?<marks>#+)\s/u).exec(line)?.groups?.marks.length ?? Infinity;
    }

    /**
     * Reads the first table at or after a line, before an end line.
     *
     * @param {number} start First line to look at.
     * @param {number} end Line the table must end before.
     * @returns {TableRowType[] | undefined} One object per row, keyed by header name, or nothing without a table.
     */
    private tableAt(start: number, end: number): TableRowType[] | undefined {
        const { lines } = this;
        let index = start;

        while (index < end && !lines[index].trimStart().startsWith("|")) index++;

        const delimiter = lines.at(index + 1) ?? "";

        if (index + 1 >= end || !(/^\s*\|[\s\-:|]+\|\s*$/u).test(delimiter)) return;

        const header = this.splitRow(lines[index]);
        const rows: TableRowType[] = [];

        let cursor = index + rowsAfterHeader;

        for (; cursor < end && lines[cursor].trimStart().startsWith("|"); cursor++) {
            const cells = this.splitRow(lines[cursor]);

            rows.push(Object.fromEntries(header.map((name, column) => [ name, cells.at(column) ?? "" ])));
        }

        return rows;
    }

    /**
     * Finds a heading and the lines of its section.
     *
     * @param {RegExp} heading Pattern the whole heading line must match.
     * @returns {SectionRangeInterface | undefined} Lines after the heading up to the next heading of the same or a
     * higher level, or nothing when the heading is missing.
     */
    private section(heading: RegExp): SectionRangeInterface | undefined {
        const { lines } = this;
        const found = lines.findIndex((line) => heading.test(line.trim()));

        if (found === -1) return;

        const level = this.headingLevel(lines[found].trim());
        let end = found + 1;

        while (end < lines.length && this.headingLevel(lines[end]) > level) end++;

        return { end, start: found + 1 };
    }

}

export { MarkdownDocument };
