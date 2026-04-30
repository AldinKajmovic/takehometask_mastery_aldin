/**
 * CSV extraction — uses csv-parse to read rows, then parser for metadata.
 */
import fs from 'node:fs';
import { parse as csvParse } from 'csv-parse/sync';
import { MAX_CSV_ROWS, MAX_CSV_CELL_LEN } from '../config/constants.js';
import { ExtractedDoc } from './schema.js';
import { parseText } from './parser.js';
import { lineItemsFromTable } from './parserTable.js';

export function extractCsv(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const rows = csvParse(content, { relax_column_count: true });

  if (rows.length > MAX_CSV_ROWS) {
    throw new Error('CSV exceeds size limits');
  }
  for (const row of rows) {
    if (row.some((cell) => cell.length > MAX_CSV_CELL_LEN)) {
      throw new Error('CSV cell length exceeds size limits');
    }
  }

  const doc = new ExtractedDoc({ sourceFormat: 'csv' });
  doc.lineItems = lineItemsFromTable(rows);

  if (doc.lineItems.length) {
    const totals = doc.lineItems.filter((li) => li.total != null).map((li) => li.total);
    if (totals.length) {
      doc.total = totals.reduce((a, b) => a + b, 0);
    }
  }

  const raw = rows.map((r) => r.join(',')).join('\n');
  parseText(raw, doc);
  return doc;
}
