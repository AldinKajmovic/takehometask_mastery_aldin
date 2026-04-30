/**
 * Table-aware line-item and summary extraction.
 */
import { LineItem } from './schema.js';

export function parseAmount(s) {
  if (s == null) return null;
  s = s.replace(/[^\d.,-]/g, '');
  if (!s) return null;

  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // Eu format 1.250,50
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US format 1,250.50
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      // 32,50 or 32,5
      s = s.replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  }

  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

function cleanDescription(s) {
  if (!s) return s;
  let cleaned = s.replace(/[(){}\[\]<>]/g, '');
  // Replace multiple spaces with a single space and remove leading/trailing symbols (spaces, dashes, colons, pipes, bullets)
  cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[\s\-:|·]+|[\s\-:|·]+$/g, '');
  return cleaned || null;
}

function tableColumns(header) {
  function col(...names) {
    for (const n of names) {
      for (let i = 0; i < header.length; i++) {
        if (header[i].includes(n)) return i;
      }
    }
    return null;
  }
  return {
    desc: col('desc', 'description', 'item', 'category', 'product'),
    qty: col('qty', 'quantity'),
    price: col('unit price', 'rate', 'price', 'cost'),
    total: col('amount', 'total'),
    discount: col('discount'),
  };
}

const keywords = [
  '(?:sub|grand|net|amount|balance)[\\s-]*total',
  'total',
  'tax',
  'vat',
  'discount',
  '(?:balance|amount)\\s*due'
];

const SUMMARY_ROW_RE = new RegExp(`\\b(?:${keywords.join('|')})\\b`, 'i');

// Look for description matching any of the keywords and then look entire row as fallback
function isSummaryRow(row, indexDesc) {
  if (indexDesc != null && indexDesc < row.length) {
    const descCell = (row[indexDesc] || '').trim().toLowerCase();
    if (SUMMARY_ROW_RE.test(descCell)) return true;
  }
  for (const cell of row) {
    if (cell && SUMMARY_ROW_RE.test(cell.toLowerCase())) return true;
  }
  return false;
}

export function lineItemsFromTable(rows) {
  if (!rows || !rows.length) return [];
  const header = rows[0].map((c) => (c || '').trim().toLowerCase());
  const cols = tableColumns(header);
  const { desc: iDesc, qty: iQty, price: iPrice, total: iTotal } = cols;

  const items = [];
  for (const row of rows.slice(1)) {
    if (!row || !row.length) continue;
    if (isSummaryRow(row, iDesc)) continue;

    const desc = iDesc != null && iDesc < row.length ? (row[iDesc] || '').trim() : null;
    const qty = iQty != null && iQty < row.length ? parseAmount(row[iQty]) : null;
    const price = iPrice != null && iPrice < row.length ? parseAmount(row[iPrice]) : null;
    const total = iTotal != null && iTotal < row.length ? parseAmount(row[iTotal]) : null;

    if (desc || qty || price || total) {
      items.push(new LineItem({
        description: cleanDescription(desc),
        quantity: qty,
        unitPrice: price,
        total,
      }));
    }
  }
  return items;
}

export function summaryFromTable(rows) {
  const out = { subtotal: null, tax: null, total: null, discount: null };
  if (!rows || !rows.length) return out;

  const header = rows[0].map((c) => (c || '').trim().toLowerCase());
  const cols = tableColumns(header);
  const { desc: iDesc, total: iTotal } = cols;

  function cellValue(row, idx) {
    if (idx == null || idx >= row.length) return null;
    return parseAmount(row[idx]);
  }

  for (const row of rows.slice(1)) {
    if (!row || !row.length) continue;
    let descCell = '';
    if (iDesc != null && iDesc < row.length) {
      descCell = (row[iDesc] || '').trim().toLowerCase();
    }
    const joined = row.map((c) => c || '').join(' ').toLowerCase();
    const marker = descCell || joined;
    let val = cellValue(row, iTotal);
    if (val == null) {
      const nums = row.filter((c) => c && /\d/.test(c));
      val = nums.length ? parseAmount(nums[nums.length - 1]) : null;
    }
    if (val == null) continue;

    if (/\bsub[\s-]*total\b/.test(marker)) {
      if (out.subtotal == null) out.subtotal = val;
    } else if (/\b(?:grand\s*total|net\s*total|total\s*due|total)\b/.test(marker)) {
      out.total = val;
    } else if (/\b(?:vat|tax)\b/.test(marker) && !marker.includes('rate') && !marker.includes('%')) {
      if (out.tax == null) out.tax = val;
    } else if (/\bdiscount\b/.test(marker)) {
      if (out.discount == null) out.discount = val;
    }
  }
  return out;
}
