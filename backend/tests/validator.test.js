/**
 * Validator unit tests.
 * Ported from test_validator.py — pure logic, no DB needed.
 */
import { validate, checkDuplicate, normalizeDateInput } from '../src/validator/index.js';

describe('Validator', () => {
  const validDoc = {
    documentType: 'invoice',
    supplier: 'ACME Corp',
    documentNumber: 'INV-001',
    issueDate: '2025-01-15',
    dueDate: '2025-02-15',
    currency: 'USD',
    subtotal: 100,
    tax: 10,
    discount: 0,
    total: 110,
    lineItems: [
      { description: 'Widget', quantity: 2, unitPrice: 50, total: 100 },
    ],
    rawText: '',
  };

  test('valid document has no errors', () => {
    const issues = validate(validDoc);
    const errors = issues.filter((i) => i.severity === 'error');
    expect(errors).toHaveLength(0);
  });

  test('missing required fields generates errors', () => {
    const doc = { ...validDoc, supplier: null, currency: '' };
    const issues = validate(doc);
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('missing_field');
  });

  test('missing line items generates error', () => {
    const doc = { ...validDoc, lineItems: [] };
    const issues = validate(doc);
    expect(issues.some((i) => i.code === 'missing_line_items')).toBe(true);
  });

  test('line item math mismatch', () => {
    const doc = {
      ...validDoc,
      lineItems: [{ description: 'X', quantity: 2, unitPrice: 50, total: 999 }],
    };
    const issues = validate(doc);
    expect(issues.some((i) => i.code === 'line_total_mismatch')).toBe(true);
  });

  test('total mismatch (subtotal + tax - discount != total)', () => {
    const doc = { ...validDoc, subtotal: 100, tax: 10, discount: 0, total: 999 };
    const issues = validate(doc);
    expect(issues.some((i) => i.code === 'total_mismatch')).toBe(true);
  });

  test('due date before issue date', () => {
    const doc = { ...validDoc, issueDate: '2025-06-15', dueDate: '2025-01-01' };
    const issues = validate(doc);
    expect(issues.some((i) => i.code === 'due_before_issue')).toBe(true);
  });

  test('non-positive quantity warning', () => {
    const doc = {
      ...validDoc,
      lineItems: [{ description: 'X', quantity: -1, unitPrice: 50, total: -50 }],
    };
    const issues = validate(doc);
    expect(issues.some((i) => i.code === 'non_positive_qty' && i.severity === 'warning')).toBe(true);
  });
});

describe('checkDuplicate', () => {
  test('detects duplicate document number', () => {
    const doc = { documentNumber: 'INV-001' };
    const issue = checkDuplicate(doc, ['INV-001', 'INV-002']);
    expect(issue).not.toBeNull();
    expect(issue.code).toBe('duplicate_document_number');
  });

  test('no duplicate for unique number', () => {
    const doc = { documentNumber: 'INV-999' };
    const issue = checkDuplicate(doc, ['INV-001', 'INV-002']);
    expect(issue).toBeNull();
  });

  test('no duplicate when documentNumber is null', () => {
    const issue = checkDuplicate({ documentNumber: null }, ['INV-001']);
    expect(issue).toBeNull();
  });
});

describe('normalizeDateInput', () => {
  test('normalizes ISO date', () => {
    expect(normalizeDateInput('2025-01-15')).toBe('2025-01-15');
  });

  test('normalizes M/D/YYYY', () => {
    expect(normalizeDateInput('01/15/2025')).toBe('2025-01-15');
  });

  test('returns null for invalid date', () => {
    expect(normalizeDateInput('not-a-date')).toBeNull();
  });

  test('returns null for null input', () => {
    expect(normalizeDateInput(null)).toBeNull();
  });
});
