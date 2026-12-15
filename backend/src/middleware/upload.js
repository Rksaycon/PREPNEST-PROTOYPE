import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { AppError } from '../errors.js';

const hazardDir = path.join(config.uploadDir, 'hazards');
const imageTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
]);

await fs.mkdir(hazardDir, { recursive: true });

export const hazardImageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, hazardDir),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${imageTypes.get(file.mimetype)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, parts: 10 },
  fileFilter: (_req, file, callback) => {
    if (!imageTypes.has(file.mimetype)) return callback(new AppError(400, 'Upload a JPG or PNG image.'));
    callback(null, true);
  },
}).single('image');

export async function verifyUploadedImage(file) {
  if (!file) return null;
  const handle = await fs.open(file.path, 'r');
  try {
    const header = Buffer.alloc(8);
    const { bytesRead } = await handle.read(header, 0, 8, 0);
    const png = bytesRead >= 8 && header.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const matchesMime = (file.mimetype === 'image/png' && png) || (file.mimetype === 'image/jpeg' && jpeg);
    if (!matchesMime) {
      await fs.unlink(file.path).catch(() => {});
      throw new AppError(400, 'The uploaded file is not a valid JPG or PNG image.');
    }
    return `hazards/${path.basename(file.filename)}`;
  } finally {
    await handle.close();
  }
}

export async function removeStoredImage(storageKey) {
  if (!storageKey) return;
  const filePath = resolveStoredImage(storageKey);
  await fs.unlink(filePath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

export function resolveStoredImage(storageKey) {
  if (typeof storageKey !== 'string' || !/^hazards\/[a-f0-9-]+\.(png|jpg)$/.test(storageKey)) {
    throw new AppError(404, 'The image is not available.');
  }
  const target = path.resolve(config.uploadDir, storageKey);
  const root = `${path.resolve(config.uploadDir)}${path.sep}`;
  if (!target.startsWith(root)) throw new AppError(404, 'The image is not available.');
  return target;
}
