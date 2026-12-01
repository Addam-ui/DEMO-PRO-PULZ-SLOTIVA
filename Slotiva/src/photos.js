import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { AppError, badRequest } from './errors.js';
import { rateLimit } from './http.js';

export const photoUploadLimit = 20 * 1024 * 1024;
export const photoRateLimit = rateLimit({ windowMs: 60_000, max: 24 });
const errors = {
  pixels: 'Fotografie má více než 25 megapixelů. Zkuste menší kopii.',
  format: 'Použijte HEIC, HEIF, JPG, PNG, WebP, GIF nebo AVIF.',
  decode: 'Fotografii se nepodařilo otevřít. Pokud jde v telefonu zobrazit, zkuste ji vyexportovat jako JPG nebo PNG.',
};

let uploadActive = false;
export function reservePhotoUpload(req, res, next) {
  if (!req.is('application/octet-stream') || (req.get('content-encoding') || 'identity') !== 'identity') {
    throw new AppError(415, 'Očekáván obrazový soubor.');
  }
  if (uploadActive) throw new AppError(429, 'Server právě zpracovává fotografii. Zkuste to za chvíli.');
  uploadActive = true;
  res.locals.releasePhotoUpload = () => { uploadActive = false; };
  res.once('close', res.locals.releasePhotoUpload);
  next();
}

export async function previewPhoto(req, res) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Vyberte fotografii.');
  const worker = new Worker(new URL('./photo-worker.js', import.meta.url), { workerData: req.body });
  res.off('close', res.locals.releasePhotoUpload);
  let timer;
  const stop = () => { void worker.terminate(); };
  res.once('close', stop);
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new AppError(422, 'Zpracování trvalo příliš dlouho. Zkuste menší kopii.')), 15_000);
      worker.once('message', resolve);
      worker.once('error', () => reject(badRequest(errors.decode)));
      worker.once('exit', () => reject(badRequest(errors.decode)));
    });
  } finally {
    clearTimeout(timer);
    res.off('close', stop);
    try { await worker.terminate(); }
    finally { res.locals.releasePhotoUpload(); }
  }
  if (result.error) throw new AppError(422, errors[result.error]);
  res.json(result);
}

export async function validateNewPhoto(value, limit, field) {
  if (value === undefined || value === null || value === '') return;
  const fail = () => badRequest('Obrázek je poškozený, příliš velký nebo není ve formátu JPG, PNG či WebP.', { field });
  const match = typeof value === 'string' && value.length <= limit &&
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw fail();
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.toString('base64') !== match[2]) throw fail();
  const signatures = { jpeg: 'ffd8ff', png: '89504e470d0a1a0a', webp: '52494646' };
  if (!bytes.subarray(0, 8).toString('hex').startsWith(signatures[match[1]])) throw fail();
  if (match[1] === 'webp' && bytes.toString('ascii', 8, 12) !== 'WEBP') throw fail();
  try {
    const image = sharp(bytes, { limitInputPixels: 4_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== match[1] || metadata.pages > 1) throw fail();
    await image.raw().toBuffer();
  } catch {
    throw fail();
  }
}
