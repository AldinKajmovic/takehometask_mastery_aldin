/**
 * Image OCR extraction using sharp for preprocessing and tesseract.js for OCR.
 */
import sharp from 'sharp';
import { MAX_IMAGE_PIXELS } from '../config/constants.js';
import { ExtractedDoc } from './schema.js';
import { parseText } from './parser.js';

async function preprocess(filePath) {
  const metadata = await sharp(filePath).metadata();
  const pixels = (metadata.width || 0) * (metadata.height || 0);
  if (pixels > MAX_IMAGE_PIXELS) {
    throw new Error('Image exceeds maximum pixel count');
  }

  let pipeline = sharp(filePath).rotate().greyscale();

  // Upscale small images so chars are big enough for the LSTM (~30 px x-height
  // is the sweet spot). Scale relative to the smaller side, capped to avoid
  // ballooning huge inputs.
  const minSide = Math.min(metadata.width || 0, metadata.height || 0) || 1;
  if (minSide < 1500) {
    const factor = Math.min(4, Math.max(2, Math.ceil(1500 / minSide)));
    pipeline = pipeline.resize({
      width: Math.round((metadata.width || 0) * factor),
      height: Math.round((metadata.height || 0) * factor),
      fit: 'fill',
      kernel: 'lanczos3',
    });
  }

  // Soft contrast boost + mild sharpen. We deliberately avoid a hard
  // `.threshold()` here because binarising loses anti-aliased edges that
  // Tesseract's LSTM relies on, especially for thin/serif fonts in receipts.
  pipeline = pipeline
    .normalise()
    .linear(1.15, -10)
    .median(1)
    .sharpen({ sigma: 1 });

  return pipeline.png().toBuffer();
}

export async function extractImage(filePath) {
  let text = '';
  let worker = null;
  try {
    const processed = await preprocess(filePath);
    const Tesseract = await import('tesseract.js');
    worker = await Tesseract.createWorker('eng');
    // PSM 6 = "Assume a single uniform block of text", which matches receipts
    // and invoices much better than the default auto mode (which often
    // mis-segments tabular layouts). OEM 1 forces the LSTM engine.
    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      tessedit_ocr_engine_mode: '1',
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    });
    const { data } = await worker.recognize(processed);
    text = data.text || '';
  } catch (err) {
    console.warn(`OCR failed for ${filePath}: ${err.message}`);
  } finally {
    if (worker) {
      try { await worker.terminate(); } catch { /* ignore */ }
    }
  }

  const doc = new ExtractedDoc({ sourceFormat: 'image' });
  parseText(text, doc);
  return doc;
}
