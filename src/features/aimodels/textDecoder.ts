// The sound worklet has no TextDecoder, but the DeepFilterNet code needs one for its error texts. A small UTF-8 one.
const scope = globalThis as { TextDecoder?: unknown };
if (!scope.TextDecoder) {
  scope.TextDecoder = class {
    decode(bytes?: Uint8Array): string {
      if (!bytes) return '';
      let out = '';
      for (let i = 0; i < bytes.length;) {
        const b = bytes[i++];
        let c = b;
        if (b >= 0xf0) c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else if (b >= 0xe0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else if (b >= 0xc0) c = ((b & 31) << 6) | (bytes[i++] & 63);
        out += String.fromCodePoint(c);
      }
      return out;
    }
  };
}
