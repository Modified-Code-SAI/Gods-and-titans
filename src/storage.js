// Safe browser storage lookup: returns localStorage when available and unblocked,
// or null in Node, private windows, or sandboxed frames where reading it throws.

/** Return localStorage when accessible, else null. */
export function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
