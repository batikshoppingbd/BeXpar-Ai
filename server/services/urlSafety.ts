import dns from 'dns/promises';
import net from 'net';

const PRIVATE_HOST_NAMES = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal', 'metadata']);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === '::1' || norm === '::' || norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) {
    return true;
  }
  if (norm.startsWith('::ffff:')) {
    return isPrivateIpv4(norm.slice(7));
  }
  return false;
}

export async function assertSafeOutboundUrl(rawUrl: string): Promise<string> {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https URLs are permitted.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || PRIVATE_HOST_NAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Private or internal network addresses are blocked.');
  }

  const ipType = net.isIP(hostname);
  if (ipType === 4 && isPrivateIpv4(hostname)) {
    throw new Error('Private IPv4 addresses are blocked.');
  }
  if (ipType === 6 && isPrivateIpv6(hostname)) {
    throw new Error('Private IPv6 addresses are blocked.');
  }

  if (ipType === 0) {
    try {
      const resolved = await dns.lookup(hostname, { all: true });
      for (const addr of resolved) {
        if ((addr.family === 4 && isPrivateIpv4(addr.address)) || (addr.family === 6 && isPrivateIpv6(addr.address))) {
          throw new Error('Hostname resolves to a blocked internal network address.');
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('blocked')) throw err;
      // Allow DNS lookup failures during offline/sandbox tests to fail naturally on fetch if invalid
    }
  }

  return parsed.toString();
}

export function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  const trimmedStart = str.replace(/^[\s\u00A0]+/, '');
  const needsFormulaEscape = /^[=+\-@\t\r]/.test(trimmedStart);
  const safe = needsFormulaEscape ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
