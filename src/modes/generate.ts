import * as core from '@actions/core';
import * as log from '../utils/log';
import * as fs from 'fs/promises';
import { lstatSync } from 'fs';
import * as path from 'path';
import { LynxPromptClient } from '../api';
import { ActionInputs } from '../types';
import { findRepoHierarchy, listRepoBlueprints } from '../utils/repo';
import { cleanRepositoryPath, fileKind } from '../utils/repositoryPath';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/** Run git with an argv, never through a shell. */
function git(args: string[], cwd: string) {
  return execFileAsync('git', args, { cwd });
}

/**
 * The absolute path for a blueprint's repository_path, or undefined when it
 * breaks the path rules (outside the workspace, in a .git folder or in
 * .github/workflows) or goes through a symlink in the checkout.
 */
export function resolveInWorkspace(
  workspace: string,
  repositoryPath: string,
): string | undefined {
  const rel = cleanRepositoryPath(repositoryPath);
  if (!rel) return undefined;
  const root = path.resolve(workspace);
  let current = root;
  for (const part of rel.split('/')) {
    current = path.join(current, part);
    try {
      if (lstatSync(current).isSymbolicLink()) return undefined;
    } catch {
      break; // Does not exist yet, so neither does anything below it
    }
  }
  return path.join(root, rel);
}

/**
 * The file a path names on disk: on a file system that ignores case, agents.md
 * and AGENTS.md are one. A file that does not exist yet has no identity.
 */
function fileIdentity(fullPath: string): string {
  try {
    const { dev, ino } = lstatSync(fullPath, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return '';
  }
}

/**
 * Generate mode: pull blueprints from LynxPrompt and write them to the repo.
 *
 * - Fetches this repository's blueprints from LynxPrompt
 * - Writes each blueprint to the file path it was synced from, when that is a
 *   known location for instructions, or with allow-commands for commands,
 *   skills and agents. No other file is written.
 * - Optionally auto-commits the changes
 */
export async function runGenerate(
  client: LynxPromptClient,
  inputs: ActionInputs,
  workspace: string,
): Promise<void> {
  const hierarchy = await findRepoHierarchy(client, workspace, false);
  const blueprints = await listRepoBlueprints(client, hierarchy);

  if (blueprints.length === 0) {
    log.warning('No blueprints found in LynxPrompt for this repository.');
    core.setOutput('generated-count', 0);
    return;
  }

  log.info(`Found ${blueprints.length} blueprint(s) to generate...`);

  let generatedCount = 0;
  const generatedFiles: string[] = [];
  const written = new Set<string>(); // Files on disk, whatever the spelling of their path

  for (const blueprintMeta of blueprints) {
    try {
      // The file path is the one the blueprint was synced from
      const storedPath = blueprintMeta.repository_path!;
      const fullPath = resolveInWorkspace(workspace, storedPath);
      if (!fullPath) {
        log.warning(
          `Skipping blueprint ${blueprintMeta.name}: path ${JSON.stringify(storedPath)} is outside the repository or in a protected folder.`,
        );
        continue;
      }
      const filePath = cleanRepositoryPath(storedPath)!;
      const kind = fileKind(filePath);
      if (kind === null) {
        log.warning(
          `Skipping ${filePath}: generate writes only files at the known locations of AI tools' instructions, with or without the allow-commands input. Pull it with 'lynxp pull ${blueprintMeta.id}'.`,
        );
        continue;
      }
      if (kind === 'command' && !inputs.allowCommands) {
        log.warning(
          `Skipping ${filePath}: generate writes commands, skills and agents only when the allow-commands input is true.`,
        );
        continue;
      }
      if (written.has(fileIdentity(fullPath))) {
        log.warning(
          `Skipping blueprint ${blueprintMeta.name}: another blueprint was already written to ${filePath}.`,
        );
        continue;
      }

      // Fetch full blueprint with content
      const blueprint = await client.getBlueprint(blueprintMeta.id);

      // Ensure directory exists
      const dir = path.dirname(fullPath);
      await fs.mkdir(dir, { recursive: true });

      // Check if file already exists with same content
      let existingContent: string | null = null;
      try {
        existingContent = await fs.readFile(fullPath, 'utf-8');
      } catch {
        // File doesn't exist yet
      }

      if (existingContent === blueprint.content) {
        written.add(fileIdentity(fullPath));
        log.info(`Unchanged: ${filePath} (content identical)`);
        continue;
      }

      // Write the file
      await fs.writeFile(fullPath, blueprint.content, 'utf-8');
      written.add(fileIdentity(fullPath));
      log.info(`Generated: ${filePath}`);
      generatedCount++;
      generatedFiles.push(filePath);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log.error(
        `Failed to generate blueprint ${blueprintMeta.name}: ${msg}`,
      );
    }
  }

  log.info(`--- Generate Summary ---`);
  log.info(`  Generated/updated: ${generatedCount} file(s)`);

  // With commit-changes, a file counts only once it reached the repository
  if (inputs.commitChanges && generatedCount > 0) {
    await autoCommit(workspace, generatedFiles);
  }

  core.setOutput('generated-count', generatedCount);
}

/**
 * Auto-commit generated files to the repository. Throws when the commit or
 * the push fails, so the job fails instead of dropping the changes.
 */
async function autoCommit(
  workspace: string,
  files: string[],
): Promise<void> {
  log.info('Auto-committing generated files...');

  try {
    // Configure git
    await git(['config', 'user.name', 'LynxPrompt Action'], workspace);
    await git(['config', 'user.email', 'lynxprompt@geiser.cloud'], workspace);

    // Stage the files
    for (const file of files) {
      await git(['add', '--', file], workspace);
    }

    // Check if there are staged changes
    try {
      await git(['diff', '--cached', '--quiet'], workspace);
      log.info('No changes to commit (files unchanged after staging).');
      return;
    } catch {
      // Non-zero exit means there are changes - this is expected
    }

    // Commit
    await git(
      ['commit', '-m', 'chore: update AI config files from LynxPrompt'],
      workspace,
    );

    // Push
    await git(['push'], workspace);
    log.info('Changes committed and pushed successfully.');
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Auto-commit failed: ${msg}\nEnsure the workflow has write permissions (contents: write) and may push to this branch.`,
    );
  }
}
