import { Command } from "commander";
import { describe, expect, test } from "vitest";

import { noRegisterOption, registerOption } from "#app/Options/register-option";

/**
 * Parses a make command line with the `--register` options.
 *
 * @param {string[]} flags Flags after the page name.
 * @returns {unknown} The `register` option value.
 */
function parseRegister(flags: string[]): unknown {
    const command = new Command()
        .exitOverride()
        .configureOutput({ writeErr: () => undefined })
        .argument("<pageName>")
        .addOption(registerOption("Enable post-scaffold registration"))
        .addOption(noRegisterOption())
        .action(() => undefined);

    command.parse([ "node", "odg", "Search", ...flags ]);

    return command.opts().register;
}

describe("--register", () => {
    test.each([
        { flags: [], isRegistered: true },
        { flags: [ "--register" ], isRegistered: true },
        { flags: [ "--register=true" ], isRegistered: true },
        { flags: [ "--register=false" ], isRegistered: false },
        { flags: [ "--no-register" ], isRegistered: false },
    ])("$flags → $isRegistered", ({ flags, isRegistered }) => {
        expect(parseRegister(flags)).toBe(isRegistered);
    });

    test("refuses a value that is not true or false", () => {
        expect(() => parseRegister([ "--register=no" ])).toThrow("expected true or false");
    });
});
