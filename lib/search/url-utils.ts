function parseIpv4Octets(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isPrivateOrReservedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function parseMappedIpv4FromV6Tail(unbracketed: string): [number, number, number, number] | null {
  const lower = unbracketed.toLowerCase();
  if (!lower.startsWith('::ffff:')) return null;
  const tail = lower.slice('::ffff:'.length);

  // Dotted quad form (::ffff:127.0.0.1)
  const dotted = parseIpv4Octets(tail);
  if (dotted) return dotted;

  // Node URL normalizes ::ffff:a.b.c.d into ::ffff:xxyy:zzww hex groups
  const hexGroups = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!hexGroups) return null;
  const hi = parseInt(hexGroups[1], 16);
  const lo = parseInt(hexGroups[2], 16);
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isPrivateOrBlockedIpv6(rawHost: string): boolean {
  const unbracketed =
    rawHost.startsWith('[') && rawHost.endsWith(']')
      ? rawHost.slice(1, -1).toLowerCase()
      : rawHost.toLowerCase();

  if (!unbracketed.includes(':')) return false;

  const zoneIdx = unbracketed.indexOf('%');
  const clean = zoneIdx >= 0 ? unbracketed.slice(0, zoneIdx) : unbracketed;

  if (clean === '::' || clean === '::1' || /^0+(?::0+)*:[01]?$/.test(clean)) {
    return true;
  }

  const mappedV4 = parseMappedIpv4FromV6Tail(clean);
  if (mappedV4) {
    return isPrivateOrReservedIpv4(mappedV4);
  }
  if (clean.startsWith('::ffff:')) {
    return true;
  }

  // Unique local addresses fc00::/7 (fc.. or fd..) and link-local fe80::/10 (fe8..feb)
  const firstSegment = clean.split(':')[0] || '';
  if (/^f[cd][0-9a-f]{2}$/.test(firstSegment)) return true;
  if (/^fe[89ab][0-9a-f]$/.test(firstSegment)) return true;
  // Expanded loopback 0:0:0:0:0:0:0:1 or unspecified 0:0:0:0:0:0:0:0
  if (/^(?:0{1,4}:){7}0{0,3}[01]$/.test(clean)) return true;

  return false;
}

/**
 * Validates and canonicalizes a user-configured public RSS/Atom/OPML feed URL.
 * Preserves query strings (e.g. `?format=rss`) while rejecting non-HTTP(S) schemes,
 * embedded credentials, localhost/local hostnames, and private/loopback/link-local IPs.
 */
export function validateFeedUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return null;

  const bareHost = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  if (
    bareHost === 'localhost' ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal')
  ) {
    return null;
  }

  const ipv4 = parseIpv4Octets(bareHost);
  if (ipv4 && isPrivateOrReservedIpv4(ipv4)) {
    return null;
  }

  // Reject decimal/hex single-label numeric hostnames (e.g. http://2130706433/ or http://0x7f000001/)
  if (/^(?:\d+|0x[0-9a-f]+)$/i.test(bareHost)) {
    return null;
  }

  if (isPrivateOrBlockedIpv6(bareHost)) {
    return null;
  }

  return parsed.toString();
}
