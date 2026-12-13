import { InvalidArgumentError, Option } from "commander";

/**
 * Reads the value given to `--register`.
 *
 * @param {string} value Text after `--register=`.
 * @throws {InvalidArgumentError} When the value is neither `true` nor `false`.
 * @returns {boolean} Whether registration runs.
 */
function isRegisterEnabled(value: string): boolean {
    if (value === "true") return true;
    if (value === "false") return false;

    throw new InvalidArgumentError("expected true or false.");
}

/**
 * Builds the `--register` option of a make command: on by default; `--register=false` turns the post-scaffold
 * registration off.
 *
 * @param {string} description Help text.
 * @returns {Option} `--register [enabled]`.
 */
function registerOption(description: string): Option {
    return new Option("--register [enabled]", description).default(true).preset("true").argParser(isRegisterEnabled);
}

/**
 * Builds the negation of `--register`, for scripts that use the usual Commander form.
 *
 * @returns {Option} The flag that turns registration off.
 */
function noRegisterOption(): Option {
    return new Option("--no-register", "Skip the post-scaffold registration");
}

export { noRegisterOption, registerOption };
