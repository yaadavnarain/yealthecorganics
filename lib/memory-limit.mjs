// Per-instance rate limit for token (GET) requests. It writes nothing and never touches the database,
// so a visitor opening a form page cannot wake the Neon compute. Limits are not shared across serverless
// instances; POST keeps the database rate limit.
export function createMemoryLimiter({ limit = 40, windowMs = 15 * 60 * 1000, now = () => Date.now(), maxKeys = 5000 } = {}) {
  let start = now();
  let hits = new Map();
  return function allow(key) {
    const t = now();
    if (t - start >= windowMs) { start = t; hits = new Map(); }
    if (!hits.has(key) && hits.size >= maxKeys) return false;
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    return n <= limit;
  };
}
