<p align="center">
  <img src="docs/images/banner.svg" alt="LynxPrompt Action" width="900"/>
</p>

[![Release](https://img.shields.io/github/v/release/GeiserX/lynxprompt-action?style=flat-square)](https://github.com/GeiserX/lynxprompt-action/releases)
[![CI](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml/badge.svg)](https://github.com/GeiserX/lynxprompt-action/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/GeiserX/lynxprompt-action?style=flat-square)](LICENSE)
[![codecov](https://codecov.io/gh/GeiserX/lynxprompt-action/graph/badge.svg)](https://codecov.io/gh/GeiserX/lynxprompt-action)

# LynxPrompt Action

A GitHub Action to sync, validate, generate, and diff AI IDE configuration files with [LynxPrompt](https://lynxprompt.geiser.cloud) -- a self-hostable platform for managing the configs of [many AI coding tools](https://github.com/GeiserX/LynxPrompt/blob/main/docs/features.md).

Supported config files include `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/`, `.github/copilot-instructions.md`, `.windsurfrules`, `AIDER.md`, and more.

## Features

- **sync**: upload local AI config files as blueprints to LynxPrompt, e.g. on push to main.
- **validate**: check that AI config files are present and well-formed, and require chosen platforms, on pull requests.
- **generate**: pull blueprints from LynxPrompt and write them to the repo, optionally committing them, on a schedule.
- **diff**: compare local configs with cloud blueprints and post a drift report on the PR, optionally failing the check.
- Finds nested config files in monorepos and names each blueprint by its relative path.
- Custom glob patterns through the `files` input.
- Works with lynxprompt.geiser.cloud or a self-hosted instance through `api-url`.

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

## Support this project

**Disclosure.** The hosting links below are affiliate links: if you sign up through them, the maintainer earns a commission at no extra cost to you.

- [Hostinger VPS](https://www.hostinger.com/vps-hosting?REFERRALCODE=ZETQINFOOMAB): 20% off your first plan with the code `ZETQINFOOMAB`.
- [Railway](https://railway.com?referralCode=QfZlHJ): $20 of credit when you move to a paid plan.
- Every other offer is on the [referrals hub](https://geiserx.github.io/referrals/).

[CashPilot](https://github.com/GeiserX/CashPilot) is a self-hosted dashboard that runs passive-income apps on hardware you already have. What it earns depends on your country, ISP and hardware. Its sign-up links are referral links that also support these projects.

A star on [GitHub](https://github.com/GeiserX/lynxprompt-action) helps other people find the project. You can also back the work on [GitHub Sponsors](https://github.com/sponsors/geiserx), [Patreon](https://www.patreon.com/geiser) or [Buy Me a Coffee](https://www.buymeacoffee.com/geiser).

## License

[GPL-3.0-or-later](LICENSE)
