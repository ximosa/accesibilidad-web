import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { AnalysisStrategy } from '../types/accessibility';

const MAX_URL_LENGTH = 2048;
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.localdomain',
  '.test',
  '.invalid',
  '.example',
];

const BLOCKED_EXACT_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '0.0.0.0',
]);

export type ValidationResult =
  | { ok: true; url: string; parsed: URL }
  | { ok: false; message: string };

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b, c] = parts;

  // 0.0.0.0/8 (Current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (Private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (Private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (Private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved)
  if (a >= 224) return true;

  return false;
}

function expandIPv6Hextets(ip: string): string[] | null {
  const clean = ip.toLowerCase().split('%')[0];
  if (!clean) return null;

  const lastColon = clean.lastIndexOf(':');
  let working = clean;

  // Handle IPv4-mapped suffix like ::ffff:127.0.0.1
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const ipv4Part = clean.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map((o) => Number.parseInt(o, 10));
    const h1 = ((octets[0] << 8) | octets[1]).toString(16);
    const h2 = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${clean.slice(0, lastColon)}:${h1}:${h2}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array(missing).fill('0'), ...right];
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const hextets = expandIPv6Hextets(ip);
  if (!hextets) return true;

  const values = hextets.map((h) => Number.parseInt(h, 16));
  if (values.some((v) => Number.isNaN(v) || v < 0 || v > 0xffff)) return true;

  const isAllZeroPrefix = values.slice(0, 7).every((v) => v === 0);
  // :: (Unspecified) and ::1 (Loopback)
  if (isAllZeroPrefix && (values[7] === 0 || values[7] === 1)) return true;

  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  if (
    values.slice(0, 5).every((v) => v === 0) &&
    (values[5] === 0xffff || values[5] === 0)
  ) {
    const a = (values[6] >> 8) & 0xff;
    const b = values[6] & 0xff;
    const c = (values[7] >> 8) & 0xff;
    const d = values[7] & 0xff;
    return isPrivateOrReservedIPv4(`${a}.${b}.${c}.${d}`);
  }

  // fc00::/7 (Unique local)
  if ((values[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local)
  if ((values[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((values[0] & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (values[0] === 0x2001 && values[1] === 0x0db8) return true;
  // 2001::/32 (Teredo)
  if (values[0] === 0x2001 && values[1] === 0) return true;
  // 2002::/16 (6to4)
  if (values[0] === 0x2002) return true;
  // 64:ff9b::/96 (NAT64)
  if (values[0] === 0x0064 && values[1] === 0xff9b) return true;

  return false;
}

export function isBlockedIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateOrReservedIPv4(address);
  if (family === 6) return isPrivateOrReservedIPv6(address);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  if (!normalized) return true;

  if (BLOCKED_EXACT_HOSTNAMES.has(normalized)) return true;
  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) {
    return true;
  }

  // Strip IPv6 brackets if present
  const bare = normalized.startsWith('[') && normalized.endsWith(']')
    ? normalized.slice(1, -1)
    : normalized;

  if (isIP(bare) !== 0) {
    return isBlockedIp(bare);
  }

  // Reject decimal/hex/octal single-label numeric hostnames (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(bare)) {
    return true;
  }

  // Public web hostnames must contain at least one dot and valid TLD characters
  if (!bare.includes('.')) {
    return true;
  }

  const labels = bare.split('.');
  if (
    labels.some(
      (label) =>
        label.length === 0 ||
        label.length > 63 ||
        !/^[a-z0-9-]+$/i.test(label) ||
        label.startsWith('-') ||
        label.endsWith('-'),
    )
  ) {
    return true;
  }

  return false;
}

export function validateStrategy(raw: unknown): AnalysisStrategy {
  return raw === 'desktop' ? 'desktop' : 'mobile';
}

export const ALL_AUDIT_CATEGORIES = [
  'accessibility',
  'performance',
  'seo',
  'best-practices',
] as const;

export type ValidatedCategoryKey = (typeof ALL_AUDIT_CATEGORIES)[number];

const ALLOWED_CATEGORY_SET = new Set<string>(ALL_AUDIT_CATEGORIES);

export function validateCategories(
  raw: unknown,
): { ok: true; categories: ValidatedCategoryKey[] } | { ok: false; message: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, categories: [...ALL_AUDIT_CATEGORIES] };
  }

  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      ok: false,
      message: 'Selecciona al menos una categoría para analizar.',
    };
  }

  const seen = new Set<ValidatedCategoryKey>();
  for (const item of raw) {
    if (typeof item !== 'string' || !ALLOWED_CATEGORY_SET.has(item)) {
      return {
        ok: false,
        message: 'Se ha indicado una categoría de análisis no permitida.',
      };
    }
    seen.add(item as ValidatedCategoryKey);
  }

  // Keep canonical display order
  const ordered = ALL_AUDIT_CATEGORIES.filter((key) => seen.has(key));
  return { ok: true, categories: ordered };
}

export function validatePublicHttpUrl(rawUrl: unknown): ValidationResult {
  if (typeof rawUrl !== 'string') {
    return {
      ok: false,
      message: 'Introduce una dirección web válida que empiece por http:// o https://.',
    };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Introduce la dirección de la página web que deseas analizar.',
    };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      message: 'La dirección web es demasiado larga. Comprueba que esté bien escrita.',
    };
  }

  // Block control chars and internal whitespace
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return {
      ok: false,
      message: 'La dirección web contiene caracteres no permitidos.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      message: 'La dirección introducida no tiene un formato válido. Ejemplo: https://ejemplo.com',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      message: 'Solo se permiten direcciones web que utilicen http:// o https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      message: 'Por seguridad, no se permiten direcciones con usuario o contraseña incluidos.',
    };
  }

  if (!ALLOWED_PORTS.has(parsed.port)) {
    return {
      ok: false,
      message: 'El puerto especificado no está permitido para el análisis público.',
    };
  }

  if (isBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      message: 'Por seguridad, solo es posible analizar páginas web públicas en Internet.',
    };
  }

  // Drop hash fragments since Lighthouse does not need them for page analysis
  parsed.hash = '';

  return {
    ok: true,
    url: parsed.toString(),
    parsed,
  };
}

export async function verifyPublicDnsResolution(
  parsed: URL,
): Promise<{ ok: true } | { ok: false; code: 'INVALID_URL' | 'TARGET_UNREACHABLE'; message: string }> {
  const bare =
    parsed.hostname.startsWith('[') && parsed.hostname.endsWith(']')
      ? parsed.hostname.slice(1, -1)
      : parsed.hostname;

  // IP literals were already verified in isBlockedHostname
  if (isIP(bare) !== 0) {
    return { ok: true };
  }

  try {
    const lookupPromise = lookup(bare, { all: true, verbatim: true });
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('DNS_TIMEOUT')), 4000);
    });
    const records = await Promise.race([lookupPromise, timeoutPromise]);

    if (!records || records.length === 0) {
      return {
        ok: false,
        code: 'TARGET_UNREACHABLE',
        message: 'No se pudo encontrar el dominio indicado. Comprueba que la dirección esté bien escrita.',
      };
    }

    for (const record of records) {
      if (isBlockedIp(record.address)) {
        return {
          ok: false,
          code: 'INVALID_URL',
          message: 'Por seguridad, el dominio indicado apunta a una dirección privada o interna no permitida.',
        };
      }
    }

    return { ok: true };
  } catch (err) {
    const code = (err as { code?: string; message?: string })?.code;
    const msg = (err as { message?: string })?.message;

    if (code === 'ENOTFOUND' || code === 'EAI_NONAME') {
      return {
        ok: false,
        code: 'TARGET_UNREACHABLE',
        message: 'No se pudo localizar ese dominio. Revisa que esté escrito correctamente y que la web esté en línea.',
      };
    }

    // For transient DNS timeouts or local resolver restrictions, let Google PageSpeed verify reachability
    if (msg === 'DNS_TIMEOUT' || code === 'EAI_AGAIN' || code === 'SERVFAIL') {
      return { ok: true };
    }

    return { ok: true };
  }
}
