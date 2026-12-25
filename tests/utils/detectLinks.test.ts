import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

vi.mock('@actions/core', () => ({ info: vi.fn(), warning: vi.fn(), debug: vi.fn() }));

import { detectConfigFiles } from '../../src/utils/detector';
import { makeWorkspace } from '../workspace';

describe('links in the checkout', () => {
  const PATTERNS = ['**/AGENTS.md', '**/CLAUDE.md', '**/AIDER.md'];

  it('counts a link to another config file only for validate', async () => {
    const ws = makeWorkspace({ 'AGENTS.md': '# Agents\n', 'notes.md': 'Mine\n' });
    fs.symlinkSync('AGENTS.md', path.join(ws, 'CLAUDE.md'));
    fs.symlinkSync('notes.md', path.join(ws, 'AIDER.md'));

    expect((await detectConfigFiles(ws, PATTERNS)).map((f) => f.relativePath)).toEqual(['AGENTS.md']);
    const files = await detectConfigFiles(ws, PATTERNS, { configLinks: true });
    expect(files.map((f) => [f.relativePath, f.content]).sort()).toEqual([
      ['AGENTS.md', '# Agents\n'],
      ['CLAUDE.md', '# Agents\n'],
    ]);
  });
});
