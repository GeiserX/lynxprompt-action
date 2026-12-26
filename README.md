<p align="center">
  <img src="docs/images/banner.svg" alt="LynxPrompt Action" width="900"/>
</p>

[![Release](https://img.shields.io/github/v/release/GeiserX/lynxprompt-action?style=flat-square)](https://github.com/GeiserX/lynxprompt-action/releases)
[![CI](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml/badge.svg)](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/GeiserX/lynxprompt-action?style=flat-square)](LICENSE)

# LynxPrompt Action

This action checks the files that coding agents read in your repository: skills, instructions such as `AGENTS.md`, definitions of agents, and MCP configurations. It can also compare them with a [LynxPrompt](https://github.com/GeiserX/LynxPrompt) server, which stores such files and their versions.

- A broken file fails the job, for example a skill without a name, or a `.lynxprompt/items.json` that cannot be read.
- A linked file that you edited, or a newer version on the server, is a notice with the command to run. A notice does not fail the job.

The action only reads. To send a change to the server, run `npx lynxprompt@5 push` on your machine.

Version 2 works without a server, or with a server of version 5. If you use 1.x, read [UPGRADING.md](UPGRADING.md). `@v1` keeps its old code.

## Check the files

```yaml
name: Agent files
on: pull_request

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: GeiserX/lynxprompt-action@<commit> # v2.0.0
```

Put the commit of the [release](https://github.com/GeiserX/lynxprompt-action/releases) in place of `<commit>`. A tag can move, and a commit cannot.

This needs no account and sends no request.

## Compare them with a server

The action compares only linked files. A link says which item on the server a file belongs to, and `.lynxprompt/items.json` holds the links. To link a file, run these commands in the repository on your machine:

```bash
npx lynxprompt@5 login
npx lynxprompt@5 push AGENTS.md
```

For a server of your own, add `--server <address>` to `login`. Then commit `.lynxprompt/items.json`. When you push a later change, commit it again together with that change. The messages of the action call this program by its short name, `lynxp`.

Now add the server to the step:

```yaml
      - uses: GeiserX/lynxprompt-action@<commit> # v2.0.0
        with:
          server: https://lynxprompt.com
          token: ${{ secrets.LYNXPROMPT_TOKEN }}
```

Public items need no token. For private ones, make a token in the settings of your LynxPrompt account. Let it only read, and only the collection that this repository uses. Save it as the repository secret `LYNXPROMPT_TOKEN`. A token expires. Then each run that uses it fails until you save a new one.

## Inputs, outputs and exit codes

| Input | Needed | Meaning |
|---|---|---|
| `server` | no | The server to compare with. Without it, the action checks only the files |
| `token` | no | A read token of that server, for private items. It needs `server` |

There are no outputs. The log, the annotations and the job summary show the result.

| Exit code | Meaning |
|---|---|
| 0 | No file is broken. There can be notices |
| 1 | A file is broken, there was nothing to check, an input is wrong, or the comparison failed for a reason that is not an outage |

An outage means that the server cannot be reached, is too busy, or has an error of its own. You get a warning, and that alone does not fail the job.

## Token and security

- It sends the token only to the `server` in your workflow. It never takes a server from a file of the repository, from the environment or from a default.
- It uses the token on `push`, `schedule`, `workflow_dispatch`, `merge_group`, and on `pull_request` from a branch of the same repository. On every other event, and for a fork, it compares only public items. If it got a token there, a warning says that the token is not used.
- The address has to start with `https://`. Plain `http://` works only for the runner itself.
- It installs nothing when it runs. The client is part of this repository, and CI compares it with the npm package [`lynxprompt`](https://www.npmjs.com/package/lynxprompt).

The names of linked items do not appear in the log, but their paths and version numbers do. In a public repository, everyone can read that log.

## Useful tools & discounts

More from the same author:

- **[CashPilot](https://github.com/GeiserX/CashPilot)** — another project by the same author: a self-hosted dashboard that puts idle homelab hardware to work.
- More tools and discounts across GeiserX projects: **[geiserx.github.io/referrals](https://geiserx.github.io/referrals/)**.

<sub>Some links above may be affiliate links — if you use them, the author may earn a small commission at no extra cost to you, which helps keep this project maintained. Direct support: [GitHub Sponsors](https://github.com/sponsors/geiserx) · [Buy Me a Coffee](https://www.buymeacoffee.com/geiser).</sub>

## License

[GPL-3.0-or-later](LICENSE). The client in `node_modules/lynxprompt` is [AGPL-3.0-or-later](node_modules/lynxprompt/LICENSE).
