import { BridgeError } from "docblocks-react-ui";

import { LIMITS } from "./constants";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  return value >>> 0;
});

function invalidZip(): never {
  throw new BridgeError("validation", "Invalid XLSX file.");
}

async function readZip(bytes: Uint8Array<ArrayBuffer>): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  if (bytes.length > LIMITS.maxFileBytes) {
    throw new BridgeError("payload_too_large", "The workbook is too large.", { details: { reason: "max_file_bytes" } });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p: number): number => {
    if (p < 0 || p + 2 > bytes.length) return invalidZip();
    return view.getUint16(p, true);
  };
  const u32 = (p: number): number => {
    if (p < 0 || p + 4 > bytes.length) return invalidZip();
    return view.getUint32(p, true);
  };
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== u16(end + 10))
    return invalidZip();
  const count = u16(end + 10);
  let pos = u32(end + 16);
  if (count > 10000 || pos + u32(end + 12) !== end) return invalidZip();
  const result = new Map<string, Uint8Array<ArrayBuffer>>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (u32(pos) !== 0x02014b50) return invalidZip();
    const flags = u16(pos + 8),
      method = u16(pos + 10),
      compressed = u32(pos + 20),
      size = u32(pos + 24);
    const nameLength = u16(pos + 28),
      extra = u16(pos + 30),
      comment = u16(pos + 32),
      local = u32(pos + 42);
    const next = pos + 46 + nameLength + extra + comment;
    if (next > end || flags & 1 || (method !== 0 && method !== 8) || u32(local) !== 0x04034b50) return invalidZip();
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    if (result.has(name) || u16(local + 6) !== flags || u16(local + 8) !== method) return invalidZip();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (
      start + compressed > pos ||
      start > bytes.length ||
      decoder.decode(bytes.subarray(local + 30, local + 30 + u16(local + 26))) !== name
    )
      return invalidZip();
    const source = bytes.slice(start, start + compressed);
    let stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.enqueue(source);
        controller.close();
      },
    });
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    let crc = 0xffffffff;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.length;
        length += part.value.length;
        if (total > LIMITS.maxExpandedBytes) {
          await reader.cancel();
          throw new BridgeError("payload_too_large", "The expanded workbook is too large.", {
            details: { reason: "max_expanded_bytes" },
          });
        }
        for (const byte of part.value) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff]!;
        chunks.push(part.value);
      }
    } catch (error) {
      if (error instanceof BridgeError) throw error;
      return invalidZip();
    }
    if (length !== size || (crc ^ 0xffffffff) >>> 0 !== u32(pos + 16)) return invalidZip();
    const content = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      content.set(chunk, offset);
      offset += chunk.length;
    }
    result.set(name, content);
    pos = next;
  }
  if (pos !== end) return invalidZip();
  return result;
}

export { readZip };
