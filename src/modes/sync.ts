import * as core from '@actions/core';
import * as log from '../utils/log';
import { LynxPromptClient } from '../api';
import {
  ActionInputs,
  BlueprintListItem,
  DetectedFile,
  Hierarchy,
  SyncResult,
} from '../types';
import { detectConfigFiles, parseFilePatterns } from '../utils/detector';
import { contentChecksum } from '../utils/checksum';
import { findRepoHierarchy, listRepoBlueprints } from '../utils/repo';

/**
 * Sync mode: upload local AI config files as blueprints to LynxPrompt.
 *
 * - Detects config files in the repository
 * - Puts them in this repository's hierarchy, matched by file path
 * - Creates new blueprints or updates existing ones
 * - Skips files whose content matches the cloud version (by checksum)
 * - Sends no content of a link, but applies the visibility the workflow sets to
 *   a blueprint uploaded from that path before
 * - Fails the job if any file could not be synced
 */
export async function runSync(
  client: LynxPromptClient,
  inputs: ActionInputs,
  workspace: string,
): Promise<void> {
  const patterns = parseFilePatterns(inputs.files);
  const skippedLinks: string[] = [];
  const files = await detectConfigFiles(workspace, patterns, { skippedLinks });

  if (files.length === 0 && !(inputs.visibility && skippedLinks.length > 0)) {
    log.warning('No AI configuration files found to sync.');
    core.setOutput('synced-count', 0);
    return;
  }

  log.info(`Processing ${files.length} file(s) for sync...`);

  const hierarchy = await findRepoHierarchy(client, workspace, files.length > 0);
  if (!hierarchy) {
    core.setOutput('synced-count', 0); // Only links, and nothing uploaded before
    return;
  }
  log.info(`Repository hierarchy: ${hierarchy.name} (${hierarchy.id})`);

  // Fetch this repository's blueprints once for efficiency
  const existingBlueprints = await listRepoBlueprints(client, hierarchy);
  const results: SyncResult[] = [];
  const failed: string[] = [];

  for (const file of files) {
    try {
      const result = await syncFile(
        client,
        file,
        inputs,
        hierarchy,
        existingBlueprints,
      );
      results.push(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log.error(`Failed to sync ${file.relativePath}: ${msg}`);
      failed.push(file.relativePath);
    }
  }

  for (const name of skippedLinks) {
    const existing = existingBlueprints.find((b) => b.repository_path === name);
    if (!existing || !visibilityChanges(inputs, existing)) continue;
    try {
      await client.updateBlueprint(existing.id, visibilityUpdate(inputs, existing));
      log.info(`Updated: visibility of ${name}, content kept`);
      results.push({ file: name, blueprintName: name, action: 'updated', blueprintId: existing.id });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log.error(`Failed to sync ${name}: ${msg}`);
      failed.push(name);
    }
  }

  // Summary
  const created = results.filter((r) => r.action === 'created').length;
  const updated = results.filter((r) => r.action === 'updated').length;
  const unchanged = results.filter((r) => r.action === 'unchanged').length;

  log.info('--- Sync Summary ---');
  log.info(`  Created: ${created}`);
  log.info(`  Updated: ${updated}`);
  log.info(`  Unchanged: ${unchanged}`);
  log.info(`  Failed: ${failed.length}`);

  core.setOutput('synced-count', created + updated);

  if (failed.length > 0) {
    log.setFailed(
      `Failed to sync ${failed.length} of ${results.length + failed.length} file(s): ${failed.join(', ')}`,
    );
  }
}

/**
 * Whether the workflow sets a visibility the blueprint does not have. The list
 * does not say which team a blueprint is shared with, so TEAM with a team-id is
 * always sent.
 */
function visibilityChanges(inputs: ActionInputs, existing: BlueprintListItem): boolean {
  return (
    !!inputs.visibility &&
    (inputs.visibility !== existing.visibility || (inputs.visibility === 'TEAM' && !!inputs.teamId))
  );
}

/** Visibility changes only when the workflow sets it, so a blueprint published or shared from the web stays that way. */
function visibilityUpdate(inputs: ActionInputs, existing: BlueprintListItem) {
  return {
    expected_checksum: existing.content_checksum,
    ...(inputs.visibility ? { visibility: inputs.visibility } : {}),
    ...(inputs.teamId ? { team_id: inputs.teamId } : {}),
  };
}

async function syncFile(
  client: LynxPromptClient,
  file: DetectedFile,
  inputs: ActionInputs,
  hierarchy: Hierarchy,
  existingBlueprints: BlueprintListItem[],
): Promise<SyncResult> {
  // The blueprint of this file is the one at the same path in this repository
  const existing = existingBlueprints.find(
    (b) => b.repository_path === file.blueprintName,
  );

  if (existing) {
    // A visibility the workflow sets is applied even when the content is unchanged
    const metaChanged = visibilityChanges(inputs, existing);
    const contentChanged =
      contentChecksum(file.content) !== existing.content_checksum;

    if (!contentChanged && !metaChanged) {
      log.info(`Unchanged: ${file.relativePath} (checksum match)`);
      return {
        file: file.relativePath,
        blueprintName: file.blueprintName,
        action: 'unchanged',
        blueprintId: existing.id,
      };
    }

    const updated = await client.updateBlueprint(existing.id, {
      ...(contentChanged ? { content: file.content } : {}),
      ...visibilityUpdate(inputs, existing),
    });

    log.info(`Updated: ${file.relativePath} -> blueprint ${updated.id}`);
    return {
      file: file.relativePath,
      blueprintName: file.blueprintName,
      action: 'updated',
      blueprintId: updated.id,
    };
  }

  // Create a new blueprint
  const created = await client.createBlueprint({
    name: file.blueprintName,
    type: file.type,
    content: file.content,
    visibility: inputs.visibility ?? 'PRIVATE',
    description: `Auto-synced from ${file.relativePath}`,
    hierarchy_id: hierarchy.id,
    repository_path: file.blueprintName,
    ...(inputs.teamId ? { team_id: inputs.teamId } : {}),
  });

  log.info(`Created: ${file.relativePath} -> blueprint ${created.id}`);
  return {
    file: file.relativePath,
    blueprintName: file.blueprintName,
    action: 'created',
    blueprintId: created.id,
  };
}
