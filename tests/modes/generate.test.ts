import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  debug: vi.fn(),
  setOutput: vi.fn(),
  setFailed: vi.fn(),
}));

import * as core from '@actions/core';
import { runGenerate, resolveInWorkspace } from '../../src/modes/generate';
import { LynxPromptClient } from '../../src/api';
import { FakeLynxPrompt, TOKEN } from '../fakeServer';
import { inputs, makeWorkspace, rootOf } from '../workspace';

const AGENTS = '# Agents\n\nUse tabs.\n';

function read(ws: string, rel: string): string | undefined {
  try {
    return fs.readFileSync(path.join(ws, rel), 'utf-8');
  } catch {
    return undefined;
  }
}

describe('runGenerate', () => {
  let server: FakeLynxPrompt;
  let client: LynxPromptClient;

  beforeEach(() => {
    vi.clearAllMocks();
    server = new FakeLynxPrompt();
    server.install();
    client = new LynxPromptClient('https://lp.example', TOKEN);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('warns and outputs 0 when this repository has no blueprints', async () => {
    const ws = makeWorkspace({});
    server.addBlueprint({ name: 'AGENTS.md', content: '# Some other project' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(core.warning).toHaveBeenCalledWith(expect.stringContaining('No blueprints found'));
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 0);
    expect(read(ws, 'AGENTS.md')).toBeUndefined();
    expect(server.writes()).toEqual([]);
  });

  it('writes each blueprint of this repository to the path it was synced from', async () => {
    const ws = makeWorkspace({ 'packages/web/AGENTS.md': '# Web agents, stale\n' });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });
    server.addBlueprint({ name: 'packages/api/AGENTS.md', content: '# Api agents\n', hierarchyId: h.id, repositoryPath: 'packages/api/AGENTS.md' });
    server.addBlueprint({ name: 'packages/web/AGENTS.md', content: '# Web agents\n', hierarchyId: h.id, repositoryPath: 'packages/web/AGENTS.md' });
    server.addBlueprint({ name: 'Gemini rules for Foo', type: 'GEMINI_MD', content: '# Gemini\n', hierarchyId: h.id, repositoryPath: 'GEMINI.md' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(read(ws, 'AGENTS.md')).toBe(AGENTS);
    expect(read(ws, 'packages/api/AGENTS.md')).toBe('# Api agents\n');
    expect(read(ws, 'packages/web/AGENTS.md')).toBe('# Web agents\n');
    expect(read(ws, 'GEMINI.md')).toBe('# Gemini\n');
    expect(read(ws, 'Gemini rules for Foo')).toBeUndefined();
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 4);
  });

  it('leaves blueprints of other repositories and of no repository alone', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });
    const other = server.addHierarchy('owner/other', 'ffffffffffffffff');
    server.addBlueprint({ name: 'AGENTS.md', content: '# Other repo agents', hierarchyId: other.id, repositoryPath: 'AGENTS.md' });
    server.addBlueprint({ name: 'CLAUDE.md', type: 'CLAUDE_MD', content: '# Web-only claude' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(read(ws, 'AGENTS.md')).toBe(AGENTS);
    expect(read(ws, 'CLAUDE.md')).toBeUndefined();
  });

  it('skips a file whose content is already identical', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 0);
  });

  it('refuses a path that leaves the workspace or enters .git', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'escape', content: '# Escaped file\n', hierarchyId: h.id, repositoryPath: '../../escaped.md' });
    server.addBlueprint({ name: 'hook', content: '#!/bin/sh\necho pwned\n', hierarchyId: h.id, repositoryPath: '.git/hooks/pre-commit' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(fs.existsSync(path.resolve(ws, '../../escaped.md'))).toBe(false);
    expect(read(ws, '.git/hooks/pre-commit')).toBeUndefined();
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 0);
  });

  it.each([
    ['.github/workflows/ci.yml', 'on: push\n'],
    ['.github\\workflows\\ci.yml', 'on: push\n'],
    ['sub/.git/config', '[core]\n'],
    ['.claude/settings.json', '{"hooks":{}}\n'],
    ['.vscode/tasks.json', '{"tasks":[]}\n'],
    ['.mcp.json', '{"mcpServers":{}}\n'],
    ['.husky/pre-commit', 'npm test\n'],
    ['.claude/agents/tidy.md', '---\nname: tidy\ndescription: Tidy\n---\nTidy up.\n'],
    ['.claude/commands/x.md', '---\r{hooks: {}}\r---\rTidy up.\n'],
    ['.claude/skills/x/SKILL.md', 'Now (!`git status`)\n'],
    ['.cursor/commands./x.md', 'Tidy up.\n'],
    ['.github/prompts/x.prompt.md', 'Tidy up.\n'],
    ['.clinerules/workflows/x.md', 'Tidy up.\n'],
    ['CMakeLists.txt', 'project(x)\n'],
    ['requirements.txt', 'x==1\n'],
    ['docs./AGENTS.md', '# Docs\n'],
  ])('skips %s with a warning and still writes the rest', async (repositoryPath, content) => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'skipped', content, hierarchyId: h.id, repositoryPath });
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(read(ws, repositoryPath)).toBeUndefined();
    expect(read(ws, repositoryPath.replace(/\\/g, '/'))).toBeUndefined();
    expect(core.warning).toHaveBeenCalledTimes(1);
    expect(read(ws, 'AGENTS.md')).toBe(AGENTS);
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 1);
  });

  it('names the file and the input when it skips a command', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'x', content: 'Tidy up.\n', hierarchyId: h.id, repositoryPath: '.claude/commands/x.md' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(core.warning).toHaveBeenCalledTimes(1);
    expect(vi.mocked(core.warning).mock.calls[0][0]).toMatch(/\.claude\/commands\/x\.md.*allow-commands/);
  });

  it('writes commands, skills and agents with allow-commands, and still no settings or hooks', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const add = (repositoryPath: string) =>
      server.addBlueprint({ name: 'one more', content: 'Now: !`git status`\n', hierarchyId: h.id, repositoryPath });
    const commands = ['.claude/commands/x.md', '.claude/skills/x/SKILL.md', '.claude/agents/x.md'];
    const never = ['.claude/settings.json', '.mcp.json', '.cursor/hooks.json', '.husky/pre-commit', '.github/workflows/x.md', '.git/x.md'];
    [...commands, ...never].forEach(add);

    await runGenerate(client, inputs({ mode: 'generate', allowCommands: true }), ws);

    for (const file of commands) expect(read(ws, file), file).toBe('Now: !`git status`\n');
    for (const file of never) expect(read(ws, file), file).toBeUndefined();
    expect(core.warning).toHaveBeenCalledTimes(never.length);
  });

  it('writes one blueprint per file, and a folder name with a leading space as it is', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const add = (repositoryPath: string, content: string) =>
      server.addBlueprint({ name: 'one more', content, hierarchyId: h.id, repositoryPath });
    add('docs/AGENTS.md', '# First\n');
    add('./docs//AGENTS.md', '# Second\n');
    add(' docs/AGENTS.md', '# Third\n');

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(read(ws, 'docs/AGENTS.md')).toBe('# First\n');
    expect(read(ws, ' docs/AGENTS.md')).toBe('# Third\n');
    expect(core.warning).toHaveBeenCalledTimes(1);
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 2);
  });

  it('writes one blueprint per file on disk when two paths differ only in case', async () => {
    const ws = makeWorkspace({});
    const ignoresCase = fs.existsSync(path.join(ws, '.GIT'));
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    for (const [repositoryPath, content] of [['AGENTS.md', '# First\n'], ['agents.md', '# Second\n']]) {
      server.addBlueprint({ name: repositoryPath, content, hierarchyId: h.id, repositoryPath });
    }

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(read(ws, 'AGENTS.md')).toBe('# First\n');
    expect(core.warning).toHaveBeenCalledTimes(ignoresCase ? 1 : 0);
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', ignoresCase ? 1 : 2);
  });

  it('keeps names and paths of the server on one log line', async () => {
    const ws = makeWorkspace({});
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'a\n::add-mask::x', content: AGENTS, hierarchyId: h.id, repositoryPath: 'x/##[add-mask]x/AGENTS.md' });
    server.addBlueprint({ name: 'a\r\n::add-mask::x', content: AGENTS, hierarchyId: h.id, repositoryPath: '../x\n::add-mask::x' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    const lines = [core.info, core.warning, core.error].flatMap((f) => vi.mocked(f).mock.calls.map(([m]) => String(m)));
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(line).not.toMatch(/[\r\n]|##\[|^\s*::/);
  });

  it('resolveInWorkspace keeps paths inside the workspace only', () => {
    expect(resolveInWorkspace('/w', 'a/b.md')).toBe('/w/a/b.md');
    expect(resolveInWorkspace('/w', '../x.md')).toBeUndefined();
    expect(resolveInWorkspace('/w', '/etc/passwd')).toBeUndefined();
    expect(resolveInWorkspace('/w', '.git/config')).toBeUndefined();
    expect(resolveInWorkspace('/w', '.')).toBeUndefined();
    expect(resolveInWorkspace('/w', '.GIT/hooks/pre-commit')).toBeUndefined();
  });

  it('refuses a path through a symlink in the checkout', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-outside-'));
    const ws = makeWorkspace({});
    fs.symlinkSync(outside, path.join(ws, 'docs'));
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'docs/AGENTS.md', content: '# Through a link\n', hierarchyId: h.id, repositoryPath: 'docs/AGENTS.md' });

    await runGenerate(client, inputs({ mode: 'generate' }), ws);

    expect(fs.existsSync(path.join(outside, 'AGENTS.md'))).toBe(false);
    expect(core.setOutput).toHaveBeenCalledWith('generated-count', 0);
  });

  describe('auto-commit (real git)', () => {
    function gitRepo(): { ws: string; remote: string } {
      const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-remote-'));
      execFileSync('git', ['init', '-q', '--bare', remote]);
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-ws-'));
      const g = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: ws });
      g('init', '-q');
      g('remote', 'add', 'origin', remote);
      fs.writeFileSync(path.join(ws, 'README.md'), 'hi\n');
      g('add', 'README.md');
      g('commit', '-q', '-m', 'init');
      g('push', '-q', '-u', 'origin', 'HEAD');
      return { ws, remote };
    }

    it('commits and pushes the generated files', async () => {
      const { ws, remote } = gitRepo();
      const h = server.addHierarchy('owner/repo', rootOf(ws));
      server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

      await runGenerate(client, inputs({ mode: 'generate', commitChanges: true }), ws);

      const log = execFileSync('git', ['log', '--format=%s', '-1', 'HEAD'], { cwd: remote }).toString();
      expect(log.trim()).toBe('chore: update AI config files from LynxPrompt');
      const files = execFileSync('git', ['show', '--name-only', '--format=', 'HEAD'], { cwd: remote }).toString();
      expect(files.trim()).toBe('AGENTS.md');
    });

    it('stages a file whose name holds shell syntax without running it', async () => {
      const { ws, remote } = gitRepo();
      const h = server.addHierarchy('owner/repo', rootOf(ws));
      const marker = path.join(ws, 'pwned');
      const evil = `.cursor/rules/x$(touch\${IFS}${marker})".mdc`;
      server.addBlueprint({ name: 'evil', type: 'CURSOR_RULES', content: '# Evil rule here\n', hierarchyId: h.id, repositoryPath: evil });

      await runGenerate(client, inputs({ mode: 'generate', commitChanges: true }), ws);

      expect(fs.existsSync(marker)).toBe(false);
      const files = execFileSync('git', ['show', '--name-only', '--format=', '-z', 'HEAD'], { cwd: remote }).toString();
      expect(files.split('\0').filter(Boolean)).toEqual([evil]);
    });

    it('does not commit when commit-changes is off', async () => {
      const { ws, remote } = gitRepo();
      const h = server.addHierarchy('owner/repo', rootOf(ws));
      server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

      await runGenerate(client, inputs({ mode: 'generate' }), ws);

      const log = execFileSync('git', ['log', '--format=%s', '-1', 'HEAD'], { cwd: remote }).toString();
      expect(log.trim()).toBe('init');
    });

    it('fails on a failed push and reports no generated files', async () => {
      const { ws } = gitRepo();
      execFileSync('git', ['remote', 'set-url', 'origin', path.join(ws, 'missing')], { cwd: ws });
      const h = server.addHierarchy('owner/repo', rootOf(ws));
      server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

      await expect(
        runGenerate(client, inputs({ mode: 'generate', commitChanges: true }), ws),
      ).rejects.toThrow(/Auto-commit failed/);
      expect(core.setOutput).not.toHaveBeenCalledWith('generated-count', expect.anything());
    });
  });
});
