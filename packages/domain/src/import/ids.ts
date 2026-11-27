/**
 * Deterministic ids for the one-off import (P7). The same source record always gets the same id, so
 * writing it with INSERT OR IGNORE twice creates nothing the second time. Pure: no crypto, no I/O.
 */

/** cyrb53: a fast 53-bit string hash, rendered as 14 hex chars. Not for security. */
export function hash53(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** `imp-<kind>-<hash of the source key>`. The `imp-` prefix marks every imported row. */
export const importId = (kind: string, sourceKey: string): string => `imp-${kind}-${hash53(`${kind}|${sourceKey}`)}`;
