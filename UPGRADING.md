# Upgrading

## Upgrade from 1.x

Version 2 does one thing: it checks. It needs a LynxPrompt server of version 5, or no server at all. Workflows with `@v1` or a commit of 1.x keep the old code. A server of version 5 refuses the requests of that code and says what to do.

1. On your machine, run `npx lynxprompt@5 login`. For a server of your own, add `--server <address>`. Then link the files of the repository to their items on the server:
   - If the repository has a `.lynxprompt/blueprints.yml`, run `npx lynxprompt@5 pull`. It moves the links of version 4 to `.lynxprompt/items.json`, and names each file that needs a decision from you. Delete `blueprints.yml` only when no file in it still waits for you.
   - If `mode: sync` sent your files, they are on the server, but they have no link. Run `npx lynxprompt@5 push <file> --item <id>` for each one. The id is the last part of the address of the item's page. Without `--item`, the command can save the file a second time.
   - For a file that is not on the server yet, run `npx lynxprompt@5 push <file>`.

   Then commit `.lynxprompt/items.json` and every file that `pull` changed. `git status` shows them. Without a server, you can skip this step and the next one.
2. Make a new token that can only read, and save it as the secret of the repository.
3. Change the workflow as below, and set `permissions` to `contents: read`. The action no longer writes comments or commits.

| 1.x | 2.0 |
|---|---|
| `mode: validate` | No input. The action always checks |
| `mode: diff` | `server`, and `token` for private items. Differences are notices and not a comment. Only linked files are compared |
| `mode: sync` | Run `lynxp push` on your machine, and commit `.lynxprompt/items.json` with the change |
| `mode: generate` | Run `lynxp pull <address>` on your machine, with the address of the item or the collection. Commit the files and `.lynxprompt/items.json`. Later, `lynxp pull` without an address is enough |
| `api-url` | `server`. It has no default any more, and it needs `https://`, also in a private network |
| `files` | Gone. The action looks at the places that it knows, for example `AGENTS.md` in any folder whose name does not start with a dot. It no longer looks at `AIDER.md` |
| `platforms` | Gone. To require a file, test for it in a step of your own |
| `fail-on-drift` | Gone. A difference never fails this action. If your branch rules need that, add the step [below](#fail-on-a-difference) |
| `visibility`, `team-id`, `commit-changes`, `allow-commands`, `github-token` | Gone |
| All outputs | Gone. A step that fails is the result |

```yaml
# 1.x
- uses: GeiserX/lynxprompt-action@v1
  with:
    mode: diff
    token: ${{ secrets.LYNXPROMPT_TOKEN }}

# 2.0
- uses: GeiserX/lynxprompt-action@<commit> # v2.0.0
  with:
    server: https://lynxprompt.com
    token: ${{ secrets.LYNXPROMPT_TOKEN }}
```

### Fail on a difference

`lynxp status` exits with 1 when a linked file differs from the server, and with 2 when it cannot compare. So this step stops the merge in both cases:

```yaml
- run: npx --yes lynxprompt@5 status
  env:
    LYNXPROMPT_API_URL: https://lynxprompt.com
    LYNXPROMPT_TOKEN: ${{ secrets.LYNXPROMPT_TOKEN }}
```

With the event `pull_request`, GitHub gives no secrets to pull requests of forks. For them, private items count as a difference.

**Never run this step on files of a fork when the job has the token.** With `pull_request_target` or `workflow_run`, a job has the secrets also for a fork. If it checks out the files of the fork, an `.npmrc` in them can make `npx` run other code, and that code gets the token. The action itself does not use the token for these events, but this step has no such check.

The step sees only files that have a link. When a change adds a file without a link, the step passes. If a file must have a link, test for that too:

```yaml
- run: jq -e 'any(.items[].targets[]; . == "AGENTS.md")' .lynxprompt/items.json
```
