import { describe, it, expect } from 'vitest';
import { cleanRepositoryPath, commandReason } from '../../src/utils/repositoryPath';

// The same cases LynxPrompt tests for packages/shared/src/repository-path.ts
describe('cleanRepositoryPath', () => {
  it('keeps relative paths, with / separators', () => {
    expect(cleanRepositoryPath(' packages\\core\\AGENTS.md ')).toBe('packages/core/AGENTS.md');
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
    './',
    '',
    null,
  ])('refuses %j', (p) => {
    expect(cleanRepositoryPath(p)).toBeNull();
  });
});

describe('commandReason', () => {
  it.each([
    ['.mcp.json', '{}'],
    ['.claude/settings.json', '{}'],
    ['.claude/agents/x.md', '---\n"hooks": {Stop: []}\n---\nText'],
    ['.claude/agents/x.md', '---\n"\\x68ooks": {Stop: []}\n---\nText'],
    ['.claude/agents/x.md', '---\n? hooks\n: {Stop: []}\n---\nText'],
    ['.claude/commands/x.md', 'Status: !`git status`'],
    ['.gemini/commands/x.toml', 'prompt = "!{ls}"'],
  ])('gives a reason for %s holding %j', (file, content) => {
    expect(commandReason(file, content)).not.toBeNull();
  });

  it.each([
    ['AGENTS.md', 'hooks: are described here. Run !`ls`'],
    ['.windsurfrules', 'Use tabs.'],
    ['.cursor/rules/a.mdc', '---\nglobs: *.ts\ndescription: "say \\"hi\\": now"\n---\nUse tabs.'],
    ['.gemini/commands/x.toml', 'prompt = "Say hi"'],
  ])('gives none for %s holding %j', (file, content) => {
    expect(commandReason(file, content)).toBeNull();
  });
});
