<h1 align="center">
    <a href="https://github.com/ODGodinho">
        <img
            src="https://raw.githubusercontent.com/ODGodinho/Stanley-TheTemplate/main/public/images/Stanley.jpg"
            alt="Stanley Imagem" width="500"
        />
    </a>
    <br />
    TsConfig files By Dragons Gamers
    <br />
</h1>

<h4 align="center">Using Stanley TheTemplate Stanley 📦!</h4>

<p align="center">

![Repository size](https://img.shields.io/github/repo-size/ODGodinho/tsconfig)

[![Made by ODGodinho](https://img.shields.io/badge/made%20by-ODGodinho-%2304D361)](https://www.linkedin.com/in/victor-alves-odgodinho/)

[![GitHub last commit](https://img.shields.io/github/last-commit/ODGodinho/tsconfig)](https://github.com/ODGodinho/tsconfig/commits/master)

[![License](https://img.shields.io/badge/license-MIT-brightgreen)](https://opensource.org/licenses/MIT)

[![Stargazers](https://img.shields.io/github/stars/ODGodinho/tsconfig?style=social)](https://github.com/ODGodinho/tsconfig/stargazers)

</p>

## Table of Contents

- [Info](#-info)
- [Libraries]($-libraries)
- [Dependencies]($-dependencies)
- [Install](#-install)
  - [Create TsConfig file](#create-tsconfig-file)
- [odg.json schema](#-odgjson-schema)

---

## 🎇 Info

- 🚀 Shared ODG configuration: typescript configuration files and the `odg.json` JSON Schema

## 🖥 Libraries

- [Node.js 26+](https://nodejs.org/?n=dragonsgamers) or [Bun](https://bun.sh)
- [Typescript](https://www.typescriptlang.org/?n=dragonsgamers)
- [Eslint](https://eslint.org/?n=dragonsgamers)
- [ODG-Linter-JS](https://github.com/ODGodinho/ODG-Linter-Js?n=dragonsgamers)

## 📁 Dependencies

- [Node.js](https://nodejs.org) 18 or later
- [Yarn](https://yarnpkg.com/) Optional/Recommended

## 🔽 Install

```powershell
yarn add @odg/tsconfig
```

### Create Tsconfig file

```json
{
    "compilerOptions": {
        "baseUrl": ".",
        "outDir": "./dist",
        "rootDirs": [
            ".",
            "./src"
        ],
        "typeRoots": [
            "./src/@types",
            "node_modules/@types"
        ]
    },
    "exclude": [ "node_modules/" ],
    "extends": "@odg/tsconfig/tsconfig.node.json",
    "include": [ "." ]
}
```

## 🧾 odg.json schema

`odg.schema.json` describes `odg.json`, an optional file versioned at a project's top level with what the whole team shares. Point your editor at it:

```json
{
    "$schema": "https://cdn.jsdelivr.net/npm/@odg/tsconfig/odg.schema.json",
    "command": {},
    "team": {
        "branch": "{{ card }}",
        "check": { "lint": "bun run lint", "test": "bun run test", "tsc": "bun run tsc:check" },
        "rules": []
    }
}
```

- `command`: reserved for `@odg/command`.
- `team`: read by the `odg-team` Claude Code plugin; see its `references/config.md`.
- Variables use the `{{ name }}` syntax of `Str.formatUnicorn` from `@odg/chemicalx`.
- Never put secrets, tokens or local paths in it: the file is versioned.

### Recommended Node TSConfig settings

<https://github.com/microsoft/TypeScript/wiki/Node-Target-Mapping>
