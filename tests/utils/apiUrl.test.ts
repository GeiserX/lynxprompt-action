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
    expect(resolveApiUrl('https://LynxPrompt.Geiser.Cloud')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('HTTPS://lynxprompt.geiser.cloud:443/')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('https://lynxprompt.com')).toBe('https://lynxprompt.com');
    expect(resolveApiUrl('https://lynxprompt.com/')).toBe('https://lynxprompt.com');
  });

  it('matches the default in action.yml', () => {
    const action = readFileSync(join(__dirname, '../../action.yml'), 'utf-8');
    expect(/api-url:[\s\S]*?default: '([^']+)'/.exec(action)?.[1]).toBe(DEFAULT_API_URL);
  });

  it('keeps any other URL as given', () => {
    expect(resolveApiUrl('https://lynx.example.com')).toBe('https://lynx.example.com');
    expect(resolveApiUrl('https://lynxprompt.com/api')).toBe('https://lynxprompt.com/api');
    expect(resolveApiUrl('https://lynxprompt.geiser.cloud:8443')).toBe('https://lynxprompt.geiser.cloud:8443');
  });

  // The cases of the VS Code extension and the MCP server
  it.each([
    'http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000', 'http://192.168.1.20:3000', 'http://10.0.0.5',
    'http://100.101.102.103:3000', 'http://[fd7a:115c:a1e0::1]:3000', 'http://lynxprompt:3000', 'http://lp.lan',
    'http://lp.home.arpa', 'http://lp.tail1234.ts.net', 'http://lp.lan.', 'http://my_lynx-1:3000', 'http://3lynx:3000',
  ])('takes %s, on a private host', (url) => {
    expect(resolveApiUrl(url)).toBe(url);
  });

  it('looks only at the host for characters outside ASCII', () => {
    expect(resolveApiUrl('http://lp.lan/gu\u00edas')).toMatch(/^http:\/\/lp\.lan\/gu/);
  });

  it.each([
    'http://lynxprompt.com', 'http://lp.example.org', 'http://203.0.113.7', 'http://lp.lan.example.org', 'ftp://lp.lan',
    'lynxprompt.com', 'http://to.', 'http://to.:3000', 'http://lyn\u24e7', 'http://lp\uff0elan', 'http://l\u00fcnx',
  ])(
    'refuses %s',
    (url) => {
      expect(() => resolveApiUrl(url)).toThrow(/api-url/);
    },
  );
});
