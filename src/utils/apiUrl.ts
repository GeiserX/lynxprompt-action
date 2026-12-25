export const DEFAULT_API_URL = 'https://lynxprompt.com';

const LEGACY_API_URL = 'https://lynxprompt.geiser.cloud';

/**
 * Resolve the api-url input. Empty means the official instance. A workflow
 * that names the previous official host is moved to the current one, because
 * that host only redirects and a redirect to another host drops the token. Any
 * other URL is a self-hosted instance and is kept as given.
 */
export function resolveApiUrl(input: string): string {
  const value = input.trim();
  if (!value || value.replace(/\/+$/, '') === LEGACY_API_URL) {
    return DEFAULT_API_URL;
  }
  return value;
}
