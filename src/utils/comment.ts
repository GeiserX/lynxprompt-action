import * as github from '@actions/github';
import { ValidationResult, DiffResult } from '../types';
import * as log from './log';

/** The modes that post a PR comment, each to its own comment. */
export type CommentMode = 'diff' | 'validate';

/** Older releases gave both modes this marker; their titles tell them apart. */
const LEGACY_MARKER = '<!-- lynxprompt-action -->';
const LEGACY_TITLE: Record<CommentMode, string> = {
  diff: 'LynxPrompt Diff:',
  validate: 'LynxPrompt Validation:',
};

function marker(mode: CommentMode): string {
  return `<!-- lynxprompt-action:${mode} -->`;
}

/**
 * Create or update this mode's PR comment with the given body.
 * Uses a hidden marker per mode, so a validate run and a diff run on the
 * same PR each keep their own comment.
 */
export async function upsertPrComment(
  mode: CommentMode,
  body: string,
  token: string | undefined = process.env.GITHUB_TOKEN,
): Promise<void> {
  if (!token) {
    log.warning(
      'No GitHub token, so no PR comment. The github-token input defaults to the workflow token; set it if your workflow overrides it with an empty value.',
    );
    return;
  }

  const context = github.context;
  if (!context.payload.pull_request) {
    log.info('Not a pull request context, skipping PR comment.');
    return;
  }

  const octokit = github.getOctokit(token);
  const prNumber = context.payload.pull_request.number;
  const repo = context.repo;

  const fullBody = `${marker(mode)}\n${body}`;

  // Search for an existing comment from this action
  const { data: comments } = await octokit.rest.issues.listComments({
    ...repo,
    issue_number: prNumber,
    per_page: 100,
  });

  const existing =
    comments.find((c) => c.body?.includes(marker(mode))) ??
    comments.find((c) => {
      // The report heading is the line right after the legacy marker
      const [first, heading] = c.body?.split('\n', 2) ?? [];
      return first === LEGACY_MARKER && !!heading?.includes(LEGACY_TITLE[mode]);
    });

  if (existing) {
    log.debug(`Updating existing comment ${existing.id}`);
    await octokit.rest.issues.updateComment({
      ...repo,
      comment_id: existing.id,
      body: fullBody,
    });
  } else {
    log.debug('Creating new PR comment');
    await octokit.rest.issues.createComment({
      ...repo,
      issue_number: prNumber,
      body: fullBody,
    });
  }

  log.info('PR comment posted successfully.');
}

/**
 * Format validation results as a Markdown comment body.
 */
export function formatValidationComment(
  results: ValidationResult[],
  allPassed: boolean,
): string {
  const icon = allPassed ? ':white_check_mark:' : ':x:';
  const title = allPassed
    ? 'All AI config validations passed'
    : 'AI config validation issues found';

  let body = `## ${icon} LynxPrompt Validation: ${title}\n\n`;

  if (results.length === 0) {
    body += ':warning: No AI configuration files were detected in this repository.\n';
    return body;
  }

  body += '| File | Status | Details |\n';
  body += '|------|--------|----------|\n';

  for (const result of results) {
    const status = result.passed ? ':white_check_mark: Pass' : ':x: Fail';
    const details = [
      ...result.errors.map((e) => `:x: ${e}`),
      ...result.warnings.map((w) => `:warning: ${w}`),
    ].join('<br>') || 'OK';

    body += `| \`${log.oneLine(result.file)}\` | ${status} | ${details} |\n`;
  }

  const passCount = results.filter((r) => r.passed).length;
  body += `\n**${passCount}/${results.length}** files passed validation.\n`;

  return body;
}

/**
 * Format diff results as a Markdown comment body.
 */
export function formatDiffComment(results: DiffResult[]): string {
  // A cloud-only blueprint is listed but is not drift (see runDiff)
  const hasDrift = results.some(
    (r) => r.status === 'drift' || r.status === 'local-only',
  );

  const icon = hasDrift ? ':warning:' : ':white_check_mark:';
  const title = hasDrift ? 'Config drift detected' : 'Configs are in sync';

  let body = `## ${icon} LynxPrompt Diff: ${title}\n\n`;

  if (results.length === 0) {
    body += 'No configuration files to compare.\n';
    return body;
  }

  body += '| File | Blueprint | Status | Details |\n';
  body += '|------|-----------|--------|----------|\n';

  const statusIcons: Record<string, string> = {
    match: ':white_check_mark: In sync',
    drift: ':warning: Drift',
    'local-only': ':new: Local only',
    'cloud-only': ':cloud: Cloud only',
  };

  for (const result of results) {
    body += `| \`${log.oneLine(result.file)}\` | ${log.oneLine(result.blueprintName)} (${log.oneLine(result.type)}) | ${statusIcons[result.status]} | ${result.details ?? '-'} |\n`;
  }

  const matchCount = results.filter((r) => r.status === 'match').length;
  const driftCount = results.filter((r) => r.status === 'drift').length;
  const localOnlyCount = results.filter(
    (r) => r.status === 'local-only',
  ).length;
  const cloudOnlyCount = results.filter(
    (r) => r.status === 'cloud-only',
  ).length;

  body += '\n### Summary\n';
  body += `- **${matchCount}** in sync\n`;
  if (driftCount > 0) body += `- **${driftCount}** with drift\n`;
  if (localOnlyCount > 0) body += `- **${localOnlyCount}** local only\n`;
  if (cloudOnlyCount > 0) body += `- **${cloudOnlyCount}** cloud only\n`;

  return body;
}
