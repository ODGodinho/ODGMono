/*
 * What counts as a test file for the QA agent: the files it may write (agent-guard.ts) and the files of the card's
 * change copied over the merge-base before its tests run there (qa-base.ts).
 */
import path from "node:path";

const testName = /\.(?:spec|test)\.[cm]?[jt]sx?$/u;
const runnerNames = new Set([ "jest", "playwright", "vitest" ]);
const runnerRoles = new Set([ "config", "setup", "workspace" ]);
const runnerParts = 2;
const scriptExtensions = new Set([ ".cjs", ".cts", ".js", ".mjs", ".mts", ".ts" ]);

/**
 * Tells whether a file is a test runner's config or setup: `vitest.config.ts`, `vitest.config.browser.mts`,
 * `playwright.config.js`.
 *
 * @param {string} name The file's base name, without its folder.
 * @returns {boolean} True for a runner config or setup.
 */
function isRunnerFile(name: string): boolean {
    const [ runner = "", role = "" ] = name.split(".", runnerParts);

    return runnerNames.has(runner) && runnerRoles.has(role) && scriptExtensions.has(path.extname(name));
}

/**
 * Tells whether a path is a test: outside any `src` folder, a `*.test.*` or `*.spec.*` file, a file under a `tests`
 * folder, or a test runner's config or setup.
 *
 * @param {string} file Absolute path, or relative to the repository's top level.
 * @returns {boolean} True for a test path; false for production code, package.json and lockfiles.
 */
function isTestPath(file: string): boolean {
    const folders = new Set(path.dirname(path.normalize(file)).split(path.sep));
    const name = path.basename(file);

    const isTest = testName.test(name) || folders.has("tests") || isRunnerFile(name);

    return isTest && !folders.has("src");
}

export { isTestPath };
