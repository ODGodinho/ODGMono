module.exports = {
    "*": () => "turbo run lint:fix --continue",
    "{.claude-plugin,plugins}/**": "odg-lint --fix",
};
