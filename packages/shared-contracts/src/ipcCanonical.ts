/**
 * Deterministic Cross-Language Canonical JSON Serializer (Node / Browser / Python / Rust parity).
 *
 * Eliminates floating-point scientific notation divergence (e.g. `-2.38e-7` vs `-2.38e-07`,
 * `1e-5` vs `0.00001`), negative-zero `-0`, and non-deterministic key ordering across
 * TypeScript/Node, Python `json`, and Rust `serde_json`.
 */

export function normalizeIpcNumber(val: number): number {
  if (!Number.isFinite(val)) {
    throw new Error('ERR_VALIDATION_FAILED: Non-finite float cannot be serialized for IPC HMAC.');
  }
  if (Object.is(val, -0) || Math.abs(val) < 5e-7) {
    return 0;
  }
  if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
    return val;
  }
  if (Math.abs(val) >= 1e9) {
    return Math.round(val);
  }
  const rounded = Math.round(val * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

export function formatCanonicalNumber(val: number): string {
  const n = normalizeIpcNumber(val);
  if (n === 0) return '0';
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Recursively normalizes numeric values & omits `undefined` keys so the JSON bytes
 * sent over the wire match Python's `json.loads` float normalization identically.
 */
export function normalizeIpcValue(val: unknown): unknown {
  if (val === null || typeof val === 'undefined') {
    return null;
  }
  if (typeof val === 'number') {
    return normalizeIpcNumber(val);
  }
  if (typeof val === 'string' || typeof val === 'boolean') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => (typeof item === 'undefined' ? null : normalizeIpcValue(item)));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      const child = (val as Record<string, unknown>)[key];
      if (typeof child !== 'undefined') {
        out[key] = normalizeIpcValue(child);
      }
    }
    return out;
  }
  return null;
}

export function canonicalIpcJson(val: unknown): string {
  if (val === null || typeof val === 'undefined') {
    return 'null';
  }
  if (typeof val === 'boolean') {
    return val ? 'true' : 'false';
  }
  if (typeof val === 'number') {
    return formatCanonicalNumber(val);
  }
  if (typeof val === 'string') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    const parts = val.map((item) =>
      typeof item === 'undefined' ? 'null' : canonicalIpcJson(item)
    );
    return `[${parts.join(',')}]`;
  }
  if (typeof val === 'object') {
    const entries = Object.keys(val as Record<string, unknown>)
      .sort()
      .filter((key) => typeof (val as Record<string, unknown>)[key] !== 'undefined')
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalIpcJson((val as Record<string, unknown>)[key])}`
      );
    return `{${entries.join(',')}}`;
  }
  return 'null';
}
