import { describe, it, expect } from 'vitest';
import { cleanRepositoryPath, fileKind } from '../../src/utils/repositoryPath';

describe('cleanRepositoryPath', () => {
  it('keeps relative paths, with / separators', () => {
    expect(cleanRepositoryPath('packages\\core\\AGENTS.md')).toBe('packages/core/AGENTS.md');
    expect(cleanRepositoryPath(' packages/AGENTS.md')).toBe(' packages/AGENTS.md');
    expect(cleanRepositoryPath('./a//b/../AGENTS.md')).toBe('a/AGENTS.md');
    expect(cleanRepositoryPath('..notes/AGENTS.md')).toBe('..notes/AGENTS.md');
  });

  it.each([
    'a\\..\\..\\AGENTS.md',
    'a/.. /.. /AGENTS.md',
    '/etc/AGENTS.md',
    'C:\\AGENTS.md',
    'a\nb.md',
    '.git./config',
    'git~1/config',
    '.g\u200cit/config',
    '.GitHub/Workflows/ci.md',
    'a/.git/config',
    'sub/.GIT/hooks/x',
    'packages/x/.github/workflows/ci.yml',
    'packages/x/.github/workflows /ci.yml',
    '.claude/commands./AGENTS.md',
    'docs /AGENTS.md',
    'AGENTS.md.',
    'AGENTS.md ',
    'a/..:x/AGENTS.md',
    'a/../C:/AGENTS.md',
    './',
    '',
    null,
  ])('refuses %j', (p) => {
    expect(cleanRepositoryPath(p)).toBeNull();
  });
});

describe('fileKind', () => {
  it.each([
    'AGENTS.md', 'packages/api/CLAUDE.md', 'agents/AGENTS.md', '.windsurfrules', 'llms.txt', 'docs/llms-full.txt',
    '.github/copilot-instructions.md', 'apps/web/.github/copilot-instructions.md', '.claude/CLAUDE.md',
    '.cursor/rules/a.mdc', 'apps/web/.cursor/rules/hooks/a.mdc', '.clinerules', '.clinerules/a.md',
    '.github/instructions/ts.instructions.md', '.openhands/microagents/repo.md',
    '.devcontainer/AGENTS.md', 'apps/web/.config/tool/CLAUDE.md',
  ])('takes %s as instructions', (file) => expect(fileKind(file)).toBe('instructions'));

  it.each([
    '.claude/commands/x.md', '.claude/commands/git/AGENTS.md', '.claude/skills/x/SKILL.md', 'apps/web/.claude/agents/x.md',
    '.github/prompts/x.prompt.md', '.github/agents/x.agent.md', '.gemini/commands/x.toml', '.codex/agents/x.toml',
    '.clinerules/workflows/x.md', '.devin/workflows/x.md', '.factory/droids/x.md', '.config/.claude/commands/x.md',
  ])('takes %s as a command', (file) => expect(fileKind(file)).toBe('command'));

  it.each([
    '.mcp.json', '.claude/settings.json', '.codex/config.toml', '.aider.conf.yml', '.vscode/tasks.json', '.husky/pre-commit',
    '.husky/AGENTS.md', '.claude/AGENTS.md', '.claude/hooks/x.md', '.clinerules/hooks/x.md', '.cursor/hooks.json',
    '.claude/skills/x/run.sh', '.claude/skills/x/notes.md', '.cursor/rules/run.sh', '.cursor/rules/.claude/commands/x.md',
    '.opencode/plugins/x.ts', 'CMakeLists.txt', 'requirements.txt', 'notes.txt', 'README.md', 'package.json',
    '.newtool/commands/AGENTS.md', '.newtool/x/Hooks/AGENTS.md', '.devcontainer/README.md', '.devcontainer/setup.sh',
    '.claude/.config/AGENTS.md', '.vscode/AGENTS.md',
  ])('takes %s as neither', (file) => expect(fileKind(file)).toBeNull());
});
