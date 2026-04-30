/**
 * Plain text extraction — reads file and passes to parser.
 */
import fs from 'node:fs';
import { ExtractedDoc } from './schema.js';
import { parseText } from './parser.js';

export function extractTxt(filePath) {
  const text = fs.readFileSync(filePath, 'utf-8');
  const doc = new ExtractedDoc({ sourceFormat: 'txt' });
  parseText(text, doc);
  return doc;
}
