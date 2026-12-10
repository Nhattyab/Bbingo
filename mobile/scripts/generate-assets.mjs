import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const assetsDir = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgbaPixels) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgbaPixels.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawBingoEmblem(size, transparentBackground, monochrome = false) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.36;
  const ringInnerR = size * 0.285;
  const coreR = size * 0.255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      let r = 23;
      let g = 37;
      let b = 84;
      let a = transparentBackground ? 0 : 255;

      if (!transparentBackground && !monochrome) {
        // Deep royal navy gradient background (#172554 -> #0F172A)
        const t = y / size;
        r = Math.round(23 * (1 - t) + 15 * t);
        g = Math.round(37 * (1 - t) + 23 * t);
        b = Math.round(84 * (1 - t) + 42 * t);
        a = 255;
      }

      if (dist <= outerR && dist >= ringInnerR) {
        if (monochrome) {
          r = 255; g = 255; b = 255; a = 255;
        } else {
          // Teal ring (#14B8A6)
          r = 20; g = 184; b = 166; a = 255;
        }
      } else if (dist < coreR) {
        if (monochrome) {
          // Cutout inner dots for notification icon
          const dotDist = Math.sqrt((dx) * (dx) + (dy) * (dy));
          if (dotDist < coreR * 0.42) {
            r = 255; g = 255; b = 255; a = 255;
          }
        } else {
          // Crisp white center ball with violet "B" accent star box
          const inCard = Math.abs(dx) < coreR * 0.56 && Math.abs(dy) < coreR * 0.56;
          if (inCard) {
            // 5x5 mini grid look
            const gx = Math.floor(((dx + coreR * 0.56) / (coreR * 1.12)) * 5);
            const gy = Math.floor(((dy + coreR * 0.56) / (coreR * 1.12)) * 5);
            const isCenter = gx === 2 && gy === 2;
            const isDiag = gx === gy || gx + gy === 4;
            if (isCenter) {
              r = 20; g = 184; b = 166; a = 255; // Teal FREE center
            } else if (isDiag) {
              r = 124; g = 58; b = 237; a = 255; // Royal Violet (#7C3AED)
            } else {
              r = 239; g = 246; b = 255; a = 255;
            }
          } else {
            r = 255; g = 255; b = 255; a = 255;
          }
        }
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return encodePngRgba(size, size, buf);
}

fs.writeFileSync(path.join(assetsDir, 'icon.png'), drawBingoEmblem(1024, false, false));
fs.writeFileSync(path.join(assetsDir, 'adaptive-icon.png'), drawBingoEmblem(1024, true, false));
fs.writeFileSync(path.join(assetsDir, 'splash-icon.png'), drawBingoEmblem(1024, true, false));
fs.writeFileSync(path.join(assetsDir, 'notification-icon.png'), drawBingoEmblem(96, true, true));

console.log('[generate-assets] Generated icon.png, adaptive-icon.png, splash-icon.png, notification-icon.png');
