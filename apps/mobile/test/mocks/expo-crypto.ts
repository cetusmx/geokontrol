let counter = 0;

export function randomUUID(): string {
  counter += 1;
  return `01950000-0000-7000-8000-${String(counter).padStart(12, '0')}`;
}

export async function getRandomBytesAsync(byteCount: number): Promise<Uint8Array> {
  counter += 1;
  const bytes = new Uint8Array(byteCount);
  for (let index = 0; index < byteCount; index += 1) {
    bytes[index] = (counter * 31 + index * 17) % 256;
  }
  return bytes;
}
