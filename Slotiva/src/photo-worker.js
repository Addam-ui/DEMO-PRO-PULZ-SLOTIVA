import { parentPort, workerData } from 'node:worker_threads';
import sharp from 'sharp';

const pixelLimit = 25_000_000;
const options = { limitInputPixels: pixelLimit, failOn: 'warning' };
const heifBrands = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

function containerFormat(input) {
  if (input.length < 16 || input.toString('ascii', 4, 8) !== 'ftyp') return null;
  const end = input.readUInt32BE(0);
  if (end < 16 || end > Math.min(input.length, 4096)) return null;
  let heif = false;
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    if (offset === 12) continue;
    const brand = input.toString('ascii', offset, offset + 4);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (heifBrands.has(brand)) heif = true;
  }
  return heif ? 'heif' : null;
}

function rasterFormat(input) {
  if (input.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpeg';
  if (input.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (['GIF87a', 'GIF89a'].includes(input.toString('ascii', 0, 6))) return 'gif';
  if (input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function decodeHeif(input) {
  const { default: lib } = await import('libheif-js/wasm-bundle.js');
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(input);
  const image = images[0];
  if (!image) throw new Error('Empty HEIF');
  const width = image.get_width();
  const height = image.get_height();
  if (width < 1 || height < 1) throw new Error('Invalid dimensions');
  if (width * height > pixelLimit) return null;
  const pixels = await new Promise((resolve, reject) => {
    image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (result) => {
      if (result) resolve(result.data);
      else reject(new Error('Invalid HEIF pixels'));
    });
  });
  return sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } });
}

async function convert() {
  const input = Buffer.from(workerData);
  let image;
  const container = containerFormat(input);
  if (container === 'heif') {
    image = await decodeHeif(input);
    if (!image) return { error: 'pixels' };
  } else {
    const expected = container === 'avif' ? 'heif' : rasterFormat(input);
    if (!expected) return { error: 'format' };
    image = sharp(input, options);
    const metadata = await image.metadata();
    if (metadata.format !== expected || (expected === 'heif' && metadata.compression !== 'av1')) return { error: 'format' };
    if (metadata.width * (metadata.pageHeight || metadata.height) > pixelLimit) return { error: 'pixels' };
    image = image.autoOrient();
  }
  const bytes = await image.resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90 }).toBuffer();
  return { preview: `data:image/webp;base64,${bytes.toString('base64')}` };
}

try {
  parentPort.postMessage(await convert());
} catch (error) {
  parentPort.postMessage({ error: /pixel limit/i.test(error.message) ? 'pixels' : 'decode' });
}
