interface WindowBucket {
  timestamps: number[];
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const MAX_REQUESTS_PER_MINUTE_IP = 6;
const MAX_REQUESTS_PER_HOUR_IP = 30;
const MAX_GLOBAL_REQUESTS_PER_MINUTE = 60;
const MAX_TRACKED_IPS = 5000;

const ipBuckets = new Map<string, WindowBucket>();
let globalTimestamps: number[] = [];
let lastCleanup = Date.now();

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: 'ip_minute' | 'ip_hour' | 'global';
}

function pruneOldEntries(now: number): void {
  globalTimestamps = globalTimestamps.filter((ts) => now - ts < MINUTE_MS);

  if (now - lastCleanup < 5 * MINUTE_MS && ipBuckets.size < MAX_TRACKED_IPS) {
    return;
  }

  lastCleanup = now;
  for (const [key, bucket] of ipBuckets.entries()) {
    const active = bucket.timestamps.filter((ts) => now - ts < HOUR_MS);
    if (active.length === 0) {
      ipBuckets.delete(key);
    } else {
      bucket.timestamps = active;
    }
  }

  // Defensive cap if flooded with random spoofed headers
  if (ipBuckets.size > MAX_TRACKED_IPS) {
    const overflow = ipBuckets.size - MAX_TRACKED_IPS;
    let removed = 0;
    for (const key of ipBuckets.keys()) {
      ipBuckets.delete(key);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

export function extractClientIp(request: Request, fallbackAddress?: string): string {
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    const first = vercelIp.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  return (fallbackAddress || 'unknown').slice(0, 64);
}

export function checkRateLimit(clientKey: string): RateLimitResult {
  const now = Date.now();
  pruneOldEntries(now);

  if (globalTimestamps.length >= MAX_GLOBAL_REQUESTS_PER_MINUTE) {
    const oldest = globalTimestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((MINUTE_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSeconds, reason: 'global' };
  }

  let bucket = ipBuckets.get(clientKey);
  if (!bucket) {
    bucket = { timestamps: [] };
    ipBuckets.set(clientKey, bucket);
  }

  const hourHistory = bucket.timestamps.filter((ts) => now - ts < HOUR_MS);
  const minuteHistory = hourHistory.filter((ts) => now - ts < MINUTE_MS);

  if (minuteHistory.length >= MAX_REQUESTS_PER_MINUTE_IP) {
    const oldest = minuteHistory[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((MINUTE_MS - (now - oldest)) / 1000));
    bucket.timestamps = hourHistory;
    return { allowed: false, retryAfterSeconds, reason: 'ip_minute' };
  }

  if (hourHistory.length >= MAX_REQUESTS_PER_HOUR_IP) {
    const oldest = hourHistory[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((HOUR_MS - (now - oldest)) / 1000));
    bucket.timestamps = hourHistory;
    return { allowed: false, retryAfterSeconds, reason: 'ip_hour' };
  }

  hourHistory.push(now);
  bucket.timestamps = hourHistory;
  globalTimestamps.push(now);

  return { allowed: true };
}
