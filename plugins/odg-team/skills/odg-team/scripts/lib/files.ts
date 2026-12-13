/*
 * File access of the odg-team scripts. Every path here comes from the session root, the configuration or the
 * repositories (never from a hook's or a person's free text), so the non-literal path rule is waived once per
 * call, in this file only. Missing paths (ENOENT, ENOTDIR) read as nothing; any other error rejects.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const missingPath = new Set([ "ENOENT", "ENOTDIR" ]);

/**
 * Turns a missing-path error into nothing and rethrows any other.
 *
 * @param {unknown} error Rejection of a `fs/promises` call.
 * @throws {unknown} The error, when it is not a missing path.
 * @returns {undefined} Nothing, for a missing path.
 */
function missingAsUndefined(error: unknown): undefined {
    if (error instanceof Error && "code" in error && missingPath.has(String(error.code))) return;

    throw error;
}

/**
 * Tells whether a path exists.
 *
 * @param {string} file Path.
 * @returns {Promise<boolean>} True when it exists (a broken symbolic link does not).
 */
async function isPresent(file: string): Promise<boolean> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- path under the session root or a repository
    const found = await fs.stat(file).catch(missingAsUndefined);

    return found !== undefined;
}

/**
 * Reads a UTF-8 file.
 *
 * @param {string} file Path.
 * @returns {Promise<string>} Its content; rejects when it cannot be read.
 */
async function readText(file: string): Promise<string> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- path under the session root or a repository
    return fs.readFile(file, "utf8");
}

/**
 * Reads a UTF-8 file when it exists.
 *
 * @param {string} file Path.
 * @returns {Promise<string | undefined>} Its content, or nothing when it does not exist.
 */
async function readTextIfPresent(file: string): Promise<string | undefined> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- path under the session root or a repository
    return fs.readFile(file, "utf8").catch(missingAsUndefined);
}

/**
 * Writes a UTF-8 file, creating its folder.
 *
 * @param {string} file Path.
 * @param {string} content UTF-8 text to write.
 */
async function writeText(file: string, content: string): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- folder under the session root's .odg/
    await fs.mkdir(path.dirname(file), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- file under the session root's .odg/
    await fs.writeFile(file, content);
}

/**
 * Appends UTF-8 text to a file, creating the file and its folder.
 *
 * @param {string} file Path.
 * @param {string} content UTF-8 text to append.
 */
async function appendText(file: string, content: string): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- folder under the session root's .odg/
    await fs.mkdir(path.dirname(file), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- file under the session root's .odg/
    await fs.appendFile(file, content);
}

/**
 * Lists a folder.
 *
 * @param {string} folder Path.
 * @returns {Promise<string[]>} Entry names, or none when the folder does not exist.
 */
async function listFolder(folder: string): Promise<string[]> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- folder under the session root or repos_root
    return await fs.readdir(folder).catch(missingAsUndefined) ?? [];
}

/**
 * Creates an empty folder under the system's temporary folder.
 *
 * @param {string} prefix Name prefix.
 * @returns {Promise<string>} Its real path (symbolic links resolved).
 */
async function temporaryFolder(prefix: string): Promise<string> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- under os.tmpdir(), the prefix is a constant
    return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
}

/**
 * Removes a file or a folder with its content, if present.
 *
 * @param {string} target Path.
 */
async function remove(target: string): Promise<void> {
    await fs.rm(target, { force: true, recursive: true });
}

/**
 * Creates a symbolic link.
 *
 * @param {string} target What the link points to.
 * @param {string} link Path of the link.
 */
async function symlink(target: string, link: string): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a repository's node_modules, into a temp copy
    await fs.symlink(target, link);
}

/**
 * Copies a file, creating the destination's folder.
 *
 * @param {string} source Path of the file.
 * @param {string} destination Path of the copy.
 */
async function copyFile(source: string, destination: string): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a folder inside a temp copy of a repository
    await fs.mkdir(path.dirname(destination), { recursive: true });

    await fs.copyFile(source, destination);
}

export {
    appendText,
    copyFile,
    isPresent,
    listFolder,
    missingAsUndefined,
    readText,
    readTextIfPresent,
    remove,
    symlink,
    temporaryFolder,
    writeText,
};
