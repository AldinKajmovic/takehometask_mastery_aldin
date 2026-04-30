/**
 * PDF text extraction using pdf-parse (v2 class API).
 */
import fs from 'node:fs';
import { MAX_PDF_PAGES } from '../config/constants.js';
import { ExtractedDoc } from './schema.js';
import { parseText } from './parser.js';

let _PDFParse;
async function getPDFParse() {
  if (!_PDFParse) {
    const mod = await import('pdf-parse');
    _PDFParse = mod.PDFParse || mod.default?.PDFParse || mod.default;
    if (typeof _PDFParse !== 'function') {
      throw new Error('Failed to load pdf-parse PDFParse class');
    }
  }
  return _PDFParse;
}

export async function extractPdf(filePath) {
  const PDFParse = await getPDFParse();
  const buffer = fs.readFileSync(filePath);

  const parser = new PDFParse({ data: buffer });
  let result;
  try {
    result = await parser.getText();
  } finally {
    if (typeof parser.destroy === 'function') {
      await parser.destroy().catch(() => { });
    }
  }

  const pageCount = result.total ?? result.pages?.length ?? 0;
  if (pageCount > MAX_PDF_PAGES) {
    throw new Error('PDF has too many pages');
  }

  const doc = new ExtractedDoc({ sourceFormat: 'pdf' });
  parseText(result.text || '', doc);
  return doc;
}
