function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc ^= buffer[index]!;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 4, 'latin1');
  header.writeUInt32BE(data.length, 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
  return Buffer.concat([header, data, crc]);
}

function jpegSegment(marker: number, data: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = marker;
  header.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([header, data]);
}

export function makeJpeg(options: { width?: number; height?: number; variant?: number } = {}): Buffer {
  const width = options.width ?? 32;
  const height = options.height ?? 24;
  const variant = options.variant ?? 0;
  const app0 = Buffer.from([
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  ]);
  const comment = Buffer.from(`gk-fixture-${variant}`, 'ascii');
  const sof = Buffer.from([
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
  ]);
  const sos = Buffer.from([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  const entropy = Buffer.from([0x11, 0x22, variant & 0xff, 0xff, 0x00, 0x33]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, app0),
    jpegSegment(0xfe, comment),
    jpegSegment(0xc0, sof),
    jpegSegment(0xda, sos),
    entropy,
    Buffer.from([0xff, 0xd9]),
  ]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'latin1');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, crc]);
}

export function makePng(options: { width?: number; height?: number; variant?: number } = {}): Buffer {
  const width = options.width ?? 32;
  const height = options.height ?? 24;
  const variant = options.variant ?? 0;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = Buffer.from([0x78, variant & 0xff, (variant >> 8) & 0xff]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 4, 'latin1');
  header.writeUInt32LE(data.length, 4);
  const padding = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, data, padding]);
}

export function makeWebp(
  options: {
    width?: number;
    height?: number;
    variant?: number;
    format?: 'VP8' | 'VP8L' | 'VP8X';
  } = {},
): Buffer {
  const width = options.width ?? 32;
  const height = options.height ?? 24;
  const variant = options.variant ?? 0;
  const format = options.format ?? 'VP8';
  const chunks: Buffer[] = [];
  if (variant !== 0) {
    chunks.push(riffChunk('JUNK', Buffer.from([variant & 0xff, (variant >> 8) & 0xff])));
  }
  if (format === 'VP8') {
    const data = Buffer.alloc(10);
    data[0] = 0x30;
    data[1] = 0x00;
    data[2] = 0x00;
    data[3] = 0x9d;
    data[4] = 0x01;
    data[5] = 0x2a;
    data.writeUInt16LE(width & 0x3fff, 6);
    data.writeUInt16LE(height & 0x3fff, 8);
    chunks.push(riffChunk('VP8 ', data));
  } else if (format === 'VP8L') {
    const data = Buffer.alloc(5);
    data[0] = 0x2f;
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    data.writeUInt32LE(bits >>> 0, 1);
    chunks.push(riffChunk('VP8L', data));
  } else {
    const data = Buffer.alloc(10);
    const widthMinus = width - 1;
    const heightMinus = height - 1;
    data[4] = widthMinus & 0xff;
    data[5] = (widthMinus >> 8) & 0xff;
    data[6] = (widthMinus >> 16) & 0xff;
    data[7] = heightMinus & 0xff;
    data[8] = (heightMinus >> 8) & 0xff;
    data[9] = (heightMinus >> 16) & 0xff;
    chunks.push(riffChunk('VP8X', data));
  }
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 4, 'latin1');
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}
