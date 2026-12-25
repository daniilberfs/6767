import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './http.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const FORMATS = {
  png: {
    ext: 'png',
    matches(buffer) {
      return (
        buffer.length > 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    },
  },
  jpeg: {
    ext: 'jpg',
    matches(buffer) {
      return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    },
  },
  gif: {
    ext: 'gif',
    matches(buffer) {
      if (buffer.length < 6) return false;
      const signature = buffer.subarray(0, 6).toString('ascii');
      return signature === 'GIF87a' || signature === 'GIF89a';
    },
  },
  webp: {
    ext: 'webp',
    matches(buffer) {
      if (buffer.length < 12) return false;
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    },
  },
};

/**
 * Принимает изображение в виде data URL, проверяет сигнатуру файла
 * и сохраняет его в папку загрузок. SVG не принимается из соображений безопасности.
 */
export function saveDataUrl(dataUrl, uploadsDir) {
  if (typeof dataUrl !== 'string') {
    throw new HttpError(422, 'Файл изображения не передан', 'validation_error');
  }
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([a-zA-Z0-9+/=\r\n]+)$/.exec(dataUrl);
  if (!match) {
    throw new HttpError(422, 'Поддерживаются только изображения PNG, JPG, WebP и GIF', 'validation_error');
  }
  const declared = match[1] === 'jpg' ? 'jpeg' : match[1];
  const format = FORMATS[declared];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    throw new HttpError(422, 'Файл изображения пуст', 'validation_error');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Изображение слишком большое: максимум 5 МБ', 'payload_too_large');
  }
  if (!format || !format.matches(buffer)) {
    throw new HttpError(422, 'Содержимое файла не похоже на выбранный формат изображения', 'validation_error');
  }

  fs.mkdirSync(uploadsDir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${format.ext}`;
  fs.writeFileSync(path.join(uploadsDir, filename), buffer);
  return {
    url: `/uploads/${filename}`,
    filename,
    size: buffer.length,
  };
}
