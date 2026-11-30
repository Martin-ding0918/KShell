import {deflateSync} from 'node:zlib';
import {describe, expect, it} from 'vitest';
import {decodePng} from '../src/PngDecoder';

function png(
  width: number,
  height: number,
  pixels: Uint8Array,
  opts: {bitDepth?: number; colorType?: number; palette?: Uint8Array} = {},
): Uint8Array {
  const chunk = (name: string, data: Uint8Array) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(data.length);
    header.write(name, 4);
    return Buffer.concat([header, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = opts.bitDepth ?? 8;
  ihdr[9] = opts.colorType ?? 6;
  const compressed = deflateSync(pixels);
  const chunks = [
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
  ];
  if (opts.palette != null) {
    chunks.push(chunk('PLTE', opts.palette));
  }
  chunks.push(
    chunk('IDAT', compressed.subarray(0, 5)),
    chunk('IDAT', compressed.subarray(5)),
    chunk('IEND', new Uint8Array()),
  );
  return Buffer.concat(chunks);
}

describe('PNG QR image decoder', () => {
  it('reads scanlines split across IDAT chunks', () => {
    const img = decodePng(png(1, 1, Uint8Array.of(0, 1, 2, 3, 255)));
    expect(img).toEqual({width: 1, height: 1, rgba: Uint8ClampedArray.of(1, 2, 3, 255)});
  });

  it('decodes 1-bit grayscale and 4-bit indexed QR PNGs', () => {
    // 2x1 1-bit grayscale: filter=0, bits=10xxxxxx -> [white, black]
    const gray1 = decodePng(
      png(2, 1, Uint8Array.of(0, 0b1000_0000), {bitDepth: 1, colorType: 0}),
    );
    expect(gray1).toEqual({
      width: 2,
      height: 1,
      rgba: Uint8ClampedArray.of(255, 255, 255, 255, 0, 0, 0, 255),
    });

    // 2x1 4-bit indexed: palette [red, blue], filter=0, nibbles=0x01
    const idx4 = decodePng(
      png(2, 1, Uint8Array.of(0, 0x01), {
        bitDepth: 4,
        colorType: 3,
        palette: Uint8Array.of(255, 0, 0, 0, 0, 255),
      }),
    );
    expect(idx4).toEqual({
      width: 2,
      height: 1,
      rgba: Uint8ClampedArray.of(255, 0, 0, 255, 0, 0, 255, 255),
    });
  });

  it('rejects oversized dimensions', () => {
    expect(decodePng(png(60_000, 60_000, new Uint8Array()))).toBeNull();
  });

  it('rejects inflated data larger than the declared scanlines', () => {
    expect(decodePng(png(1, 1, new Uint8Array(1024 * 1024)))).toBeNull();
  });
});
