/** The name of the codec, as `avc1.640033`, from the header that every whole picture begins with. Null: there is none. */
export function codecOf(data: Uint8Array): string | null {
  for (let i = 0; i + 6 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1 && (data[i + 3] & 31) === 7) return `avc1.${[4, 5, 6].map((n) => data[i + n].toString(16).padStart(2, '0')).join('')}`;
  }
  return null;
}
