/**
 * Routes files to the correct format-specific extractor.
 */
import path from 'node:path';
import { SUPPORTED_EXTENSIONS } from '../config/constants.js';
import { extractPdf } from './pdf.js';
import { extractImage } from './image.js';
import { extractCsv } from './csv.js';
import { extractTxt } from './txt.js';

export { SUPPORTED_EXTENSIONS };

export async function extract(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.pdf') return extractPdf(filePath);
  if (['.png', '.jpg', '.jpeg'].includes(ext)) return extractImage(filePath);
  if (ext === '.csv') return extractCsv(filePath);
  if (ext === '.txt') return extractTxt(filePath);

  throw new Error(`Unsupported file type: ${ext}`);
}
