/*
 * Route: runs the odg skill's `scripts/route.sh` with the given arguments, after finding the skill through
 * `odg_skill`, then its fallback order (references/config.md). It lets a command pre-approve one fixed path.
 *
 * Usage: bun route.ts [--root <project>] [--json] <path>...   (run from the session root)
 * Exit: route.sh's own code (0 routed, 1 usage, 2 Routing map unreadable) · 3 no odg skill with route.sh.
 */
import path from "node:path";

import { TeamConfig } from "./lib/config.ts";
import { isPresent } from "./lib/files.ts";
import { runAttached } from "./lib/process.ts";

const exitNoSkill = 3;
const firstArgument = 2;

/**
 * Finds the skill and runs its route.sh, passing every argument through.
 *
 * @returns {Promise<number>} Exit code.
 */
async function main(): Promise<number> {
    const config = new TeamConfig(process.cwd());

    await config.load();

    const candidates = await config.odgSkillFolders();
    const skillDirectory = candidates.at(0);
    const script = skillDirectory === undefined ? undefined : path.join(skillDirectory, "scripts", "route.sh");

    if (script === undefined || !await isPresent(script)) {
        process.stderr.write("route: no odg skill with scripts/route.sh (`odg_skill` and its fallback order)\n");

        return exitNoSkill;
    }

    return runAttached("bash", [ script, ...process.argv.slice(firstArgument) ]);
}

process.exitCode = await main();
