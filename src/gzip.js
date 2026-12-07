// Shared gzip compression / bounded decompression using Web Streams.
// Reading DecompressionStream chunk-by-chunk enforces a strict output byte cap
// so a small crafted gzip payload cannot expand unboundedly and exhaust memory.

/** True when the runtime supports Web Streams gzip compression and decompression. */
export function canGzip() {
  return typeof CompressionStream === 'function'
    && typeof DecompressionStream === 'function'
    && typeof Blob === 'function';
}

/**
 * Compress bytes with gzip.
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
export async function gzipBytes(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * Decompress gzip bytes while enforcing a strict maximum output size.
 * Cancels the stream and throws immediately if the decompressed output exceeds `maxBytes`.
 * @param {Uint8Array} bytes
 * @param {number} [maxBytes=33554432] maximum allowed decompressed bytes (default 32 MiB)
 * @returns {Promise<Uint8Array>}
 */
export async function gunzipBytes(bytes, maxBytes = 32 << 20) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('compressed payload exceeds size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}
