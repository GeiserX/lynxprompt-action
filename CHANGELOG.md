# Changelog

Older versions are on the [releases page](https://github.com/GeiserX/lynxprompt-action/releases).

## 2.0.0 - 2026-12-27

The steps are in [UPGRADING.md](UPGRADING.md#upgrade-from-1x).

- **Breaking:** the action only checks. The modes `sync`, `generate`, `validate` and `diff` are gone, with all their inputs and outputs. To send a change, run `lynxp push` on your machine.
- **Breaking:** it needs a LynxPrompt server of version 5, and `server` has no default.
- It checks skills, instructions, agents, MCP configurations and the tracking file with the rules that `lynxp` and the server use.
- It compares linked files with the server and shows differences as notices. Public items need no token.
- It does not use the token when the files can come from a fork.
- It runs one readable file without a build, and the npm client that it uses is committed unmodified.
