/*
 * Runs programs for the odg-team scripts, asynchronously and without a shell: Git, the VCS CLI and `bash` for
 * the configured check commands, all resolved from the user's PATH on purpose. A captured run never rejects: a
 * program that cannot start, outlives its timeout or prints more than the limit fails with the reason appended to
 * its error output, as a `[odg-team] …` line.
 */
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";

interface ProgramResultInterface {
    status: number;
    out: string;
    err: string;
}

interface ProgramOptionsInterface {
    cwd?: string;

    /** Variables added to the user's environment; without them the child just inherits it. */
    environment?: Record<string, string>;

    /** Milliseconds before the program is killed. */
    timeout?: number;
}

interface ExecFailureInterface {
    code?: number | string | null;
    killed?: boolean;
    message: string;
    stdout?: string;
    stderr?: string;
}

/* 64 MiB: enough for a large diff, push or list output. */
const maxOutputBytes = 67_108_864;
const notStarted = new Set([ "EACCES", "ENOENT" ]);
const runFile = promisify(execFile);

/**
 * The child's environment: the user's, plus the extra variables. The only read of `process.env` in the scripts.
 *
 * @param {Record<string, string> | undefined} environment Extra variables.
 * @returns {typeof process.env | undefined} Nothing when there is nothing to add, so the child inherits.
 */
function childEnvironment(environment: Record<string, string> | undefined): typeof process.env | undefined {
    const isEmpty = environment === undefined || Object.keys(environment).length === 0;

    // eslint-disable-next-line n/no-process-env -- the child inherits the user's environment plus the configured one
    return isEmpty ? undefined : { ...process.env, ...environment };
}

/**
 * Tells whether a rejection of `execFile` describes the program's run (exit code, kill, output limit), not a bug.
 *
 * @param {unknown} error Rejection.
 * @returns {error is ExecFailureInterface} True for an `execFile` failure carrying the program's output.
 */
function isExecFailure(error: unknown): error is ExecFailureInterface {
    return error instanceof Error && "code" in error;
}

/**
 * Turns an `execFile` rejection into a result: a non-zero exit is just a status; a kill, an output overflow or a
 * program that did not start also adds its reason to the error output.
 *
 * @param {string} program Program name, for the timeout message.
 * @param {unknown} error Rejection.
 * @throws {unknown} Anything that is not an `execFile` failure.
 * @returns {ProgramResultInterface} Exit status and output.
 */
function failedRun(program: string, error: unknown): ProgramResultInterface {
    if (!isExecFailure(error)) throw error;

    const output = { err: error.stderr ?? "", out: error.stdout ?? "" };

    if (typeof error.code === "number" && error.killed !== true) return { ...output, status: error.code };

    const failure = error.killed === true ? `${program} ETIMEDOUT` : error.message;

    return { ...output, err: `${output.err}\n[odg-team] ${failure}`, status: 1 };
}

/**
 * Runs a program and captures its output.
 *
 * @param {string} program Program name (from PATH) or path.
 * @param {string[]} programArguments Arguments, passed without a shell.
 * @param {ProgramOptionsInterface} options Folder, extra environment and timeout.
 * @returns {Promise<ProgramResultInterface>} Exit status (1 when killed or not started) and output.
 */
async function runProgram(
    program: string,
    programArguments: string[],
    options: ProgramOptionsInterface = {},
): Promise<ProgramResultInterface> {
    try {
        const result = await runFile(program, programArguments, {
            cwd: options.cwd,
            encoding: "utf8",
            env: childEnvironment(options.environment),
            maxBuffer: maxOutputBytes,
            timeout: options.timeout === undefined ? undefined : Math.max(options.timeout, 1),
        });

        return { err: result.stderr, out: result.stdout, status: 0 };
    } catch (error) {
        return failedRun(program, error);
    }
}

/**
 * Runs a program attached to this terminal (standard input, output and error inherited).
 *
 * @param {string} program Program name (from PATH) or path.
 * @param {string[]} programArguments Arguments, passed without a shell.
 * @throws {unknown} When the program fails to start for another reason than a missing or forbidden file.
 * @returns {Promise<number>} Its exit status, 1 when killed by a signal or not started.
 */
async function runAttached(program: string, programArguments: string[]): Promise<number> {
    const child = spawn(program, programArguments, { stdio: "inherit" });

    try {
        const [ code ] = await once(child, "close") as unknown[];

        return typeof code === "number" ? code : 1;
    } catch (error) {
        if (error instanceof Error && "code" in error && notStarted.has(String(error.code))) return 1;

        throw error;
    }
}

export type { ProgramResultInterface };

export { runAttached, runProgram };
