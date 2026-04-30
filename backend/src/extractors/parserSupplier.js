/**
 * Supplier name extraction from document text.
 */

const BRACKET_PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' };

function stripBrackets(s) {
  let str = s.trim();
  while (str.length >= 2 && BRACKET_PAIRS[str[0]] && str[str.length - 1] === BRACKET_PAIRS[str[0]]) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

// ── Keyword Lists ───────────────────────────────────────────────────────────

const LABELS = ['supplier', 'vendor', 'from', 'seller', 'sold\\s*by'];

const RECIPIENTS = [
  'invoice\\s*to', 'bill(?:ing|ed)?\\s*to', 'ship(?:ping|ped)?\\s*to',
  'sold\\s*to', 'deliver(?:y)?\\s*to', 'customer', 'client', 'consignee', 'buyer'
];

const STOPWORDS = [
  'invoice', 'receipt', 'purchase\\s+order', 'sub\\s*total', 'sub-total',
  'grand\\s+total', 'net\\s+total', 'total', 'tax', 'vat', 'discount', 'balance',
  'amount\\s+(?:due|paid)', 'date', 'dated', 'issued', 'due', 'number', 'no\\.?',
  'num', 'ref', 'reference', 'bank', 'account', 'a\\/c', 'swift', 'iban', 'routing',
  'page', 'thank', 'regards', 'terms', 'conditions', 'notes', 'phone', 'tel', 'fax',
  'email', 'website', 'www\\.', 'http', 'trn', 'gstin', 'pan', 'qty', 'quantity',
  'price', 'amount', 'rate', 'description', 'details', 'category', 'categories',
  'item', 'payment', 'method'
];

const SUFFIXES = [
  'ltd', 'inc', 'corp(?:oration)?', 'co\\.', 'company', 'companies', 'llc', 'gmbh',
  'd\\.o\\.o', 's\\.r\\.o', 's\\.a\\.', 'n\\.v\\.', 'b\\.v\\.', 'pvt', 'pty', 'plc',
  'llp', 'lp', 'ag', 'kg', 'sas', 'spa', '&\\s*co', '&\\s*sons', '&\\s*partners',
  'industries', 'enterprises', 'holdings', 'trading', 'associates', 'solutions'
];

// Helper to turn arrays into a Case-Insensitive Regex
const toRegex = (arr, boundary = true) =>
  new RegExp(boundary ? `\\b(?:${arr.join('|')})\\b` : `(?:${arr.join('|')})`, 'i');

const RECIPIENT_LABEL_RE = toRegex(RECIPIENTS);
const SUPPLIER_STOPWORD_RE = toRegex(STOPWORDS);
const COMPANY_SUFFIX_RE = toRegex(SUFFIXES);

// Combined label matcher for "Label: value", "Label - value", or just "Label value"
const SUPPLIER_LABEL_MATCH_RE = new RegExp(`^(?:${LABELS.join('|')})\\s*[:\\-]?\\s+(.+)$`, 'i');

// ── Helpers ─────────────────────────────────────────────────────────────────

// We don't want to mix buyer and supplier, that's why we skip 5 buyer lines (address and information)
function supplierSkipZones(lines) {
  const zones = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (RECIPIENT_LABEL_RE.test(lines[i])) {
      for (let j = i; j < Math.min(i + 5, lines.length); j++) {
        zones.add(j);
      }
    }
  }
  return zones;
}

function isSupplierCandidate(line) {
  const clean = line.trim();
  if (clean.length < 3) return false;

  const hasLetters = /[A-Za-z]{2,}/.test(clean);
  const isStopword = SUPPLIER_STOPWORD_RE.test(clean);

  // OCR artifact check: short lines in ALL CAPS with no punctuation are often noise
  const isSuspiciousAllCaps = clean === clean.toUpperCase() &&
    clean.split(/\s+/).length <= 3 &&
    !clean.includes(',') &&
    !clean.includes('.');

  return hasLetters && !isStopword && !isSuspiciousAllCaps;
}

// ── Main Extraction ──────────────────────────────────────────────────────────

export function extractSupplier(text) {
  const rawLines = text.split('\n');
  const lines = rawLines.map((l) => l.trim());

  // 1. Explicit labels ("Supplier: My Company")
  for (const l of lines) {
    const matched = l.match(SUPPLIER_LABEL_MATCH_RE);
    if (matched) {
      const candidate = stripBrackets(matched[1].trim());
      if (isSupplierCandidate(candidate)) return candidate;
    }
  }

  const skipZones = supplierSkipZones(lines);

  // 2. Company suffix in first 20 lines (e.g. "Google Inc")
  for (let i = 0; i < Math.min(20, lines.length); i++) {
    if (skipZones.has(i) || !lines[i]) continue;
    if (COMPANY_SUFFIX_RE.test(lines[i]) && isSupplierCandidate(lines[i])) {
      return stripBrackets(lines[i]);
    }
  }

  // 3. First plausible name in first 8 lines (fallback)
  for (let i = 0; i < Math.min(8, lines.length); i++) {
    if (skipZones.has(i) || !lines[i]) continue;
    if (isSupplierCandidate(lines[i])) {
      return stripBrackets(lines[i]);
    }
  }

  return null;
}
