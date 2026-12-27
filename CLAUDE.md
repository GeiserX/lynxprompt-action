# CLAUDE.md — LynxPrompt Action

## Overview
A GitHub Action that checks the files that coding agents read in a repository, and compares the linked ones with a LynxPrompt server. It only reads. Sending is the work of a person with `lynxp push`.

## Files
- `action.yml`: two inputs, `server` and `token`
- `index.js`: the whole action, plain JavaScript without a build. It reads the inputs, decides whether the token may be used, and shows the result
- `node_modules/lynxprompt/`: the client (`lynxprompt/client`). All rules and requests are in there. Never edit it. Git has only the files of the package that the action needs, unmodified. `.gitignore` lists them. CI does not see a file that is not in that list, so add it there when the client needs a new one
- `test/action.test.js`: runs `index.js` as a process against a stand-in server
- `test/real-server.ts`: starts the real server of version 5 for the job `server` of CI, which uses the action with `uses: ./`

## Commands
```bash
npm test
```
It needs Node 24 and no install. The job `server` of CI runs the action against the real server.

## Update the client
```bash
npm install --save-exact --ignore-scripts lynxprompt@<version>
git add package.json package-lock.json node_modules
```
CI fails when the committed files are not the ones that `package-lock.json` names. A pull request of Dependabot changes `package.json` and the lockfile, but not `node_modules`. Run `npm ci --ignore-scripts` on its branch and commit `node_modules`.

## Rules
- The token goes to the server that the workflow names and nowhere else. No default for `server`.
- The token is used only on the events in `isTrusted`.
- Every foreign text goes through `line` of the client, and then through `say` or `annotate`. Never write to the log or the summary in another way.
- If the client lacks something, add it there and not here.
- A broken file fails the job. A difference is a notice. An outage of the server is a warning.
- The inputs, exit codes and messages are what users rely on. Change the README together with them.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:6cd5cc61 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/SYNC_CONCEPTS.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

## Where the tracker syncs

This repo is public, so its tracker syncs only to the private remote named by `sync.remote` in `.beads/config.yaml`. The block above says sync uses "your git remote". Here that never means this GitHub repo. Don't add it as a Dolt remote and don't push `refs/dolt/*` to it.
