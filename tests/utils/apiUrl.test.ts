import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';
import { resolveApiUrl, DEFAULT_API_URL } from '../../src/utils/apiUrl';

describe('resolveApiUrl', () => {
  it('defaults to the official instance', () => {
    expect(DEFAULT_API_URL).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('')).toBe(DEFAULT_API_URL);
    expect(resolveApiUrl('   ')).toBe(DEFAULT_API_URL);
  });

  it('moves the previous official host to the current one, never back', () => {
    expect(resolveApiUrl('https://lynxprompt.geiser.cloud')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('https://lynxprompt.geiser.cloud/')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('https://lynxprompt.com')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('https://lynxprompt.com/')).toBe('https://lynxprompt.com/');
  });

  it('matches the default in action.yml', () => {
    const action = readFileSync(join(__dirname, '../../action.yml'), 'utf-8');
    expect(/api-url:[\s\S]*?default: '([^']+)'/.exec(action)?.[1]).toBe(DEFAULT_API_URL);
  });

  it('keeps any other URL as given', () => {
    expect(resolveApiUrl('https://lynx.example.com')).toBe('https://lynx.example.com');
    expect(resolveApiUrl('https://lynxprompt.com/api')).toBe('https://lynxprompt.com/api');
    expect(resolveApiUrl('http://lynxprompt.com')).toBe('http://lynxprompt.com');
  });
});
