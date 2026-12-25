import * as core from '@actions/core';

/**
 * Text on one log line. Names, ids, paths and error texts come from the server
 * or the repository, and the runner reads a line that starts with "::" or
 * holds "##[" as a workflow command.
 */
export function oneLine(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/##\[/g, '# #[')
    .replace(/^(\s*):(?=:)/, '$1: ');
}

export const info = (message: string): void => core.info(oneLine(message));
export const debug = (message: string): void => core.debug(oneLine(message));
export const warning = (message: string, ...properties: [core.AnnotationProperties?]): void =>
  core.warning(oneLine(message), ...properties);
export const error = (message: string, ...properties: [core.AnnotationProperties?]): void =>
  core.error(oneLine(message), ...properties);
export const setFailed = (message: string): void => core.setFailed(oneLine(message));
