/*
 * Project.mts — os fatos de um projeto que o route.mts precisa: pastas, dependências e o conteúdo dos arquivos
 * tocados.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

interface RepositoryFactsInterface {
    folders: ReadonlySet<string>;
    dependencies: ReadonlySet<string>;
}

const missingPath = new Set([ "ENOENT", "ENOTDIR" ]);
const runFile = promisify(execFile);

/**
 * The project under --root: its files, folders, dependencies and the content of the touched files.
 */
class Project {

    readonly #root: string;

    /**
     * Points at a project.
     *
     * @param {string} root Absolute project root.
     */
    public constructor(root: string) {
        this.#root = root;
    }

    /**
     * Reads the folders and dependencies the runtime detection needs.
     *
     * @returns {Promise<RepositoryFactsInterface>} Folders of the project and its package's dependencies.
     */
    public async facts(): Promise<RepositoryFactsInterface> {
        const folders = new Set<string>();

        const files = await this.projectFiles();

        for (const file of files) {
            const parts = file.split("/");

            for (let depth = 1; depth < parts.length; depth++) folders.add(parts.slice(0, depth).join("/"));
        }

        const manifestText = await this.readIfPresent(path.join(this.#root, "package.json"));
        const manifest = manifestText === undefined
            ? {}
            : JSON.parse(manifestText) as Partial<Record<string, Record<string, string>>>;
        const dependencies = [ "dependencies", "devDependencies", "peerDependencies" ]
            .flatMap((key) => Object.keys(manifest[key] ?? {}));

        return { dependencies: new Set(dependencies), folders };
    }

    /**
     * Reads the touched files that exist.
     *
     * @param {string[]} paths Touched paths, relative to the root.
     * @returns {Promise<Map<string, string>>} Path → content, for the files that exist.
     */
    public async contents(paths: string[]): Promise<Map<string, string>> {
        const read = await Promise.all(paths.map(async (file) => {
            const absolute = path.join(this.#root, file);

            return await this.isFile(absolute) ? [ file, await this.readIfPresent(absolute) ] as const : undefined;
        }));

        return new Map(read.filter((entry) => entry?.[1] !== undefined) as Array<[ string, string ]>);
    }

    /**
     * Tells whether a path of the project is an existing regular file.
     *
     * @param {string} file Path relative to the root.
     * @returns {Promise<boolean>} True for a file; false when missing or not a file; other errors reject.
     */
    public async hasFile(file: string): Promise<boolean> {
        return this.isFile(path.join(this.#root, file));
    }

    /**
     * Turns a command-line path into a path relative to the root.
     *
     * @param {string} file Path as given, absolute or relative to the root.
     * @returns {string} Path relative to the root.
     */
    public relative(file: string): string {
        return path.relative(this.#root, path.resolve(this.#root, file));
    }

    /**
     * Turns a missing-path error into nothing and rethrows any other.
     *
     * @param {unknown} error Rejection of a `fs/promises` call.
     * @throws {unknown} The error, when it is not a missing path.
     * @returns {undefined} Nothing, for a missing path.
     */
    private missingAsUndefined(error: unknown): undefined {
        if (error instanceof Error && "code" in error && missingPath.has(String(error.code))) return;

        throw error;
    }

    /**
     * Reads a UTF-8 file when it exists.
     *
     * @param {string} file Path under the project root.
     * @returns {Promise<string | undefined>} Its content, or nothing for a missing path; other errors reject.
     */
    private async readIfPresent(file: string): Promise<string | undefined> {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the caller passed under --root
        return fs.readFile(file, "utf8").catch(this.missingAsUndefined.bind(this));
    }

    /**
     * Tells whether a path is an existing regular file.
     *
     * @param {string} file Path under the project root.
     * @returns {Promise<boolean>} True for a file; false when missing or not a file; other errors reject.
     */
    private async isFile(file: string): Promise<boolean> {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the caller passed under --root
        const found = await fs.stat(file).catch(this.missingAsUndefined.bind(this));

        return found?.isFile() ?? false;
    }

    /**
     * Lists the project's files: tracked and untracked-not-ignored under Git, else a walk without node_modules.
     *
     * @returns {Promise<string[]>} Paths relative to the root.
     */
    private async projectFiles(): Promise<string[]> {
        try {
            const gitArguments = [ "ls-files", "--cached", "--others", "--exclude-standard" ];
            const { stdout } = await runFile("git", gitArguments, { cwd: this.#root, encoding: "utf8" });

            return stdout.split("\n").filter(Boolean);
        } catch {
            // eslint-disable-next-line security/detect-non-literal-fs-filename -- the --root folder
            const entries = await fs.readdir(this.#root, { recursive: true, withFileTypes: true });

            return entries.filter((entry) => entry.isFile())
                .map((entry) => path.relative(this.#root, path.join(entry.parentPath, entry.name)))
                .filter((file) => !(/(?:^|\/)(?:\.git|node_modules)\//u).test(file));
        }
    }

}

export type { RepositoryFactsInterface };

export { Project };
