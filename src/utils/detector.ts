import * as log from './log';
import * as glob from '@actions/glob';
import * as fs from 'fs/promises';
import * as path from 'path';
import { DetectedFile } from '../types';
import { mapFileToType, buildBlueprintName } from './mapper';

/**
 * Default glob patterns for AI IDE configuration files.
 */
export const DEFAULT_PATTERNS = [
  '**/AGENTS.md',
  '**/CLAUDE.md',
  '**/AIDER.md',
  '**/.github/copilot-instructions.md',
  '**/.windsurfrules',
  '**/.cursor/rules/**/*.mdc',
];

/**
 * Directories to always exclude from scanning.
 */
const EXCLUDED_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'vendor',
  '.next',
  '__pycache__',
  '.terraform',
];

/**
 * Parse the files input string into an array of glob patterns.
 * Supports comma-separated and newline-separated patterns. A comma inside
 * braces does not split, and braces are expanded here
 * (`**\/{AGENTS,CLAUDE}.md` gives `**\/AGENTS.md` and `**\/CLAUDE.md`),
 * because @actions/glob does not expand them.
 */
export function parseFilePatterns(input: string): string[] {
  const patterns: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of input) {
    if (ch === '{') depth++;
    if (ch === '}' && depth > 0) depth--;
    if ((ch === ',' && depth === 0) || ch === '\n') {
      patterns.push(current);
      current = '';
      depth = 0;
    } else {
      current += ch;
    }
  }
  patterns.push(current);
  return patterns
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .flatMap(expandBraces);
}

/** Expand `{a,b}` groups, innermost first: `x{a,b}y` gives `xay`, `xby`. */
export function expandBraces(pattern: string): string[] {
  const match = /\{([^{}]*,[^{}]*)\}/.exec(pattern);
  if (!match) return [pattern];
  const before = pattern.slice(0, match.index);
  const after = pattern.slice(match.index + match[0].length);
  return match[1]
    .split(',')
    .flatMap((alt) => expandBraces(`${before}${alt}${after}`));
}

/** Prefix a relative glob pattern (or `!pattern`) with the workspace. */
function rootPattern(workspace: string, pattern: string): string {
  const negate = pattern.startsWith('!');
  const body = negate ? pattern.slice(1) : pattern;
  const rooted = path.isAbsolute(body) ? body : path.join(workspace, body);
  return negate ? `!${rooted}` : rooted;
}

/**
 * Detect AI configuration files in the workspace. Links are skipped with a
 * warning, because their content comes from another file; `skippedLinks` gets
 * their blueprint names. With `configLinks` (validate and diff, which send no
 * content) a link to another config file of the workspace counts as one, as
 * when CLAUDE.md links to AGENTS.md.
 */
export async function detectConfigFiles(
  workspace: string,
  patterns: string[],
  { configLinks = false, skippedLinks = [] }: { configLinks?: boolean; skippedLinks?: string[] } = {},
): Promise<DetectedFile[]> {
  const detected: DetectedFile[] = [];

  // Build the glob pattern with exclusions. @actions/glob resolves relative
  // patterns against the process cwd, so root them at the workspace.
  const excludePatterns = EXCLUDED_DIRS.map((d) => `!**/${d}/**`);
  const allPatterns = [...patterns, ...excludePatterns].map((p) =>
    rootPattern(workspace, p),
  );

  log.debug(`Glob patterns: ${allPatterns.join(', ')}`);

  const globber = await glob.create(allPatterns.join('\n'), {
    followSymbolicLinks: false,
  });

  const files = await globber.glob();
  log.info(`Found ${files.length} config file(s)`);

  const root = await fs.realpath(workspace);
  for (const filePath of files) {
    const relativePath = path.relative(workspace, filePath);
    const type = mapFileToType(relativePath);

    if (!type) {
      log.warning(`Skipping unrecognized file: ${relativePath}`);
      continue;
    }

    // The file itself or a folder above it can be a link
    const target = await fs.realpath(filePath).catch(() => null);
    const real = target === null ? null : path.relative(root, target);
    if (real === null || /^\.\.($|[\\/])/.test(real) || path.isAbsolute(real)) {
      log.warning(`Skipping ${relativePath}: it is not a file inside the repository.`);
      skippedLinks.push(buildBlueprintName(relativePath, workspace));
      continue;
    }
    // On a file system that ignores case, the real path can differ in case only
    const isLink =
      real !== relativePath &&
      (real.toLowerCase() !== relativePath.toLowerCase() || (await fs.lstat(filePath)).isSymbolicLink());
    if (isLink && !(configLinks && mapFileToType(real))) {
      log.warning(`Skipping ${relativePath}: it is a link to ${real}.`);
      skippedLinks.push(buildBlueprintName(relativePath, workspace));
      continue;
    }

    const content = await fs.readFile(target!, 'utf-8');
    const blueprintName = buildBlueprintName(relativePath, workspace);

    detected.push({
      path: filePath,
      relativePath,
      type,
      content,
      blueprintName,
    });

    log.debug(`Detected: ${relativePath} -> ${type} (${blueprintName})`);
  }

  return detected;
}
