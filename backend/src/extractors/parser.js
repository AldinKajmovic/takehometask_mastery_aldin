/**
 * Parses normalized text/markdown into the ExtractedDoc schema.
 */
import { ExtractedDoc, LineItem } from './schema.js';
import { extractSupplier } from './parserSupplier.js';
import { parseAmount } from './parserTable.js';

// Re-export parseAmount so other modules can import from parser.
export { parseAmount };

const LABEL_FUZZY_THRESHOLD = 0.7;

const CURRENCY_CODES = new Set([
  'EUR', 'USD', 'BAM', 'GBP', 'CHF', 'AED', 'CAD', 'AUD'
]);

const CURRENCY_SYMBOLS = { '$': 'USD', '€': 'EUR', '£': 'GBP', 'KM': 'BAM' };

const MONTH_NAMES = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
const DATE_REGEX = new RegExp(
  '\\b(' +
  '\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}' +
  '|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}' +
  '|\\d{1,2}[\\s./-]+' + MONTH_NAMES + '[\\s./-]+\\d{2,4}' +
  '|' + MONTH_NAMES + '[\\s./-]+\\d{1,2},?[\\s./-]+\\d{2,4}' +
  ')\\b', 'gi'
);

const BRACKET_PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' };

function stripBrackets(s) {
  let str = s.trim();
  while (str.length >= 2 && BRACKET_PAIRS[str[0]] && str[str.length - 1] === BRACKET_PAIRS[str[0]]) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

function cleanDescription(s) {
  if (!s) return s;
  let cleaned = stripBrackets(s);
  cleaned = cleaned.replace(/[(){}\[\]<>]/g, '');
  // Replace multiple spaces with a single space and remove leading/trailing symbols (spaces, dashes, colons, pipes, bullets)
  cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[\s\-:|·]+|[\s\-:|·]+$/g, '');
  return cleaned || null;
}

// ── Document type detection ─────────────────────────────────────────────────

function detectDocType(text) {
  const t = text.toLowerCase();
  // po_2 example where it would satisfy the regex 
  if (t.includes('purchase order') || /\bpo[-_\s]?\d/.test(t)) return 'purchase_order';
  if (t.includes('invoice') || /\binv[-_\s]?\d/.test(t)) return 'invoice';
  return null;
}

// ── Document number extraction ──────────────────────────────────────────────

const LABELS = 'invoice|number|po|order|bill|ref|receipt';
const SEPARATORS = '\\s*(?:no\\.?|#)?\\s*[:#]?\\s*';
const NUMBER_PATTERN = '([A-Z]{0,5}-?\\d{2,})';
const DOC_NUMBER_LABEL_RE = new RegExp(`(?:${LABELS})${SEPARATORS}${NUMBER_PATTERN}`, 'i');

const PREFIXES = 'INV|PO|TXT|BILL|ORD|REC';
const TOKEN_PATTERN = `\\b((?:${PREFIXES})-?\\d+)\\b`;
const DOC_NUMBER_TOKEN_RE = new RegExp(TOKEN_PATTERN, 'i');

const TAX_LABELS = 'trn|tax\\s*id|gstin|vat\\s*(?:reg(?:istration)?(?:\\s*no\\.?)?)?';
const TAX_SEPARATORS = '\\s*[:#]?\\s*';
const TAX_PATTERN = '([A-Z0-9][A-Z0-9\\-]{5,})';

const TAX_ID_RE = new RegExp(`\\b(?:${TAX_LABELS})${TAX_SEPARATORS}${TAX_PATTERN}`, 'i');

function extractDocumentNumber(text) {
  let m = text.match(DOC_NUMBER_LABEL_RE);
  if (m) {
    const candidate = stripBrackets(m[1].trim());
    if (/\d/.test(candidate)) return candidate;
  }
  m = text.match(DOC_NUMBER_TOKEN_RE);
  if (m) return stripBrackets(m[1].trim());
  m = text.match(TAX_ID_RE);
  if (m) return stripBrackets(m[1].trim());
  return null;
}

// ── Currency detection ──────────────────────────────────────────────────────

function detectCurrency(text) {
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`\\b${code}\\b`).test(text)) return code;
  }
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (text.includes(symbol)) return code;
  }
  return null;
}

// ── Date parsing ────────────────────────────────────────────────────────────

const MONTHS_MAP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function twoDigitYear(n) { return n < 100 ? n + 2000 : n; }

function isoOrNone(year, month, day) {
  try {
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  } catch { return null; }
}

function normalizeDate(s) {
  if (!s) return null;
  s = s.trim().replace(/[,.;]+$/, '');

  const dm = s.match(new RegExp(DATE_REGEX.source, 'i'));
  if (!dm) return null;
  let raw = dm[1].replace(/,$/, '');

  // ISO YYYY-MM-DD
  let isoM = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoM) {
    const [, y, mo, d] = isoM.map(Number);
    return isoOrNone(y, mo, d);
  }

  // Tokenize
  const parts = raw.split(/[./\s,-]+/).filter(Boolean);
  if (parts.length !== 3) return null;
  const [a, b, c] = parts;

  // Month-name forms
  const aLow = a.toLowerCase().slice(0, 3);
  const bLow = b.toLowerCase().slice(0, 3);
  if (MONTHS_MAP[bLow]) {
    const day = parseInt(a, 10);
    const year = twoDigitYear(parseInt(c, 10));
    if (!isNaN(day) && !isNaN(year)) return isoOrNone(year, MONTHS_MAP[bLow], day);
    return null;
  }
  if (MONTHS_MAP[aLow]) {
    const day = parseInt(b, 10);
    const year = twoDigitYear(parseInt(c, 10));
    if (!isNaN(day) && !isNaN(year)) return isoOrNone(year, MONTHS_MAP[aLow], day);
    return null;
  }

  // All-numeric
  const ai = parseInt(a, 10), bi = parseInt(b, 10);
  let ci = parseInt(c, 10);
  if (isNaN(ai) || isNaN(bi) || isNaN(ci)) return null;

  if (ai >= 1000) return isoOrNone(ai, bi, ci);
  ci = twoDigitYear(ci);
  if (bi > 12 && ai <= 12) return isoOrNone(ci, ai, bi);
  if (ai > 12 && bi <= 12) return isoOrNone(ci, bi, ai);
  return isoOrNone(ci, bi, ai);
}

// ── Footer truncation ───────────────────────────────────────────────────────

const FOOTER_SECTION_RE = /(?:terms\s*(?:&|and)?\s*conditions?|terms\s+of\s+service|thank\s+you|notes?:|authori[sz]ed\s+signat|signatory)/i;

function truncateAtFooter(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (FOOTER_SECTION_RE.test(lines[i])) {
      return lines.slice(0, i).join('\n');
    }
  }
  return text;
}

// ── Line item detection ─────────────────────────────────────────────────────

const LINE_ITEM_STOPWORDS = [
  'subtotal', 'sub total', 'sub-total', 'total', 'grand total',
  'tax', 'vat', 'discount', 'balance', 'amount due', 'amount paid',
  'payment', 'paid', 'change', 'tendered', 'due',
  'invoice no', 'invoice number', 'invoice #', 'po no', 'po number',
  'order no', 'order number', 'receipt no', 'ref no', 'reference',
  'trn', 'vat reg', 'tax id', 'gstin', 'pan',
  'phone', 'tel', 'fax', 'email', 'website', 'www.', 'http',
  'address', 'street', 'city', 'state', 'country', 'zip', 'postal',
  'date', 'issued', 'due date',
  'for ', 'authorised', 'signatory', 'signature',
  'thank', 'regards',
  'page ', 'page:', 'page no',
  'account', 'a/c', 'swift', 'iban', 'routing', 'bank ',
  'terms', 'conditions', 'notes:',
];

const LINE_ITEM_BOUNDARY_STOPWORDS = /\b(?:bank|a\/c|iban|swift|routing|account|terms|conditions|notes|signatory|signature|authorised|authorized|phone|tel|fax|email|website)\b/i;

function looksLikeLineItem(line) {
  const low = line.toLowerCase();
  if (LINE_ITEM_STOPWORDS.some((w) => low.includes(w))) return false;
  if (LINE_ITEM_BOUNDARY_STOPWORDS.test(line)) return false;
  if (!/[A-Za-z]{3,}/.test(line)) return false;
  // Exclude ("Invoice 12345", "Page 1") but
  // keep multi-number rows ("Service A 5 129 645").
  if (/^[A-Za-z\s:#\-]+\d[\d,.]*$/.test(line)) return false;
  if (/^\s*\d{1,2}\s*[.):\s]\s+[A-Za-z]/.test(line)) return false;
  return true;
}

// ── Fuzzy matching (Similar strings, minor variations) LCS ──────────────────────────────────────────────────────────

function fuzzyRatio(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  if (a === b) return 1.0;
  const len = Math.max(a.length, b.length);
  if (len === 0) return 1.0;
  // Simple character-level LCS ratio.
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return (2 * dp[m][n]) / (m + n);
}

// ── Summary block parsing ───────────────────────────────────────────────────

function summaryLabel(line) {
  const words = line.match(/[A-Za-z]+/g);
  if (!words) return null;
  const first = words[0].toLowerCase();
  const second = (words[1] || '').toLowerCase();

  if (first.startsWith('vat') || first === 'tax') {
    if (['rate', 'base', 'percent', 'percentage'].includes(second)) return null;
    return 'tax';
  }

  const phrase = `${first} ${second}`.trim();
  const subScore = Math.max(fuzzyRatio(first, 'subtotal'), fuzzyRatio(phrase, 'sub total'), fuzzyRatio(phrase, 'subtotal'));
  const totalScore = Math.max(fuzzyRatio(first, 'total'), fuzzyRatio(second, 'total'), fuzzyRatio(phrase, 'grand total'), fuzzyRatio(phrase, 'amount due'));
  const discScore = Math.max(fuzzyRatio(first, 'discount'), fuzzyRatio(first, 'disc'), fuzzyRatio(phrase, 'discount'));

  const best = Math.max(subScore, totalScore, discScore);
  if (best < LABEL_FUZZY_THRESHOLD) return null;
  if (best === subScore) return 'subtotal';
  if (best === discScore) return 'discount';
  return 'total';
}

const QTY_UNIT_RE = /\b\d+(?:\.\d+)?\s*(?:nos|pcs|pc|each|ea|qty|kg|hrs?|hours?|units?|pkts?|boxes?|sets?|items?)\b/gi;

function parseSummaryBlock(text, doc) {
  let taxSum = 0;
  let taxFound = false;
  let taxRatePct = null;

  for (let raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const label = summaryLabel(line);
    if (!label) continue;

    let candidate;
    if (label === 'tax') {
      const pctM = line.match(/(-?\d[\d.,]*)\s*%/);
      if (pctM && taxRatePct == null) taxRatePct = parseAmount(pctM[1]);
      candidate = line.replace(/-?\d[\d.,]*\s*%/g, '');
    } else {
      candidate = line;
    }
    candidate = candidate.replace(QTY_UNIT_RE, '');
    const numsRaw = candidate.match(/-?\d[\d.,]*/g) || [];
    const nums = numsRaw.map(parseAmount).filter((n) => n != null);
    if (!nums.length) continue;

    if (label === 'tax') {
      taxSum += nums[nums.length - 1];
      taxFound = true;
      continue;
    }
    const amount = Math.max(...nums);
    if (label === 'subtotal' && doc.subtotal == null) doc.subtotal = amount;
    else if (label === 'total' && doc.total == null) doc.total = amount;
    else if (label === 'discount' && doc.discount == null) doc.discount = amount;
  }

  if (taxFound && doc.tax == null) doc.tax = taxSum;
  if (doc.tax == null && taxRatePct != null && doc.subtotal != null) {
    doc.tax = Math.round(doc.subtotal * taxRatePct / 100 * 100) / 100;
  }
}

// ── Vertical row reconstruction ─────────────────────────────────────────────

function reconstructVerticalRows(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const descriptions = [];
  const amounts = [];
  let inDesc = false, inAmount = false;

  for (const l of lines) {
    const isNum = /^[\d.,]+$/.test(l);
    if (/description/i.test(l)) { inDesc = true; inAmount = false; continue; }
    if (/(?:amount|total|price)/i.test(l) && !['sub', 'tax'].some((x) => l.toLowerCase().includes(x))) {
      inAmount = true; inDesc = false; continue;
    }
    if (inDesc && !isNum && l.length > 3) descriptions.push(l);
    else if (inAmount && isNum) amounts.push(parseAmount(l));
  }

  if (descriptions.length && amounts.length && descriptions.length === amounts.length) {
    return descriptions.map((d, i) => new LineItem({ description: cleanDescription(d), total: amounts[i] }));
  }
  return [];
}

// ── Header-aware table extraction ───────────────────────────────────────────
//
// When the source text contains a recognisable "Description Qty Unit Price Total"
// header (common in PDFs and OCR'd images), we can split the rows that follow
// it deterministically by counting trailing numbers — much more reliable than
// the regex-based greedy fallback.

const TABLE_HEADER_RE = /\b(?:description|item|product|category|service|particulars?)\b/i;
const SUMMARY_TERM_RE = /^\s*(?:sub[\s-]*total|grand\s*total|net\s*total|total|tax|vat|discount|balance|amount\s*(?:due|paid))\b/i;

function detectHeaderColumns(line) {
  const low = line.toLowerCase();
  if (!TABLE_HEADER_RE.test(low)) return null;
  const order = [];
  const has = {
    qty: /\b(?:qty|quantity|count|hrs?|hours?)\b/.test(low),
    price: /\b(?:unit\s*price|unit\s*cost|rate|price|cost)\b/.test(low),
    total: /\b(?:amount|total|line\s*total|line\s*amount|sub[\s-]*total)\b/.test(low),
  };
  if (!(has.qty || has.price || has.total)) return null;
  const positions = [];
  if (has.qty) positions.push({ key: 'qty', idx: low.search(/\b(?:qty|quantity|count|hrs?|hours?)\b/) });
  if (has.price) positions.push({ key: 'price', idx: low.search(/\b(?:unit\s*price|unit\s*cost|rate|price|cost)\b/) });
  if (has.total) positions.push({ key: 'total', idx: low.search(/\b(?:amount|total|line\s*total|line\s*amount|sub[\s-]*total)\b/) });
  positions.sort((a, b) => a.idx - b.idx);
  for (const p of positions) order.push(p.key);
  return order;
}

const UNIT_TOKEN_RE = /^(?:nos|pcs|pc|each|ea|qty|kg|g|hrs?|hours?|units?|pkts?|boxes?|sets?|items?)$/i;
const PERCENT_TOKEN_RE = /^-?\d[\d.,]*%$/;
const NUM_TOKEN_RE = /^[$€£¥]?[\d.,]+$/;

function rowFromColumnOrder(line, order) {
  // Split off trailing tokens. e.g. "Service A 5 129 645" → desc="Service A", nums=[5,129,645].
  // Skip "noise" tokens (unit names like "each", percentage values like "20%")
  // that sit between the real numeric columns — they're column metadata, not
  // row values.
  const tokens = line.trim().split(/\s+/);
  const nums = [];
  while (tokens.length) {
    const last = tokens[tokens.length - 1];
    if (UNIT_TOKEN_RE.test(last) || PERCENT_TOKEN_RE.test(last)) {
      tokens.pop();
      continue;
    }
    if (!NUM_TOKEN_RE.test(last)) break;
    const tok = tokens.pop();
    const val = parseAmount(tok);
    if (val == null) {
      tokens.push(tok);
      break;
    }
    nums.unshift(val);
  }
  if (!nums.length) return null;
  const desc = tokens.join(' ').trim();
  if (!desc) return null;

  // Map numbers to columns. Trailing-aligned: if we have fewer numbers than
  // columns, fill from the right (total is most reliable).
  const slots = { qty: null, price: null, total: null };
  const pickedOrder = order.slice(-nums.length);
  for (let i = 0; i < pickedOrder.length; i++) {
    slots[pickedOrder[i]] = nums[i];
  }
  // If only total is captured but qty+price were captured into total/price slots
  // due to ambiguity, fix the math.
  if (slots.qty != null && slots.price != null && slots.total == null) {
    slots.total = Math.round(slots.qty * slots.price * 100) / 100;
  }
  return { description: desc, ...slots };
}

function lineItemsFromHeaderTable(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let headerIdx = -1;
  let order = null;
  for (let i = 0; i < lines.length; i++) {
    const o = detectHeaderColumns(lines[i]);
    if (o && o.length >= 2) { headerIdx = i; order = o; break; }
  }
  if (headerIdx === -1) return [];

  const items = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (SUMMARY_TERM_RE.test(line)) break;
    if (!looksLikeLineItem(line)) continue;
    const row = rowFromColumnOrder(line, order);
    if (!row) continue;

    let qty = row.qty;
    let unitPrice = row.price;
    if (qty != null && unitPrice != null && row.total != null) {
      const ord = pickQtyUnitOrder(String(qty), String(unitPrice), String(row.total));
      qty = ord.qty;
      unitPrice = ord.unitPrice;
    }
    items.push(new LineItem({
      description: cleanDescription(row.description),
      quantity: qty,
      unitPrice,
      total: row.total,
    }));
  }
  return items;
}

// ── Bracket line items ──────────────────────────────────────────────────────

const BRACKET_LINE_ITEM = /^\s*[[\({<]([^\])\}>]+)[\])\}>]\s+(?:[A-Za-z]{1,2}\s+)?[$€£¥]?\s*(-?\d[\d.,]*)\s*$/;

function bracketLineItems(text) {
  const items = [];
  for (const line of text.split('\n')) {
    const m = line.match(BRACKET_LINE_ITEM);
    if (!m) continue;
    const total = parseAmount(m[2]);
    if (total == null) continue;
    items.push(new LineItem({ description: cleanDescription(m[1]), total }));
  }
  return items;
}

// ── Greedy row extraction ───────────────────────────────────────────────────

function resolveDescription(inlineDesc, lines, idx, consumedTitles) {
  const inline = (inlineDesc || '').replace(/^[\s\-:|·\t]+|[\s\-:|·\t]+$/g, '');
  const prev = idx > 0 ? lines[idx - 1].trim() : '';
  const prevIdx = idx - 1;
  const prevIsTitle = (
    prev.length > 0 &&
    !consumedTitles.has(prevIdx) &&
    !/\d/.test(prev) &&
    prev.length >= 3 && prev.length <= 60 &&
    prev.split(/\s+/).length <= 8 &&
    looksLikeLineItem(prev)
  );

  if (prevIsTitle) {
    consumedTitles.add(prevIdx);
    if (!inline || inline.length < 5) return prev;
    if (/\blorem\s+ipsum\b/i.test(inline)) return prev;
    if (inline.length > 30) return prev;
    return `${prev} ${inline}`.trim();
  }
  return inline;
}

// Choose the qty/unit-price ordering whose math (qty × unit ≈ total) checks out.
// Falls back to the qty-first reading (typical invoice layout) when neither
// or both work, since most documents use "Description Qty Unit Total".
function pickQtyUnitOrder(a, b, total) {
  const aNum = parseAmount(a);
  const bNum = parseAmount(b);
  const tNum = parseAmount(total);
  if (aNum == null || bNum == null) return { qty: aNum, unitPrice: bNum };
  if (tNum == null) return { qty: aNum, unitPrice: bNum };
  const matchA = Math.abs(aNum * bNum - tNum) <= 0.02;
  const matchB = matchA; // commutative; placeholder for future asymmetric checks
  if (matchA) {
    // qty is usually a small integer; pick whichever number looks more qty-like.
    const aIsQtyLike = Number.isInteger(aNum) && aNum > 0 && aNum <= 10000;
    const bIsQtyLike = Number.isInteger(bNum) && bNum > 0 && bNum <= 10000;
    if (aIsQtyLike && !bIsQtyLike) return { qty: aNum, unitPrice: bNum };
    if (bIsQtyLike && !aIsQtyLike) return { qty: bNum, unitPrice: aNum };
    // Both integer-like: prefer the smaller one as qty (10 widgets at $50 is
    // far more common than 50 widgets at $10 in invoices, but tie-break to
    // the first column which on invoices is "Qty").
    return { qty: aNum, unitPrice: bNum };
  }
  // Math doesn't check out either way — fall back to invoice convention.
  void matchB;
  return { qty: aNum, unitPrice: bNum };
}

function extractGreedyRows(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const items = [];
  const consumedTitles = new Set();

  // "Service A 5 129 645" — three trailing numbers (qty, unit, total or price, qty, total).
  const triNumPattern = /(\$?\s*[\d.,]+)\s+(\$?\s*[\d.,]+)\s+(\$?\s*[\d.,]+)$/;
  const singlePricePattern = /(\$?\s*[\d.,]+)$/;
  const unitQtyPattern = /^(.+?)\s+(\d+(?:\.\d+)?)\s+(?:nos|pcs|pc|each|ea|qty|kg|hrs?|hours|units?|pkts?|boxes|set)\s+(\$?\s*[\d.,]+)(?:\s+(?:nos|pcs|pc|each|ea|qty|kg|hrs?|hours|units?|pkts?|boxes|set))?\s+(\$?\s*[\d.,]+)/i;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!looksLikeLineItem(l)) continue;

    let m = l.match(unitQtyPattern);
    if (m) {
      items.push(new LineItem({
        description: cleanDescription(resolveDescription(m[1], lines, i, consumedTitles)),
        quantity: parseAmount(m[2]),
        unitPrice: parseAmount(m[3]),
        total: parseAmount(m[4]),
      }));
      continue;
    }

    m = l.match(triNumPattern);
    if (m) {
      const desc = resolveDescription(l.slice(0, m.index), lines, i, consumedTitles);
      const order = pickQtyUnitOrder(m[1], m[2], m[3]);
      items.push(new LineItem({
        description: cleanDescription(desc),
        quantity: order.qty,
        unitPrice: order.unitPrice,
        total: parseAmount(m[3]),
      }));
      continue;
    }

    m = l.match(singlePricePattern);
    if (m) {
      const total = m[1];
      const desc = resolveDescription(l.slice(0, m.index), lines, i, consumedTitles);
      if (desc.length > 5) {
        items.push(new LineItem({ description: cleanDescription(desc), total: parseAmount(total) }));
      }
    }
  }
  return items;
}

// ── Main parse function ─────────────────────────────────────────────────────

export function parseText(text, doc = null) {
  // Basic OCR self-correction.
  text = text.replace(/\btota[lk1b!]\b/gi, 'Total');
  text = text.replace(/\bsub[- ]*tota[lk1b!]\b/gi, 'Subtotal');

  doc = doc || new ExtractedDoc();
  doc.rawText = text;

  if (!doc.documentType) doc.documentType = detectDocType(text);
  if (!doc.supplier) doc.supplier = extractSupplier(text);
  if (!doc.documentNumber) doc.documentNumber = extractDocumentNumber(text);

  // Issue date — excludes "due date" via negative lookbehind.
  if (!doc.issueDate) {
    const m = text.match(/(?<!due\s)\b(?:issue\s*date|invoice\s*date|dated|date)\b\s*[:\-]?\s*([0-9a-z\s.,/-]{6,30})/i);
    if (m) doc.issueDate = normalizeDate(m[1]);
  }
  if (!doc.dueDate) {
    const m = text.match(/\bdue(?:\s*date)?\b\s*[:\-]?\s*([0-9a-z\s.,/-]{6,30})/i);
    if (m) doc.dueDate = normalizeDate(m[1]);
  }

  // Fallback: pick first date-like strings.
  if (!doc.issueDate || !doc.dueDate) {
    const allDates = [];
    DATE_REGEX.lastIndex = 0;
    let dm;
    while ((dm = DATE_REGEX.exec(text)) !== null) {
      const d = normalizeDate(dm[0]);
      if (d && !allDates.includes(d)) allDates.push(d);
    }
    if (!doc.issueDate && allDates.length) {
      const candidate = allDates[0];
      if (candidate !== doc.dueDate) doc.issueDate = candidate;
      else if (allDates.length > 1) doc.issueDate = allDates[1];
    }
    if (!doc.dueDate && allDates.length > 1) {
      for (const d of allDates.slice(1)) {
        if (d !== doc.issueDate) { doc.dueDate = d; break; }
      }
    }
  }

  if (!doc.currency) doc.currency = detectCurrency(text);

  // Summary extraction.
  const summaryText = truncateAtFooter(text);
  parseSummaryBlock(summaryText, doc);

  const GAP = '[^\\d\\n]{0,50}?';
  if (doc.subtotal == null) {
    const m = summaryText.match(new RegExp('(?:sub[\\s-]*tota[lk1b:|!])' + GAP + '([\\d.,]+)', 'i'));
    if (m) doc.subtotal = parseAmount(m[1]);
  }
  if (doc.tax == null) {
    const m = summaryText.match(new RegExp('\\btax\\b(?!\\s*(?:rate|base|percent))(?:\\s*\\([^)]*\\))?' + GAP + '([\\d.,]+)\\b(?!\\s*%)', 'i'));
    if (m) doc.tax = parseAmount(m[1]);
  }
  if (doc.discount == null) {
    const m = summaryText.match(new RegExp('disc(?:ount)?(?:\\s*\\d+%)?' + GAP + '([\\d.,]+)', 'i'));
    if (m) doc.discount = parseAmount(m[1]);
  }
  if (doc.total == null) {
    const matches = [...summaryText.matchAll(new RegExp('(?:grand\\s*)?tota[lk1b:|!]' + GAP + '([\\d.,]+)', 'gi'))];
    if (matches.length) doc.total = parseAmount(matches[matches.length - 1][1]);
  }

  // Line items.
  const itemText = truncateAtFooter(text);

  if (!doc.lineItems.length) doc.lineItems = lineItemsFromHeaderTable(itemText);
  if (!doc.lineItems.length) doc.lineItems = reconstructVerticalRows(itemText);
  if (!doc.lineItems.length) doc.lineItems = bracketLineItems(itemText);
  if (!doc.lineItems.length) doc.lineItems = extractGreedyRows(itemText);

  // Cleanup: drop items with no usable data.
  doc.lineItems = doc.lineItems.filter(
    (li) => (li.total != null && li.total > 0) || (li.quantity && li.unitPrice)
  );

  return doc;
}

export { normalizeDate as normalizeDateInput };
