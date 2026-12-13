/*
 * One of the card's repositories and its Git: the files the card changed, the snapshot of a working tree with
 * `.odg/` left out, the branch the card merges into, and the remote side through the configured VCS (`vcs_cli`,
 * in the argument dialect of `vcs`: `gitlab` → glab, `github` → gh). Every call gets the `vcs_env` variables.
 * Network calls happen only here.
 */
import path from "node:path";

import type { TeamConfig } from "./config.ts";
import { isPresent, remove, temporaryFolder } from "./files.ts";
import { type ProgramResultInterface, runProgram } from "./process.ts";

type VcsKindType = "github" | "gitlab";

interface RepositoryInputInterface {
    name: string;
    path: string;
    artifacts: string;
    config: TeamConfig;
}

interface ListedMergeRequestInterface {
    web_url?: string;
    url?: string;
}

interface MergeRequestInputInterface {
    branch: string;
    target: string;
    title: string;
    body: string;
    bodyFile: string;
}

interface RunOptionsInterface {
    environment?: Record<string, string>;
    timeout?: number;
}

/* Two minutes: a push or an API call through a slow VPN. */
const networkTimeout = 120_000;
const defaultCli: Record<VcsKindType, string> = { github: "gh", gitlab: "glab" };
const outputExcerpt = 200;
const urlPattern = /https?:\/\/\S+/gu;

/**
 * A repository of the card, with its configuration (repository over root), and the questions asked of its Git.
 */
class Repository {

    /** Folder name of the top level. */
    public readonly name: string;

    /** Repository top level. */
    public readonly path: string;

    /** `<root>/.odg/<card>/repos/<name>`: where the check record and log of this repository go. */
    public readonly artifacts: string;

    /** Configuration, repository over root. */
    public readonly config: TeamConfig;

    /** `vcs_remote`, else `origin`. */
    public readonly remote: string;

    /** `vcs_cli`, else the CLI of `vcs`; empty when `vcs` is not set. */
    public readonly cli: string;

    private readonly kind: VcsKindType | undefined;

    private readonly environment: Record<string, string>;

    private target: Promise<string | undefined> | undefined;

    /**
     * Reads the repository's VCS configuration once.
     *
     * @param {RepositoryInputInterface} input Name, top level, artifacts folder and configuration.
     */
    public constructor(input: RepositoryInputInterface) {
        const kind = input.config.text("vcs");

        this.name = input.name;
        this.path = input.path;
        this.artifacts = input.artifacts;
        this.config = input.config;
        this.remote = input.config.vcsRemote;
        this.kind = kind === "gitlab" || kind === "github" ? kind : undefined;
        this.cli = input.config.text("vcs_cli") ?? (this.kind === undefined ? "" : defaultCli[this.kind]);
        this.environment = Object.fromEntries(input.config.entries("vcs_env").flatMap((entry) => {
            const separator = entry.indexOf("=");

            return separator <= 0 ? [] : [ [ entry.slice(0, separator), entry.slice(separator + 1) ] ];
        }));
    }

    /**
     * Tells why the delivery cannot work with this repository's VCS.
     *
     * @returns {string | undefined} The configuration problem, or nothing.
     */
    public vcsProblem(): string | undefined {
        return this.kind === undefined ? "configuration key vcs must be gitlab or github" : undefined;
    }

    /**
     * Runs Git and returns its trimmed output, empty on failure.
     *
     * @param {string[]} gitArguments Subcommand and options.
     * @returns {Promise<string>} Standard output.
     */
    public async git(gitArguments: string[]): Promise<string> {
        const result = await this.run("git", gitArguments);

        return result.status === 0 ? result.out.trim() : "";
    }

    /**
     * Names the branch the card merges into: `vcs_target_branch`, else the remote's HEAD, read locally first, then
     * from the remote. The first call's answer is kept, so every later question uses the same target.
     *
     * @param {boolean} isOffline Read only the local remote-tracking HEAD.
     * @returns {Promise<string | undefined>} Branch name, or nothing when neither the configuration nor the remote
     * says.
     */
    public async targetBranch(isOffline = false): Promise<string | undefined> {
        this.target ??= this.findTarget(isOffline);

        return this.target;
    }

    /**
     * Finds the commit the card's work started from: the merge-base of HEAD with the target branch.
     *
     * @throws {Error} When the target branch has no merge-base with HEAD (not fetched, or a wrong `vcs_target_branch`).
     * @returns {Promise<string>} Commit id.
     */
    public async mergeBase(): Promise<string> {
        const target = await this.targetBranch();
        const reference = `${this.remote}/${target ?? "HEAD"}`;
        const base = await this.git([ "merge-base", reference, "HEAD" ]);

        if (base === "") {
            // eslint-disable-next-line no-restricted-syntax -- standalone plugin script: no @odg/exception dependency
            throw new Error(`${this.name}: no merge-base between ${reference} and HEAD (fetch the remote, or check vcs_remote and vcs_target_branch)`);
        }

        return base;
    }

    /**
     * Lists the files the card changed: committed since the merge-base with the target branch, plus uncommitted and
     * untracked ones (`.gitignore` honoured), deleted files left out.
     *
     * @returns {Promise<string[]>} Paths relative to the top level.
     */
    public async changedFiles(): Promise<string[]> {
        const base = await this.mergeBase();
        const tracked = await this.git([ "diff", "--name-only", "--diff-filter=d", base ]);
        const untracked = await this.git([ "ls-files", "--others", "--exclude-standard" ]);
        const files = [ ...new Set(`${tracked}\n${untracked}`.split("\n")) ].filter((file) => file !== "");
        const present = await Promise.all(files.map(async (file) => isPresent(path.join(this.path, file))));

        return files.filter((_file, index) => present[index]);
    }

    /**
     * Writes the tree of the whole working tree (tracked and untracked, `.gitignore` honoured, `.odg/` left out)
     * through a temporary index: the real index, refs and files do not change.
     *
     * @returns {Promise<string>} Tree id, empty when Git fails.
     */
    public async workingTree(): Promise<string> {
        const scratch = await temporaryFolder("odg-team-tree-");
        const environment = { GIT_INDEX_FILE: path.join(scratch, "index") };

        try {
            await this.run("git", [ "read-tree", "HEAD" ], { environment });
            await this.run("git", [ "add", "-A" ], { environment });
            await this.run("git", [ "rm", "-r", "-q", "--cached", "--ignore-unmatch", ".odg" ], { environment });

            const result = await this.run("git", [ "write-tree" ], { environment });

            return result.status === 0 ? result.out.trim() : "";
        } finally {
            await remove(scratch);
        }
    }

    /**
     * Reads the commit a branch points to on the remote.
     *
     * @param {string} branch Branch name.
     * @returns {Promise<ProgramResultInterface | string>} The commit, empty when the branch is not on the remote, or
     * the failed call.
     */
    public async remoteHead(branch: string): Promise<ProgramResultInterface | string> {
        const result = await this.run("git", [ "ls-remote", "--heads", this.remote, `refs/heads/${branch}` ], { timeout: networkTimeout });

        return result.status === 0 ? result.out.trim().split(/\s/u, 1).at(0) ?? "" : result;
    }

    /**
     * Commits the index.
     *
     * @param {string} message Subject line, then the body after a blank line.
     * @returns {Promise<ProgramResultInterface>} Exit status and output.
     */
    public async commit(message: string): Promise<ProgramResultInterface> {
        return this.run("git", [ "commit", "-m", message ], { timeout: networkTimeout });
    }

    /**
     * Pushes the current branch to the remote and sets its upstream. Never forces.
     *
     * @param {string} branch Current branch.
     * @returns {Promise<ProgramResultInterface>} Exit status and output.
     */
    public async push(branch: string): Promise<ProgramResultInterface> {
        const refspec = `refs/heads/${branch}:refs/heads/${branch}`;

        return this.run("git", [ "push", "--set-upstream", this.remote, refspec ], { timeout: networkTimeout });
    }

    /**
     * Finds the open merge request of a branch.
     *
     * @param {string} branch Source branch.
     * @returns {Promise<ProgramResultInterface | string | undefined>} The merge request's URL, nothing when there is
     * none, or the failed call.
     */
    public async mergeRequest(branch: string): Promise<ProgramResultInterface | string | undefined> {
        const listArguments = this.kind === "gitlab"
            ? [ "mr", "list", "--source-branch", branch, "--output", "json" ]
            : [ "pr", "list", "--head", branch, "--state", "open", "--json", "url" ];
        const result = await this.run(this.cli, listArguments, { timeout: networkTimeout });

        if (result.status !== 0) return result;

        try {
            const entries = JSON.parse(result.out.trim() || "[]") as ListedMergeRequestInterface[];
            const found = entries.at(0);

            return found?.web_url ?? found?.url;
        } catch {
            return { ...result, err: `unreadable ${this.cli} output: ${result.out.slice(0, outputExcerpt)}`, status: 1 };
        }
    }

    /**
     * Opens a merge request.
     *
     * @param {MergeRequestInputInterface} input Branches, title and body.
     * @returns {Promise<ProgramResultInterface | string>} The merge request's URL, or the failed call.
     */
    public async openMergeRequest(input: MergeRequestInputInterface): Promise<ProgramResultInterface | string> {
        const createArguments = this.kind === "gitlab"
            ? [
                "mr",
                "create",
                "--source-branch",
                input.branch,
                "--target-branch",
                input.target,
                "--title",
                input.title,
                "--description",
                input.body,
                "--yes",
            ]
            : [
                "pr",
                "create",
                "--head",
                input.branch,
                "--base",
                input.target,
                "--title",
                input.title,
                "--body-file",
                input.bodyFile,
            ];
        const result = await this.run(this.cli, createArguments, { timeout: networkTimeout });
        const url = result.status === 0 ? this.firstUrl(result.out) ?? this.firstUrl(result.err) : undefined;

        return url ?? { ...result, status: result.status === 0 ? 1 : result.status };
    }

    /**
     * Asks for the target branch: the configuration, the local remote-tracking HEAD, then the remote.
     *
     * @param {boolean} isOffline Read only the local remote-tracking HEAD.
     * @returns {Promise<string | undefined>} Branch name, or nothing.
     */
    private async findTarget(isOffline: boolean): Promise<string | undefined> {
        const configured = this.config.text("vcs_target_branch");

        if (configured !== undefined) return configured;

        const local = await this.git([ "symbolic-ref", "-q", "--short", `refs/remotes/${this.remote}/HEAD` ]);

        if (local !== "") return local.slice(this.remote.length + 1);
        if (isOffline) return undefined;

        const remoteArguments = [ "ls-remote", "--symref", this.remote, "HEAD" ];
        const remote = await this.run("git", remoteArguments, { timeout: networkTimeout });

        return (/^ref: refs\/heads\/(?<branch>\S+)\s+HEAD$/mu).exec(remote.out)?.groups?.branch;
    }

    /**
     * Runs a program in the top level with the `vcs_env` variables, without a shell.
     *
     * @param {string} program `git` or the VCS CLI.
     * @param {string[]} programArguments Subcommand and options, passed without a shell.
     * @param {RunOptionsInterface} options Variables over `vcs_env`, and the timeout of a network call.
     * @returns {Promise<ProgramResultInterface>} Exit status and output.
     */
    private async run(
        program: string,
        programArguments: string[],
        options: RunOptionsInterface = {},
    ): Promise<ProgramResultInterface> {
        return runProgram(program, programArguments, {
            cwd: this.path,
            environment: { ...this.environment, ...options.environment },
            timeout: options.timeout,
        });
    }

    /**
     * Reads the first URL a CLI printed.
     *
     * @param {string} text CLI output.
     * @returns {string | undefined} The first `http(s)://` address in the text.
     */
    private firstUrl(text: string): string | undefined {
        return text.match(urlPattern)?.at(0);
    }

}

export { Repository };
