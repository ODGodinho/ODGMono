/*
 * Reads the odg-team configuration (references/config.md): the optional versioned `odg.json` at a
 * repository's top level, then `.claude/odg-team.local.md` at the session root and in each repository. The
 * frontmatter is a flat YAML subset, parsed here without a YAML library.
 */
import os from "node:os";
import path from "node:path";

import { isPresent, readTextIfPresent } from "./files.ts";

type ConfigValueType = string[] | boolean | number | string;

type ConfigKeysType = Record<string, ConfigValueType>;

const configFile = path.join(".claude", "odg-team.local.md");

const teamFile = "odg.json";

/** Keys of `odg.json` `team.check` and the flat key each one fills. */
const teamCheckKeys = [ "lint", "smoke", "test", "tsc" ] as const;

/**
 * The configuration of the session root, or of one repository merged over it, and the defaults of its keys.
 */
class TeamConfig {

    readonly #root: string;

    private keys: ConfigKeysType;

    /**
     * Keeps the keys of one level; `load()` reads the session root's local file into them.
     *
     * @param {string} root Session root.
     * @param {ConfigKeysType} keys The root's keys, or a repository's merged over them.
     */
    public constructor(root: string, keys: ConfigKeysType = {}) {
        this.#root = root;
        this.keys = keys;
    }

    /**
     * Folder holding the checkouts: `repos_root`, else the session root.
     *
     * @returns {string} Absolute path when the value was home-relative.
     */
    public get reposRoot(): string {
        return this.expandHome(this.text("repos_root") ?? this.#root);
    }

    /**
     * Remote the delivery reads and pushes to: `vcs_remote`, else `origin`.
     *
     * @returns {string} Remote name.
     */
    public get vcsRemote(): string {
        return this.text("vcs_remote") ?? "origin";
    }

    /**
     * Reads the session root's local file into the keys; no file reads as no keys.
     */
    public async load(): Promise<void> {
        this.keys = await this.readLocal(this.#root) ?? {};
    }

    /**
     * Reads a repository's configuration key by key: its `odg.json` (optional, versioned), then the root's local
     * file, then the repository's local file; the later one wins. Called on the root's configuration.
     *
     * @param {string} folder Repository top level.
     * @returns {Promise<TeamConfig>} The repository's configuration.
     */
    public async forRepository(folder: string): Promise<TeamConfig> {
        const [ team, local ] = await Promise.all([ this.readTeam(folder), this.readLocal(folder) ]);
        const keys = { ...team, ...this.setKeys(this.keys), ...this.setKeys(local) };

        return new TeamConfig(this.#root, keys);
    }

    /**
     * Reads a string key.
     *
     * @param {string} name Snake-case key, as references/config.md lists it.
     * @returns {string | undefined} The value, or nothing when missing, empty or not a string.
     */
    public text(name: string): string | undefined {
        const value = this.keys[name];

        return typeof value === "string" && value !== "" ? value : undefined;
    }

    /**
     * Reads a block-list key.
     *
     * @param {string} name Snake-case key, as references/config.md lists it.
     * @returns {string[]} Its entries, or none when missing or not a list.
     */
    public entries(name: string): string[] {
        const value = this.keys[name];

        return Array.isArray(value) ? value : [];
    }

    /**
     * Names the card branch: the `branch` pattern with `{{ card }}` replaced, in the `Str.formatUnicorn` syntax of
     * `@odg/chemicalx` (spaces optional, any case); the legacy `{card}` is replaced too.
     *
     * @param {string} card Task id.
     * @returns {string} The branch name.
     */
    public branchFor(card: string): string {
        return (this.text("branch") ?? "{{ card }}")
            .replaceAll(/\{\{\s*card\s*\}\}/giu, () => card)
            .split("{card}")
            .join(card);
    }

    /**
     * Lists the folders the `odg` skill may live in, that exist: `odg_skill`, then the fallback order of
     * references/config.md.
     *
     * @returns {Promise<string[]>} Folders holding a SKILL.md, in that order.
     */
    public async odgSkillFolders(): Promise<string[]> {
        const configured = this.text("odg_skill");
        const candidates = [
            ...configured === undefined ? [] : [ this.expandHome(configured) ],
            path.join(this.#root, ".claude", "skills", "odg"),
            path.join(this.#root, "skills", "odg"),
            path.join(os.homedir(), ".agents", "skills", "odg"),
            path.join(os.homedir(), ".claude", "skills", "odg"),
        ];

        const present = await Promise.all(candidates.map(async (folder) => isPresent(path.join(folder, "SKILL.md"))));

        return candidates.filter((_folder, index) => present[index]);
    }

    /**
     * Turns one YAML scalar into its value.
     *
     * @param {string} raw Text after `key:`.
     * @returns {ConfigValueType} The value.
     */
    private scalar(raw: string): ConfigValueType {
        const text = raw.trim();

        if (text === "[]") return [];
        if (text === "true" || text === "false") return text === "true";
        if ((/^-?\d+$/u).test(text)) return Number(text);

        const quoted = (/^(?<quote>["'])(?<value>.*)\k<quote>$/u).exec(text);

        return quoted?.groups?.value ?? text;
    }

    /**
     * Drops blank lines and comments.
     *
     * @param {string[]} lines Frontmatter lines.
     * @returns {string[]} Lines that hold a key or a list entry.
     */
    private meaningfulLines(lines: string[]): string[] {
        return lines.filter((text) => text.trim() !== "" && !text.trimStart().startsWith("#"));
    }

    /**
     * Reads the frontmatter lines into keys: scalars on the key's line, block lists on the lines below.
     *
     * @param {string[]} lines Text between the two `---` markers, one entry per line.
     * @returns {ConfigKeysType} Each key with its scalar or list value.
     */
    private frontmatterKeys(lines: string[]): ConfigKeysType {
        const keys: ConfigKeysType = {};
        let listKey: string | undefined;

        for (const line of this.meaningfulLines(lines)) {
            const listValue = (/^\s+-\s+(?<value>\S.*)$/u).exec(line)?.groups?.value;
            const current = listKey === undefined ? undefined : keys[listKey];

            if (listValue !== undefined && Array.isArray(current)) {
                current.push(String(this.scalar(listValue)));

                continue;
            }

            const pair = (/^(?<key>[\w-]+):(?<value>.*)$/u).exec(line)?.groups;

            listKey = pair?.value.trim() === "" ? pair.key : undefined;

            if (pair) keys[pair.key] = listKey === undefined ? this.scalar(pair.value) : [];
        }

        return keys;
    }

    /**
     * Reads the frontmatter keys of one local file when it exists.
     *
     * @param {string} folder Session root or repository top level.
     * @returns {Promise<ConfigKeysType | undefined>} Its keys; nothing without the file.
     */
    private async readLocal(folder: string): Promise<ConfigKeysType | undefined> {
        const text = await readTextIfPresent(path.join(folder, configFile));
        const lines = text?.split("\n") ?? [];

        if (text === undefined) return undefined;
        if (lines[0]?.trim() !== "---") return {};

        const close = lines.indexOf("---", 1);

        return this.frontmatterKeys(lines.slice(1, close === -1 ? lines.length : close));
    }

    /**
     * Reads a JSON object member, when it is an object.
     *
     * @param {unknown} value Parsed JSON value.
     * @param {string} name Key of the member to read.
     * @returns {Record<string, unknown>} The member, or an empty object.
     */
    private objectMember(value: unknown, name: string): Record<string, unknown> {
        const isObject = typeof value === "object" && value !== null;
        const member = isObject ? (value as Record<string, unknown>)[name] : undefined;

        return typeof member === "object" && member !== null && !Array.isArray(member)
            ? member as Record<string, unknown>
            : {};
    }

    /**
     * Parses `odg.json`.
     *
     * @param {string} file Path of `odg.json`.
     * @param {string} text Its content.
     * @throws {Error} When the file is not valid JSON, naming the file.
     * @returns {unknown} The parsed value.
     */
    private parseTeamFile(file: string, text: string): unknown {
        try {
            return JSON.parse(text);
        } catch (error) {
            // eslint-disable-next-line no-restricted-syntax -- plugin script run by bun alone: no @odg/exception
            throw new Error(`${file}: invalid JSON (${(error as Error).message})`, { cause: error });
        }
    }

    /**
     * Reads the optional versioned `odg.json` of a repository (`odg.schema.json` of `@odg/tsconfig`). A missing
     * file is not an error: it returns nothing and the local files and defaults apply as before. Only the `team`
     * section is read; `command` belongs to `@odg/command`.
     *
     * @param {string} folder Repository top level.
     * @throws {Error} When the file exists but is not valid JSON.
     * @returns {Promise<ConfigKeysType>} Its `team` section as flat keys (`check_<name>`, `branch`).
     */
    private async readTeam(folder: string): Promise<ConfigKeysType> {
        const file = path.join(folder, teamFile);
        const text = await readTextIfPresent(file);

        if (text === undefined) return {};

        const team = this.objectMember(this.parseTeamFile(file, text), "team");
        const check = this.objectMember(team, "check");
        const entries = teamCheckKeys.map((name) => [ `check_${name}`, check[name] ] as const);

        return Object.fromEntries([ ...entries, [ "branch", team.branch ] ]
            .filter((entry): entry is [ string, string ] => typeof entry[1] === "string" && entry[1] !== ""));
    }

    /**
     * Drops empty strings, so an empty key of a local file (as the templates ship) does not hide a value set
     * below it.
     *
     * @param {ConfigKeysType | undefined} keys Keys of one file.
     * @returns {ConfigKeysType} The keys that hold a value.
     */
    private setKeys(keys: ConfigKeysType | undefined): ConfigKeysType {
        return Object.fromEntries(Object.entries(keys ?? {}).filter(([ , value ]) => value !== ""));
    }

    /**
     * Expands a leading `~` or `$HOME` of a configured path.
     *
     * @param {string} value Configured path.
     * @returns {string} Absolute path when the value was home-relative.
     */
    private expandHome(value: string): string {
        return value.replace(/^(?:~|\$HOME)(?=\/|$)/u, () => os.homedir());
    }

}

export { TeamConfig };
