/*
 * Route.mts — aplica o Routing map do SKILL.md a uma lista de caminhos e diz o que ler.
 *
 * Executado pelo route.sh (CLI).
 * A tabela do SKILL.md é a fonte; este arquivo só sabe lê-la:
 * - `## Runtime detection`: a primeira linha cujo sinal vale escolhe o arquivo de runtime;
 * - `### By surface`: uma linha dispara quando um caminho casa com um glob do gatilho, quando o gatilho cita
 *   outra superfície que disparou por caminho, quando um arquivo tocado contém um token de código do gatilho,
 *   ou sempre, quando o gatilho começa com "Any" ou "Before" (vale para toda mudança ou toda entrega);
 *   uma linha sem nenhum desses sinais é um problema da tabela, nunca "sempre";
 * - `### Package references`: o AGENTS.md de um pacote entra quando um arquivo tocado o importa.
 * Só contam os links **MUST** e **SHOULD**; linha sem eles é lida sob demanda.
 * O check-skill.sh roda casos fixos: se a tabela mudar de forma e a leitura quebrar, ele falha.
 * Precisa do Node.js 22.18 ou mais novo (roda TypeScript direto, sem dependência).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { Project, type RepositoryFactsInterface } from "./project.mts";

type LevelType = "MUST" | "SHOULD";

type TableRowType = Partial<Record<string, string>>;

interface RuntimeAlternativeInterface {
    folders: string[];
    packages: string[];
}

interface RuntimeRuleInterface {
    name: string;
    alternatives: RuntimeAlternativeInterface[];
    read: string[];
}

interface SurfaceRuleInterface {
    name: string;
    isAlways: boolean;
    globs: string[];
    matchers: Array<(file: string) => boolean>;
    inherits: string[];
    tokens: string[];
    must: string[];
    should: string[];
    needsRuntime: boolean;
}

interface PackageReferenceInterface {
    name: string;
    file: string;
}

interface TouchedInterface {
    paths: string[];
    contents: ReadonlyMap<string, string>;
    runtime: RuntimeRuleInterface | undefined;
}

interface FiredSurfaceInterface {
    name: string;
    why: string;
}

interface RoutedReferenceInterface {
    level: LevelType;
    surfaces: string[];
}

interface RoutedPackageInterface {
    name: string;
    file: string;
    importedBy: string[];
}

interface RouteResultInterface {
    surfaces: FiredSurfaceInterface[];
    references: Map<string, RoutedReferenceInterface>;
    packages: RoutedPackageInterface[];
}

const pathExtensions = /\.(?:cjs|d\.ts|js|json|md|mjs|mts|ts|tsx|ya?ml)$/u;
const maxParts = 100;
const rowsAfterHeader = 2;
const exitUsage = 1;
const exitUnreadable = 2;
const jsonIndent = 2;

/**
 * The Routing map of the skill: reads the SKILL.md tables and answers which references a change must read.
 */
class RoutingMap {

    public readonly problems: string[];

    private readonly runtimes: RuntimeRuleInterface[];

    private readonly surfaces: SurfaceRuleInterface[];

    private readonly packages: PackageReferenceInterface[];

    private readonly fallback: string[];

    /**
     * Parses the Routing map tables of a SKILL.md.
     *
     * @param {string[]} lines SKILL.md lines.
     */
    public constructor(lines: string[]) {
        this.runtimes = this.sectionTable(lines, /^## Runtime detection$/u).map((row) => ({
            alternatives: this.signalAlternatives(row.Signal ?? ""),
            name: row.Runtime ?? "",
            read: this.skillLinks(row.Read ?? ""),
        }));
        const rows = this.sectionTable(lines, /^### By surface$/u);
        const names = rows.map((row) => (row.Surface ?? "").replaceAll("*", "").trim());

        this.surfaces = rows.map((row) => this.surfaceRule(row, names))
            .filter((rule) => rule.must.length > 0 || rule.should.length > 0);
        this.packages = this.sectionTable(lines, /^### Package references$/u).map((row) => ({
            file: (this.codeSpans(row["AGENTS.md"] ?? "").at(0) ?? "").replace(/^\$\$PROJECT_ROOT\//u, ""),
            name: this.codeSpans(row.Package ?? "").at(0) ?? "",
        })).filter((entry) => entry.name !== "" && entry.file !== "");
        const fallback = this.sectionLines(lines, /^## Routing map$/u)
            .find((line) => line.startsWith("Unlisted runtime"));

        this.fallback = fallback === undefined ? [] : this.skillLinks(fallback);
        this.problems = this.mapProblems(lines, this.runtimes, this.surfaces);
    }

    /**
     * Picks the runtime of a project; the first matching row wins.
     *
     * @param {RepositoryFactsInterface} facts Folders and dependencies of the project.
     * @returns {RuntimeRuleInterface | undefined} The runtime, or nothing for an unlisted one.
     */
    public detectRuntime(facts: RepositoryFactsInterface): RuntimeRuleInterface | undefined {
        return this.runtimes.find((runtime) => runtime.alternatives
            .some((alternative) => this.doesAlternativeHold(alternative, facts)));
    }

    /**
     * Routes a project's touched paths through the map.
     *
     * @param {TouchedInterface} touched Touched paths, the content of the ones that exist, and the runtime.
     * @returns {RouteResultInterface} Fired surfaces, the references they ask for, and the package references.
     */
    public route(touched: TouchedInterface): RouteResultInterface {
        const fired = this.firedSurfaces(touched);
        const references = new Map<string, RoutedReferenceInterface>();
        const active = this.surfaces.filter((rule) => fired.has(rule.name));

        for (const surface of active) {
            const runtime = surface.needsRuntime ? touched.runtime?.read ?? this.fallback : [];

            const own = [ surface.name ];

            for (const reference of surface.must) {
                this.addReference(references, reference, { level: "MUST", surfaces: own });
            }

            for (const reference of surface.should) {
                this.addReference(references, reference, { level: "SHOULD", surfaces: own });
            }

            for (const reference of runtime) this.addReference(references, reference, { level: "MUST", surfaces: [ `${surface.name} (runtime)` ] });
        }

        return {
            packages: this.routedPackages(touched.contents),
            references,
            surfaces: fired.entries().map(([ name, why ]) => ({ name, why })).toArray(),
        };
    }

    /**
     * Formats a route for people and agents: one reference per line.
     *
     * @param {RouteResultInterface} result Fired surfaces, routed references and package references.
     * @param {RuntimeRuleInterface | undefined} runtime Detected runtime.
     * @param {Project} project Project, to tell which package AGENTS.md exist.
     * @returns {Promise<string>} Lines `MUST|SHOULD <path> — <surfaces>`.
     */
    public async format(
        result: RouteResultInterface,
        runtime: RuntimeRuleInterface | undefined,
        project: Project,
    ): Promise<string> {
        const levelOrder = [ ...result.references ]
            .toSorted(([ , left ], [ , right ]) => left.level.localeCompare(right.level));
        const why = new Map(result.surfaces.map((surface) => [ surface.name, surface.why ]));
        const lines = levelOrder.map(([ reference, entry ]) => {
            const reasons = entry.surfaces.map((surface) => `${surface}: ${why.get(surface.replace(/ \(runtime\)$/u, "")) ?? ""}`);

            return `${entry.level.padEnd("SHOULD".length)} ${reference} — ${reasons.join("; ")}`;
        });
        const present = await Promise.all(result.packages.map(async (entry) => project.hasFile(entry.file)));
        const packages = result.packages.filter((_entry, index) => present[index])
            .map((entry) => `SHOULD $$PROJECT_ROOT/${entry.file} — ${entry.name} imported by ${entry.importedBy.join(", ")}`);

        return [ `runtime: ${runtime?.name ?? "unlisted"}`, ...lines, ...packages ].join("\n");
    }

    /**
     * Splits one table row into its cells, honouring `\|` escapes.
     *
     * @param {string} line Row line, with or without the outer pipes.
     * @returns {string[]} Trimmed cells.
     */
    private splitRow(line: string): string[] {
        const body = line.trim().replaceAll(String.raw`\|`, () => "\0").replace(/^\|/u, "").replace(/\|$/u, "");

        return body.split("|", maxParts).map((cell) => cell.replaceAll("\0", "|").trim());
    }

    /**
     * Finds a heading and returns the lines of its section.
     *
     * @param {string[]} lines Document lines.
     * @param {RegExp} heading Pattern the whole heading line must match.
     * @returns {string[]} Lines after the heading, up to the next heading of the same or a higher level.
     */
    private sectionLines(lines: string[], heading: RegExp): string[] {
        const found = lines.findIndex((line) => heading.test(line.trim()));

        if (found === -1) return [];

        const level = (/^#+/u).exec(lines[found])?.[0].length ?? 1;
        const rest = lines.slice(found + 1);
        const end = rest.findIndex((line) => ((/^(?<marks>#+)\s/u).exec(line)?.groups?.marks.length ?? Infinity) <= level);

        return end === -1 ? rest : rest.slice(0, end);
    }

    /**
     * Reads the first table of a section.
     *
     * @param {string[]} lines Document lines.
     * @param {RegExp} heading Pattern of the section heading.
     * @returns {TableRowType[]} One object per row, keyed by header name.
     */
    private sectionTable(lines: string[], heading: RegExp): TableRowType[] {
        const body = this.sectionLines(lines, heading);
        const start = body.findIndex((line) => line.trimStart().startsWith("|"));

        if (start === -1) return [];

        const header = this.splitRow(body[start]);
        const rows = body.slice(start + rowsAfterHeader);
        const end = rows.findIndex((line) => !line.trimStart().startsWith("|"));

        return (end === -1 ? rows : rows.slice(0, end)).map((line) => {
            const cells = this.splitRow(line);

            return Object.fromEntries(header.map((name, column) => [ name, cells.at(column) ?? "" ]));
        });
    }

    /**
     * Lists the code spans of a Markdown fragment.
     *
     * @param {string} text Markdown fragment.
     * @returns {string[]} The text inside each pair of backticks.
     */
    private codeSpans(text: string): string[] {
        return text.matchAll(/`(?<code>[^`]+)`/gu).map((match) => (match.groups?.code ?? "").trim()).toArray();
    }

    /**
     * Lists the link targets of a Markdown fragment, relative to the skill folder.
     *
     * @param {string} text Markdown fragment.
     * @returns {string[]} Paths such as `references/pages.md`.
     */
    private skillLinks(text: string): string[] {
        return text.matchAll(/\[[^\]]*\]\((?<target>[^\s)]+)\)/gu).map((match) => path.posix.normalize(match.groups?.target ?? "")).toArray();
    }

    /**
     * Escapes text for a regular expression.
     *
     * @param {string} text Literal text.
     * @returns {string} Pattern source matching it.
     */
    private escapeRegExp(text: string): string {
        return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
    }

    /**
     * Converts a glob into a regular expression source.
     *
     * @param {string} glob Glob with `*` and `**`.
     * @returns {string} Anchored pattern source.
     */
    private globSource(glob: string): string {
        const parts = glob.split("**", maxParts)
            .map((part) => part.split("*", maxParts).map((piece) => this.escapeRegExp(piece)).join("[^/]*"));

        return `^${parts.join(".*")}$`;
    }

    /**
     * Converts a Routing map glob into a matcher of project paths.
     *
     * @param {string} glob Glob as written in the trigger (`src/Pages/**`, `.env**`, `preload.ts`).
     * @returns {(file: string) => boolean} Matcher; a glob without `/` matches the file name.
     */
    private globMatcher(glob: string): (file: string) => boolean {
        // eslint-disable-next-line security/detect-non-literal-regexp -- SKILL.md glob, escaped by globSource
        const pattern = new RegExp(this.globSource(glob), "u");

        return glob.includes("/")
            ? (file: string): boolean => pattern.test(file)
            : (file: string): boolean => pattern.test(path.posix.basename(file));
    }

    /**
     * Tells whether a trigger's code span names a path.
     *
     * @param {string} span Code span of a trigger cell.
     * @returns {boolean} True for a path or glob (`src/**`, `package.json`, `Dockerfile`).
     */
    private isPathSpan(span: string): boolean {
        return span.includes("/") || span.includes("*") || pathExtensions.test(span) || (/^[A-Z][a-z]+file$/u).test(span);
    }

    /**
     * Builds the rule of one `### By surface` row.
     *
     * @param {TableRowType} row Surface, Trigger and Read cells of the row.
     * @param {string[]} names Every surface name, to find the ones a trigger mentions.
     * @returns {SurfaceRuleInterface} Matchers, tokens and the references the row asks for.
     */
    private surfaceRule(row: TableRowType, names: string[]): SurfaceRuleInterface {
        const name = (row.Surface ?? "").replaceAll("*", "").trim();
        const trigger = (row.Trigger ?? "").trim();
        const spans = this.codeSpans(trigger).filter((span) => !span.includes(":") && !span.includes(" "));
        const globs = spans.filter((span) => this.isPathSpan(span));
        const tokens = spans.filter((span) => !this.isPathSpan(span) && (/^[\w$.]+$/u).test(span));
        const prose = trigger.replaceAll(/`[^`]*`/gu, "");
        const inherits = names.filter((other) => other !== name
            // eslint-disable-next-line security/detect-non-literal-regexp -- SKILL.md surface name, escaped
            && new RegExp(String.raw`\b${this.escapeRegExp(other)}\b`, "u").test(prose));
        const parts = (row.Read ?? "").split(";", maxParts);
        const mustParts = parts.filter((part) => part.includes("**MUST**"));

        return {
            globs,
            inherits,
            isAlways: (/^(?:any|before)\b/iu).test(trigger),
            matchers: globs.map((glob) => this.globMatcher(glob)),
            must: mustParts.flatMap((part) => this.skillLinks(part)),
            name,
            needsRuntime: mustParts.some((part) => part.includes("runtime file")),
            should: parts.filter((part) => part.includes("**SHOULD**")).flatMap((part) => this.skillLinks(part)),
            tokens,
        };
    }

    /**
     * Parses a runtime signal into alternatives: every folder of an alternative must exist and, when it names
     * packages, one of them must be a dependency.
     *
     * @param {string} signal Signal cell.
     * @returns {RuntimeAlternativeInterface[]} Alternatives, in the order written.
     */
    private signalAlternatives(signal: string): RuntimeAlternativeInterface[] {
        return signal.split(/,?\sor\s/u, maxParts).map((alternative) => {
            const spans = this.codeSpans(alternative);

            return {
                folders: spans.filter((span) => span.endsWith("/")),
                packages: spans.filter((span) => !span.endsWith("/")),
            };
        });
    }

    /**
     * Tells whether a surface's trigger gives nothing to match.
     *
     * @param {SurfaceRuleInterface} rule Parsed surface row.
     * @returns {boolean} True when it has no path glob, no surface name and no code token.
     */
    private hasNoSignal(rule: SurfaceRuleInterface): boolean {
        return rule.globs.length + rule.tokens.length + rule.inherits.length === 0;
    }

    /**
     * Lists what a parsed map lacks: tables, or rows that ask to read something but name no file.
     *
     * @param {string[]} lines SKILL.md lines.
     * @param {RuntimeRuleInterface[]} runtimes Parsed runtime rows.
     * @param {SurfaceRuleInterface[]} surfaces Parsed surface rows.
     * @returns {string[]} Problems, one per line.
     */
    private mapProblems(lines: string[], runtimes: RuntimeRuleInterface[], surfaces: SurfaceRuleInterface[]): string[] {
        const empty = this.sectionTable(lines, /^### By surface$/u).filter((row) => (/\*\*(?:MUST|SHOULD)\*\*/u).test(row.Read ?? "")
            && this.skillLinks(row.Read ?? "").length === 0
            && !(row.Read ?? "").includes("*Applying"));

        return [
            ...runtimes.length === 0 ? [ "SKILL.md: no table under `## Runtime detection`" ] : [],
            ...surfaces.length === 0 ? [ "SKILL.md: no table under `### By surface`" ] : [],
            ...runtimes.filter((runtime) => runtime.read.length === 0).map((runtime) => `SKILL.md: runtime ${runtime.name} has no file link`),
            ...empty.map((row) => `SKILL.md: surface ${row.Surface ?? ""} asks to read but links no file`),
            ...surfaces.filter((rule) => !rule.isAlways && this.hasNoSignal(rule))
                .map((rule) => `SKILL.md: surface ${rule.name} has no path, surface or code token in its trigger`),
        ];
    }

    /**
     * Tells whether one alternative of a runtime signal holds.
     *
     * @param {RuntimeAlternativeInterface} alternative Folders and packages of the alternative.
     * @param {RepositoryFactsInterface} facts Folders and dependencies of the project.
     * @returns {boolean} True when it holds.
     */
    private doesAlternativeHold(alternative: RuntimeAlternativeInterface, facts: RepositoryFactsInterface): boolean {
        const hasFolders = alternative.folders.every((folder) => facts.folders.has(folder.replace(/\/$/u, "")));
        const hasPackage = alternative.packages.length === 0
            || alternative.packages.some((name) => facts.dependencies.has(name));

        return alternative.folders.length + alternative.packages.length > 0 && hasFolders && hasPackage;
    }

    /**
     * Finds the first touched file containing one of a surface's code tokens.
     *
     * @param {SurfaceRuleInterface} surface Surface rule.
     * @param {ReadonlyMap<string, string>} contents Touched files and their content.
     * @returns {string | undefined} Reason, as "`token` in file".
     */
    private tokenHit(surface: SurfaceRuleInterface, contents: ReadonlyMap<string, string>): string | undefined {
        const patterns = surface.tokens.map((token) => ({
            // eslint-disable-next-line security/detect-non-literal-regexp -- code token of the SKILL.md table, escaped
            pattern: new RegExp(String.raw`(?<![\w$])${this.escapeRegExp(token)}(?![\w$])`, "u"),
            token,
        }));

        for (const [ file, content ] of contents) {
            const found = patterns.find((entry) => entry.pattern.test(content));

            if (found) return `\`${found.token}\` in ${file}`;
        }

        return undefined;
    }

    /**
     * Adds a reference to the routed set, keeping the strongest level.
     *
     * @param {Map<string, RoutedReferenceInterface>} references Routed references so far.
     * @param {string} reference Path relative to the skill folder.
     * @param {RoutedReferenceInterface} asked Level and the surface that asks for it.
     */
    private addReference(
        references: Map<string, RoutedReferenceInterface>,
        reference: string,
        asked: RoutedReferenceInterface,
    ): void {
        const entry = references.get(reference) ?? { level: asked.level, surfaces: [] };

        if (asked.level === "MUST") entry.level = "MUST";

        for (const surface of asked.surfaces) if (!entry.surfaces.includes(surface)) entry.surfaces.push(surface);

        references.set(reference, entry);
    }

    /**
     * Lists the surfaces a set of touched files fires.
     *
     * @param {TouchedInterface} touched Touched paths and the content of the ones that exist.
     * @returns {Map<string, string>} Surface name → why it fired.
     */
    private firedSurfaces(touched: TouchedInterface): Map<string, string> {
        const fired = new Map<string, string>();

        for (const surface of this.surfaces) {
            const hit = touched.paths.find((file) => surface.matchers.some((matcher) => matcher(file)));

            if (surface.isAlways) fired.set(surface.name, "always");
            else if (hit !== undefined) fired.set(surface.name, `path ${hit}`);
        }

        const silent = this.surfaces.filter((rule) => !fired.has(rule.name));

        for (const surface of silent) {
            const parent = surface.inherits.find((name) => fired.get(name)?.startsWith("path ") ?? false);
            const reason = parent === undefined ? this.tokenHit(surface, touched.contents) : `with ${parent}`;

            if (reason !== undefined) fired.set(surface.name, reason);
        }

        return fired;
    }

    /**
     * Lists the packages of the Package references table that the touched files import.
     *
     * @param {ReadonlyMap<string, string>} contents Touched files and their content.
     * @returns {RoutedPackageInterface[]} Package, its AGENTS.md path from the project root, and the importers.
     */
    private routedPackages(contents: ReadonlyMap<string, string>): RoutedPackageInterface[] {
        return this.packages.map((entry) => {
            // eslint-disable-next-line security/detect-non-literal-regexp -- SKILL.md package name, escaped
            const pattern = new RegExp(String.raw`from\s+["']${this.escapeRegExp(entry.name)}(?:/[^"']*)?["']`, "u");
            const importedBy = [ ...contents ].filter(([ , content ]) => pattern.test(content)).map(([ file ]) => file);

            return { ...entry, importedBy };
        })
            .filter((entry) => entry.importedBy.length > 0);
    }

}

/**
 * Runs the command line: `route.sh [--root <project>] [--json] <path>...`.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: { json: { type: "boolean" }, root: { type: "string" } },
    });
    const project = new Project(path.resolve(values.root ?? process.cwd()));

    if (positionals.length === 0) {
        process.stderr.write("usage: route.sh [--root <project>] [--json] <path>...\n");

        return exitUsage;
    }

    const paths = positionals.map((file) => project.relative(file));
    const [ map, facts, contents ] = await Promise.all([
        fs.readFile(path.resolve(import.meta.dirname, "..", "SKILL.md"), "utf8")
            .then((skill) => new RoutingMap(skill.split("\n"))),
        project.facts(),
        project.contents(paths),
    ]);
    const runtime = map.detectRuntime(facts);
    const result = map.route({ contents, paths, runtime });

    process.stderr.write(map.problems.map((problem) => `route: ${problem}\n`).join(""));

    process.stdout.write(values.json === true
        ? `${JSON.stringify({
            ...result,
            problems: map.problems,
            references: Object.fromEntries(result.references),
            runtime: runtime?.name ?? null,
        }, null, jsonIndent)}\n`
        : `${await map.format(result, runtime, project)}\n`);

    return map.problems.length > 0 ? exitUnreadable : 0;
}

process.exitCode = await main();
