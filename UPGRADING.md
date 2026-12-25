# Upgrading

## Upgrade from 1.x

Version 2 does one thing: it checks. It needs a LynxPrompt server of version 5, or no server at all. Workflows with `@v1` or a commit of 1.x keep the old code. A server of version 5 refuses the requests of that code and says what to do.

1. On your machine, run `npx lynxprompt@5 pull` in the repository. It moves the links of version 4 to `.lynxprompt/items.json`. Commit that file, and delete `.lynxprompt/blueprints.yml`. If the repository has no links yet, run `npx lynxprompt@5 push <file>` for each file that you want to keep on the server.
2. Make a new token that can only read, and save it as the secret of the repository.
3. Change the workflow as below, and set `permissions` to `contents: read`. The action no longer writes comments or commits.

| 1.x | 2.0 |
|---|---|
| `mode: validate` | No input. The action always checks |
| `mode: diff` | `server`, and `token` for private items. Differences are notices and not a comment |
| `mode: sync` | Run `lynxp push` on your machine, and commit `.lynxprompt/items.json` with the change |
| `mode: generate` | Run `lynxp pull` on your machine, and commit the result |
| `api-url` | `server`. It has no default any more |
| `files` | Gone. The action looks at every place that an agent reads |
| `platforms` | Gone. To require a file, test for it in a step of your own |
| `fail-on-drift` | Gone. A difference never fails the job |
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
