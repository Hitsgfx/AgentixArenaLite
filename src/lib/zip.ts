// Store-only ZIP (no compression: video, audio and PNG are already compressed). Built as one Blob, so big media is never copied in memory.
// shortcut: no ZIP64, so the package (and each file) must stay under 4 GB; upgrade if the team exports longer source videos.

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

async function crcOf(data: Blob): Promise<number> {
  let c = 0;
  const r = data.stream().getReader();
  for (;;) { const { done, value } = await r.read(); if (done) return c; c = crc32(value, c); }
}

export interface ZipEntry { path: string; data: Blob | string }

const LIMIT = 0xffffffff;

export async function makeZip(entries: ZipEntry[], onProgress?: (p: number) => void): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  // DOS time/date fixed at 2026-01-01 00:00 (stable output; Finder shows the unzip time anyway)
  const dosTime = 0, dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const blob = typeof e.data === 'string' ? new Blob([e.data]) : e.data;
    if (blob.size >= LIMIT) throw new Error(`${e.path} is over 4 GB, too big for the package.`);
    const name = enc.encode(e.path) as Uint8Array<ArrayBuffer>;
    const crc = await crcOf(blob);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, blob.size, true); lh.setUint32(22, blob.size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, blob.size, true); ch.setUint32(24, blob.size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    const c = new Uint8Array(46 + name.length); c.set(new Uint8Array(ch.buffer)); c.set(name, 46);
    central.push(c);
    offset += 30 + name.length + blob.size;
    if (offset >= LIMIT) throw new Error('The package is over 4 GB. Export a shorter video or fewer B-roll clips.');
    onProgress?.((i + 1) / entries.length);
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
