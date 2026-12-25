<p align="center">
  <img src="docs/images/banner.svg" alt="LynxPrompt Action" width="900"/>
</p>

[![Release](https://img.shields.io/github/v/release/GeiserX/lynxprompt-action?style=flat-square)](https://github.com/GeiserX/lynxprompt-action/releases)
[![CI](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml/badge.svg)](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/GeiserX/lynxprompt-action?style=flat-square)](LICENSE)
[![codecov](https://codecov.io/gh/GeiserX/lynxprompt-action/graph/badge.svg)](https://codecov.io/gh/GeiserX/lynxprompt-action)

# LynxPrompt Action

A GitHub Action to sync, validate, generate, and diff AI IDE configuration files with [LynxPrompt](https://lynxprompt.com) -- a self-hostable platform for managing the configs of [many AI coding tools](https://github.com/GeiserX/LynxPrompt/blob/main/docs/features.md).

Supported config files include `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/`, `.github/copilot-instructions.md`, `.windsurfrules`, `AIDER.md`, and more.

## Features

- **sync**: upload local AI config files as blueprints to LynxPrompt, e.g. on push to main.
- **validate**: check that AI config files are present and well-formed, and require chosen platforms, on pull requests.
- **generate**: pull blueprints from LynxPrompt and write them to the repo, optionally committing them, on a schedule. It writes instruction files, and with `allow-commands` also commands, skills and agents.
- **diff**: compare local configs with cloud blueprints and post a drift report on the PR, optionally failing the check.
- Finds nested config files in monorepos and names each blueprint by its relative path.
- Custom glob patterns through the `files` input.
- Works with lynxprompt.com or a self-hosted instance through `api-url`.

## Quick start

Create an API token in LynxPrompt (format: `lp_<64_hex_chars>`), save it as the repository secret `LYNXPROMPT_TOKEN`, and add:

```yaml
- uses: GeiserX/lynxprompt-action@v1
  with:
    mode: sync
    token: ${{ secrets.LYNXPROMPT_TOKEN }}
```

The other modes (validate on pull requests, generate on a schedule, diff with a drift report) are in [Usage](docs/usage.md).

## Documentation

- [Configuration](docs/configuration.md): inputs, default file patterns, outputs, supported platforms
- [Usage](docs/usage.md): a full workflow per mode, monorepos, custom file patterns, permissions, self-hosted LynxPrompt
- [Development](docs/development.md): building the bundle in `dist/index.js`

## Related projects

[LynxPrompt](https://github.com/GeiserX/LynxPrompt), [lynxprompt-vscode](https://github.com/GeiserX/lynxprompt-vscode), [lynxprompt-mcp](https://github.com/GeiserX/lynxprompt-mcp), [homebrew-lynxprompt](https://github.com/GeiserX/homebrew-lynxprompt).

## Useful tools & discounts

More from the same author:

- **[CashPilot](https://github.com/GeiserX/CashPilot)** — another project by the same author: a self-hosted dashboard that puts idle homelab hardware to work.
- More tools and discounts across GeiserX projects: **[geiserx.github.io/referrals](https://geiserx.github.io/referrals/)**.

<sub>Some links above may be affiliate links — if you use them, the author may earn a small commission at no extra cost to you, which helps keep this project maintained. Direct support: [GitHub Sponsors](https://github.com/sponsors/geiserx) · [Buy Me a Coffee](https://www.buymeacoffee.com/geiser).</sub>

## License

[GPL-3.0-or-later](LICENSE)
