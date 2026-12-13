import odgLinter from "@odg/eslint-config";

export default [
    ...odgLinter,
    {

        /*
         * The eval texts are what the evals check, word for word; JSON allows neither a string split across
         * lines nor a line-level eslint-disable, so the line length rule cannot be met there.
         */
        files: [ "skills/odg/evals/*.json" ],
        rules: {
            "@stylistic/max-len": "off",
        },
    },
];
