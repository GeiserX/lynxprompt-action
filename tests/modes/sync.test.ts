import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  debug: vi.fn(),
  setOutput: vi.fn(),
  setFailed: vi.fn(),
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as core from '@actions/core';
import { runSync } from '../../src/modes/sync';
import { LynxPromptClient } from '../../src/api';
import { contentChecksum } from '../../src/utils/checksum';
import { FakeLynxPrompt, TOKEN } from '../fakeServer';
import { inputs, makeWorkspace, rootOf } from '../workspace';

const AGENTS = '# Agents\n\nUse tabs.\n';
const CLAUDE = '# Claude\n\nRun the tests.\n';

describe('runSync', () => {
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

  it('outputs synced-count 0 and warns when no files detected', async () => {
    const ws = makeWorkspace({});

    await runSync(client, inputs(), ws);

    expect(core.warning).toHaveBeenCalledWith(expect.stringContaining('No AI configuration files'));
    expect(core.setOutput).toHaveBeenCalledWith('synced-count', 0);
    expect(server.writes()).toEqual([]);
  });

  it('uploads every file of the default pattern into the repo hierarchy', async () => {
    const ws = makeWorkspace({
      'AGENTS.md': AGENTS,
      'CLAUDE.md': CLAUDE,
      'packages/api/AGENTS.md': AGENTS,
      '.cursor/rules/style.mdc': '# Style\n\nNo semicolons.\n',
    });

    await runSync(client, inputs(), ws);

    expect(server.hierarchies).toEqual([
      expect.objectContaining({ name: expect.any(String), repositoryRoot: rootOf(ws) }),
    ]);
    const h = server.hierarchies[0];
    expect(server.blueprints.map((b) => [b.repositoryPath, b.type, b.hierarchyId, b.visibility]).sort()).toEqual([
      ['.cursor/rules/style.mdc', 'CURSOR_RULES', h.id, 'PRIVATE'],
      ['AGENTS.md', 'AGENTS_MD', h.id, 'PRIVATE'],
      ['CLAUDE.md', 'CLAUDE_MD', h.id, 'PRIVATE'],
      ['packages/api/AGENTS.md', 'AGENTS_MD', h.id, 'PRIVATE'],
    ]);
    expect(core.setOutput).toHaveBeenCalledWith('synced-count', 4);
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('sends content as base64, on create and on update', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    await runSync(client, inputs(), ws);
    fs.writeFileSync(path.join(ws, 'AGENTS.md'), CLAUDE);
    await runSync(client, inputs(), ws);

    const sent = server.writes().filter((c) => c.path.startsWith('/api/v1/blueprints')).map((c) => c.body!);
    expect(sent.map((b) => b.content_base64)).toEqual([AGENTS, CLAUDE].map((t) => Buffer.from(t).toString('base64')));
    for (const body of sent) expect(body).not.toHaveProperty('content');
    expect(server.blueprints.map((b) => b.content)).toEqual([CLAUDE]);
  });

  it('skips a link with a warning and sends nothing of the file it names', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-outside-'));
    fs.writeFileSync(path.join(outside, 'AGENTS.md'), '# From outside the repository\n');
    const ws = makeWorkspace({ 'docs/CLAUDE.md': CLAUDE });
    fs.symlinkSync('.git/config', path.join(ws, 'AGENTS.md'));
    fs.symlinkSync(path.join(outside, 'AGENTS.md'), path.join(ws, 'CLAUDE.md'));
    fs.symlinkSync('nowhere', path.join(ws, 'AIDER.md'));

    await runSync(client, inputs(), ws);

    expect(server.blueprints.map((b) => b.repositoryPath)).toEqual(['docs/CLAUDE.md']);
    const warnings = vi.mocked(core.warning).mock.calls.map(([m]) => String(m));
    for (const file of ['AGENTS.md', 'CLAUDE.md', 'AIDER.md']) {
      expect(warnings.filter((w) => w.startsWith(`Skipping ${file}:`)), file).toHaveLength(1);
    }
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  const ignoresCase = fs.existsSync(path.join(process.cwd(), 'PACKAGE.JSON'));

  it.runIf(ignoresCase)('syncs a file whose name on disk differs in case only', async () => {
    const ws = makeWorkspace({ 'agents.md': AGENTS });
    await runSync(client, inputs({ files: 'AGENTS.md' }), ws);
    expect(server.blueprints.map((b) => b.content)).toEqual([AGENTS]);
  });

  it.skipIf(ignoresCase)('skips a link to a file whose name differs in case only', async () => {
    const ws = makeWorkspace({ 'agents.md': AGENTS });
    fs.symlinkSync('agents.md', path.join(ws, 'AGENTS.md'));
    await runSync(client, inputs({ files: 'AGENTS.md' }), ws);
    expect(server.blueprints).toEqual([]);
  });

  it('a second sync of unchanged files sends no write', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS, 'CLAUDE.md': CLAUDE });
    await runSync(client, inputs(), ws);
    server.calls = [];

    await runSync(client, inputs(), ws);

    expect(server.writes()).toEqual([]);
    expect(server.blueprints).toHaveLength(2);
    expect(core.setOutput).toHaveBeenLastCalledWith('synced-count', 0);
  });

  it('treats CRLF and a trailing newline as unchanged, like the server checksum', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': '# Agents\r\n\r\nUse tabs.\r\n' });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: '# Agents\n\nUse tabs.', hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs(), ws);

    expect(server.calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });

  it('updates a changed file and leaves its visibility alone when the input is unset', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': '# Agents\n\nUse spaces now.\n' });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const bp = server.addBlueprint({
      name: 'AGENTS.md',
      content: AGENTS,
      visibility: 'PUBLIC',
      hierarchyId: h.id,
      repositoryPath: 'AGENTS.md',
    });

    await runSync(client, inputs(), ws);

    const put = server.calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({
      content_base64: Buffer.from('# Agents\n\nUse spaces now.\n').toString('base64'),
      expected_checksum: contentChecksum(AGENTS),
    });
    expect(bp.visibility).toBe('PUBLIC');
    expect(bp.content).toBe('# Agents\n\nUse spaces now.\n');
    expect(core.setOutput).toHaveBeenCalledWith('synced-count', 1);
  });

  it('applies visibility and team-id on update when the workflow sets them', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': '# Agents\n\nUse spaces now.\n' });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs({ visibility: 'TEAM', teamId: 'team_2' }), ws);

    expect(server.calls.find((c) => c.method === 'PUT')!.body).toMatchObject({
      visibility: 'TEAM',
      team_id: 'team_2',
    });
  });

  it('applies an explicit visibility to a blueprint whose file is now a link, without sending content', async () => {
    const ws = makeWorkspace({ 'notes.md': 'Mine\n' });
    fs.symlinkSync('notes.md', path.join(ws, 'AGENTS.md'));
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const bp = server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, visibility: 'PUBLIC', hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs(), ws);
    expect(server.writes()).toEqual([]);

    await runSync(client, inputs({ visibility: 'PRIVATE' }), ws);
    expect(server.writes().map((c) => c.body)).toEqual([
      { expected_checksum: contentChecksum(AGENTS), visibility: 'PRIVATE' },
    ]);
    expect([bp.visibility, bp.content]).toEqual(['PRIVATE', AGENTS]);
    expect(core.setOutput).toHaveBeenLastCalledWith('synced-count', 1);
  });

  it('creates nothing for a repository that holds only links', async () => {
    const ws = makeWorkspace({ 'notes.md': 'Mine\n' });
    fs.symlinkSync('notes.md', path.join(ws, 'AGENTS.md'));

    await runSync(client, inputs({ visibility: 'PRIVATE' }), ws);

    expect(server.writes()).toEqual([]);
    expect(core.setOutput).toHaveBeenLastCalledWith('synced-count', 0);
  });

  it('applies an explicit visibility to an unchanged file without resending content', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const bp = server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs({ visibility: 'PUBLIC' }), ws);

    expect(server.calls.find((c) => c.method === 'PUT')!.body).toEqual({
      expected_checksum: contentChecksum(AGENTS),
      visibility: 'PUBLIC',
    });
    expect(bp.visibility).toBe('PUBLIC');
  });

  it('sends nothing for an unchanged file whose visibility already matches', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, visibility: 'PUBLIC', hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs({ visibility: 'PUBLIC' }), ws);

    expect(server.calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });

  it('re-sends TEAM with team-id for an unchanged file, since the list has no team', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    const bp = server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, visibility: 'TEAM', teamId: 'team_1', hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs({ visibility: 'TEAM', teamId: 'team_2' }), ws);

    expect(bp.teamId).toBe('team_2');
  });

  it('sends team-id on create so a user in several teams can sync TEAM blueprints', async () => {
    server.teamCount = 2;
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });

    await runSync(client, inputs({ visibility: 'TEAM', teamId: 'team_2' }), ws);

    expect(server.blueprints[0]).toMatchObject({ visibility: 'TEAM', teamId: 'team_2' });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('never matches a blueprint of another repository or outside any hierarchy', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const other = server.addHierarchy('owner/other', 'ffffffffffffffff');
    const foreign = server.addBlueprint({ name: 'AGENTS.md', content: '# Other repo agents', hierarchyId: other.id, repositoryPath: 'AGENTS.md' });
    const loose = server.addBlueprint({ name: 'AGENTS.md', content: '# Web only agents' });

    await runSync(client, inputs(), ws);

    expect(foreign.content).toBe('# Other repo agents');
    expect(loose.content).toBe('# Web only agents');
    expect(server.blueprints).toHaveLength(3);
  });

  it('finds its blueprint beyond the first page instead of creating a duplicate', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': AGENTS });
    const h = server.addHierarchy('owner/repo', rootOf(ws));
    for (let i = 0; i < 120; i++) {
      server.addBlueprint({ name: `other-${i}`, content: `# Other blueprint ${i}` });
    }
    server.addBlueprint({ name: 'AGENTS.md', content: AGENTS, hierarchyId: h.id, repositoryPath: 'AGENTS.md' });

    await runSync(client, inputs(), ws);

    expect(server.blueprints).toHaveLength(121);
    expect(server.calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/blueprints')).toEqual([]);
  });

  it('fails the job when a file cannot be synced, and still syncs the others', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': 'short', 'CLAUDE.md': CLAUDE });

    await runSync(client, inputs(), ws);

    expect(core.error).toHaveBeenCalledWith(expect.stringContaining('Failed to sync AGENTS.md'));
    expect(server.blueprints.map((b) => b.repositoryPath)).toEqual(['CLAUDE.md']);
    expect(core.setOutput).toHaveBeenCalledWith('synced-count', 1);
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Failed to sync 1 of 2 file(s): AGENTS.md'));
  });
});
