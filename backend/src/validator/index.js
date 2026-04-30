/**
 * Validation engine
 */
import { parseAmount } from '../extractors/parser.js';

const EPS = 0.01;
const TAXABLE_RE = /\btaxable\b[^0-9-]{0,30}?([\d.,]+)/im; // Taxable followed by 30 chars that are not numbers or "-"" sign then captures number
const TAX_RATE_RE = /\btax\s*rate\b[^0-9-]{0,30}?([\d.,]+)/im;

const REQUIRED_FIELDS = [
  'documentType', 'supplier', 'documentNumber', 'issueDate',
  'dueDate', 'currency', 'subtotal', 'tax', 'total',
];

const FIELD_LABELS = {
  documentType: 'Document Type',
  supplier: 'Supplier',
  documentNumber: 'Document Number',
  issueDate: 'Issue Date',
  dueDate: 'Due Date',
  currency: 'Currency',
  subtotal: 'Subtotal',
  tax: 'Tax',
  total: 'Total',
  lineItems: 'Line Items',
};

function amountsMatch(a, b) { return Math.abs(a - b) <= EPS; }

function makeIssue(code, severity, message, field = null) {
  return { code, severity, message, field };
}

const DATE_FORMATS = ['%Y-%m-%d', '%m/%d/%Y', '%d/%m/%Y', '%Y/%m/%d'];

const MONTHS_MAP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function parseFlexibleDate(dateString) {
  if (!dateString) return null;
  // Try YYYY-MM-DD, MM/DD/YYYY, YYYY/MM/DD.
  const patterns = [
    /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
  ];
  for (const pattern of patterns) {
    const match = dateString.match(pattern);
    if (match) {
      const nums = match.slice(1).map(Number);
      let year, month, day;
      if (nums[0] >= 1000) { [year, month, day] = nums; }
      else { [month, day, year] = nums; }
      const dt = new Date(year, month - 1, day); // Zero index for months
      if (dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day) return dt;
    }
  }
  return null;
}

function invalidDateIssue(field, raw) {
  const label = (FIELD_LABELS[field] || field).toLowerCase();
  return makeIssue('invalid_date', 'error', `Invalid ${label}: ${raw}`, field);
}

// ── Rule: Missing fields ────────────────────────────────────────────────────

function checkMissing(doc) {
  const issues = [];
  for (const field of REQUIRED_FIELDS) {
    const value = doc[field];
    if (value == null || (typeof value === 'string' && !value.trim())) {
      const label = FIELD_LABELS[field] || field.replace(/_/g, ' ');
      issues.push(makeIssue('missing_field', 'error', `Missing required field: ${label}`, field));
    }
  }
  if (!doc.lineItems || !doc.lineItems.length) {
    issues.push(makeIssue('missing_line_items', 'error', 'No line items detected', 'lineItems'));
  }
  return issues;
}

// ── Rule: Date checks ───────────────────────────────────────────────────────

function checkDates(doc) {
  const issues = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const issueD = parseFlexibleDate(doc.issueDate);
  const dueD = parseFlexibleDate(doc.dueDate);

  if (doc.issueDate && !issueD) issues.push(invalidDateIssue('issueDate', doc.issueDate));
  if (doc.dueDate && !dueD) issues.push(invalidDateIssue('dueDate', doc.dueDate));

  if (issueD && issueD > today) {
    issues.push(makeIssue('future_issue_date', 'error', `Issue date is in the future: ${doc.issueDate}`, 'issueDate'));
  }
  if (issueD && dueD && dueD < issueD) {
    issues.push(makeIssue('due_before_issue', 'error', 'Due date is earlier than issue date', 'dueDate'));
  }
  return issues;
}

// ── Rule: Line item math ────────────────────────────────────────────────────

function checkLineItems(doc) {
  const issues = [];
  const items = doc.lineItems || [];
  for (let i = 0; i < items.length; i++) {
    const li = items[i];
    if (li.quantity != null && li.unitPrice != null && li.total != null) {
      const expected = li.quantity * li.unitPrice;
      if (!amountsMatch(expected, li.total)) {
        issues.push(makeIssue(
          'line_total_mismatch', 'error',
          `Line ${i + 1}: qty × unit_price = ${expected} but total is ${li.total}`,
          `lineItems.${i}.total`,
        ));
      }
    }
    if (li.quantity != null && li.quantity <= 0) {
      issues.push(makeIssue('non_positive_qty', 'warning', `Line ${i + 1}: non-positive quantity`, `lineItems.${i}.quantity`));
    }
  }
  return issues;
}

// ── Rule: Totals math ───────────────────────────────────────────────────────

function checkTotals(doc) {
  const issues = [];
  const lineTotals = (doc.lineItems || []).filter((li) => li.total != null).map((li) => li.total);

  if (doc.subtotal != null && lineTotals.length) {
    const s = lineTotals.reduce((a, b) => a + b, 0);
    if (!amountsMatch(s, doc.subtotal)) {
      issues.push(makeIssue('subtotal_mismatch', 'warning', `Sum of line totals is ${s} but subtotal is ${doc.subtotal}`, 'subtotal'));
    }
  }

  if (doc.subtotal != null && doc.tax != null && doc.total != null) {
    const discount = doc.discount || 0;
    const expected = (doc.subtotal + doc.tax) - discount;
    if (!amountsMatch(expected, doc.total)) {
      issues.push(makeIssue(
        'total_mismatch', 'error',
        `subtotal + tax - discount = ${expected} but total is ${doc.total}`,
        'total',
      ));
    }
  }
  return issues;
}

// ── Rule: Tax calculation check ─────────────────────────────────────────────

function checkTaxCalculation(doc) {
  const issues = [];
  if (doc.tax == null || !doc.rawText) return issues;

  const taxableMatch = doc.rawText.match(TAXABLE_RE);
  const taxRateMatch = doc.rawText.match(TAX_RATE_RE);
  if (!taxableMatch || !taxRateMatch) return issues;

  const taxable = parseAmount(taxableMatch[1]);
  const rate = parseAmount(taxRateMatch[1]);
  if (taxable == null || rate == null) return issues;

  const rateFraction = rate > 1 ? rate / 100 : rate;
  const expected = taxable * rateFraction;
  if (!amountsMatch(expected, doc.tax)) {
    issues.push(makeIssue(
      'tax_calculation_mismatch', 'error',
      `Tax should be taxable × rate (${taxable} × ${(rateFraction * 100).toFixed(3)}% = ${expected}) but is ${doc.tax}`,
      'tax',
    ));
  }
  return issues;
}

// ── Public API ──────────────────────────────────────────────────────────────

export function validate(doc) {
  return [
    ...checkMissing(doc),
    ...checkDates(doc),
    ...checkLineItems(doc),
    ...checkTotals(doc),
    ...checkTaxCalculation(doc),
  ];
}

export function checkDuplicate(doc, existingNumbers) {
  if (!doc.documentNumber) return null;
  const existing = existingNumbers instanceof Set ? existingNumbers : new Set(existingNumbers);
  if (existing.has(doc.documentNumber)) {
    return makeIssue(
      'duplicate_document_number', 'error',
      `Document number ${doc.documentNumber} already exists`,
      'documentNumber',
    );
  }
  return null;
}

export function normalizeDateInput(s) {
  const d = parseFlexibleDate(s);
  if (!d) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
