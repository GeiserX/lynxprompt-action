import { BlockList, isIP } from 'net';

export const DEFAULT_API_URL = 'https://lynxprompt.com';

const LEGACY_API_URL = 'https://lynxprompt.geiser.cloud';

/** Loopback, private, link-local and tailnet (100.64.0.0/10) addresses. */
const PRIVATE_ADDRESSES = new BlockList();
for (const [address, prefix] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  ['100.64.0.0', 10],
] as const) {
  PRIVATE_ADDRESSES.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  PRIVATE_ADDRESSES.addSubnet(address, prefix, 'ipv6');
}

/** Names that only resolve on this computer, a local network or a tailnet. */
const PRIVATE_NAME = /(^|\.)localhost$|\.(local|lan|internal|home\.arpa|ts\.net)$/;

/**
 * Whether a parsed host name is private. A name without any dot, such as a
 * service container, counts; with a final dot ("to.") it is a public name.
 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(host);
  if (family !== 0) {
    return PRIVATE_ADDRESSES.check(host, family === 6 ? 'ipv6' : 'ipv4');
  }
  return /^[a-z0-9][a-z0-9_-]*$/.test(host) || PRIVATE_NAME.test(host.replace(/\.$/, ''));
}

/**
 * Resolve the api-url input. Empty means the official instance. A workflow
 * that names the previous official host is moved to the current one, because
 * that host only redirects. Any other URL is a self-hosted instance and is
 * kept as given. Throws when the URL is not usable: it needs https, or http on
 * a private host. The VS Code extension and the MCP server apply the same rule.
 */
export function resolveApiUrl(input: string): string {
  const value = input.trim().replace(/\/+$/, '');
  if (!value) return DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`api-url is not a valid URL: ${value}`);
  }
  // Only an ASCII host counts as private: parsing turns other characters into plain ones
  const typedHost = value.replace(/^[a-z]+:[\\/]*/i, '').split(/[\\/?#]/)[0];
  const isPrivate = /^[\x21-\x7e]+$/.test(typedHost) && isPrivateHost(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isPrivate)) {
    throw new Error(
      `api-url must start with https:// (http:// works only for localhost and private network hosts): ${value}`,
    );
  }
  if (url.pathname === '/' && (url.origin === DEFAULT_API_URL || url.origin === LEGACY_API_URL)) {
    return DEFAULT_API_URL;
  }
  return value;
}
