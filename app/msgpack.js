// Lightweight browser MessagePack decoder for live ShahGCreator data.msgpack.gz
export function decodeMsgpack(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  let offset = 0;

  function read() {
    const byte = bytes[offset++];
    if (byte <= 0x7f) return byte;
    if (byte >= 0xe0) return byte - 256;
    if ((byte & 0xe0) === 0xa0) return readStr(byte & 0x1f);
    if ((byte & 0xf0) === 0x90) return readArr(byte & 0x0f);
    if ((byte & 0xf0) === 0x80) return readMap(byte & 0x0f);

    switch (byte) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: return readBin(bytes[offset++]);
      case 0xc5: { const l = view.getUint16(offset); offset += 2; return readBin(l); }
      case 0xc6: { const l = view.getUint32(offset); offset += 4; return readBin(l); }
      case 0xca: { const v = view.getFloat32(offset); offset += 4; return v; }
      case 0xcb: { const v = view.getFloat64(offset); offset += 8; return v; }
      case 0xcc: return bytes[offset++];
      case 0xcd: { const v = view.getUint16(offset); offset += 2; return v; }
      case 0xce: { const v = view.getUint32(offset); offset += 4; return v; }
      case 0xcf: { const v = view.getBigUint64(offset); offset += 8; return Number(v); }
      case 0xd0: { const v = view.getInt8(offset); offset += 1; return v; }
      case 0xd1: { const v = view.getInt16(offset); offset += 2; return v; }
      case 0xd2: { const v = view.getInt32(offset); offset += 4; return v; }
      case 0xd3: { const v = view.getBigInt64(offset); offset += 8; return Number(v); }
      case 0xd9: return readStr(bytes[offset++]);
      case 0xda: { const l = view.getUint16(offset); offset += 2; return readStr(l); }
      case 0xdb: { const l = view.getUint32(offset); offset += 4; return readStr(l); }
      case 0xdc: { const l = view.getUint16(offset); offset += 2; return readArr(l); }
      case 0xdd: { const l = view.getUint32(offset); offset += 4; return readArr(l); }
      case 0xde: { const l = view.getUint16(offset); offset += 2; return readMap(l); }
      case 0xdf: { const l = view.getUint32(offset); offset += 4; return readMap(l); }
      default: throw new Error(`Unsupported msgpack byte: 0x${byte.toString(16)}`);
    }
  }

  function readStr(len) {
    const out = decoder.decode(bytes.subarray(offset, offset + len));
    offset += len;
    return out;
  }

  function readBin(len) {
    const out = bytes.slice(offset, offset + len);
    offset += len;
    return out;
  }

  function readArr(len) {
    const out = new Array(len);
    for (let i = 0; i < len; i++) out[i] = read();
    return out;
  }

  function readMap(len) {
    const out = {};
    for (let i = 0; i < len; i++) {
      const k = read();
      out[k] = read();
    }
    return out;
  }

  return read();
}
