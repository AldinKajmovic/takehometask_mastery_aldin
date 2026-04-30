/**
 * Extractor / parser unit tests.
 * Ported from test_extractors.py — tests the text parser without file I/O.
 */
import { parseText } from '../src/extractors/parser.js';
import { parseAmount } from '../src/extractors/parserTable.js';
import { lineItemsFromTable, summaryFromTable } from '../src/extractors/parserTable.js';
import { extractSupplier } from '../src/extractors/parserSupplier.js';

describe('parseAmount', () => {
  test('simple integer', () => expect(parseAmount('100')).toBe(100));
  test('decimal with dot', () => expect(parseAmount('1234.56')).toBe(1234.56));
  test('thousands comma', () => expect(parseAmount('1,234.56')).toBe(1234.56));
  test('European decimal comma', () => expect(parseAmount('1.234,56')).toBe(1234.56));
  test('single decimal comma', () => expect(parseAmount('123,45')).toBe(123.45));
  test('currency stripped', () => expect(parseAmount('$1,500.00')).toBe(1500));
  test('null input', () => expect(parseAmount(null)).toBeNull());
  test('empty string', () => expect(parseAmount('')).toBeNull());
});

describe('parseText', () => {
  test('extracts invoice metadata from text', () => {
    const text = `
      ACME Corp Ltd
      Invoice Number: INV-1234
      Date: 2025-01-15
      Due Date: 2025-02-15
      Currency: USD
      Subtotal: 190.00
      Tax: 19.00
      Total: 209.00
    `;
    const doc = parseText(text);
    expect(doc.supplier).toBe('ACME Corp Ltd');
    expect(doc.documentNumber).toBe('INV-1234');
    expect(doc.issueDate).toBe('2025-01-15');
    expect(doc.dueDate).toBe('2025-02-15');
    expect(doc.currency).toBe('USD');
    expect(doc.subtotal).toBe(190);
    expect(doc.tax).toBe(19);
    expect(doc.total).toBe(209);
    expect(doc.documentType).toBe('invoice');
  });

  test('detects purchase order type', () => {
    const doc = parseText('Purchase Order PO-5678\nDate: 2025-03-01');
    expect(doc.documentType).toBe('purchase_order');
  });

  test('detects EUR currency', () => {
    const doc = parseText('Total: EUR 500.00');
    expect(doc.currency).toBe('EUR');
  });

  test('detects currency by symbol', () => {
    const doc = parseText('Total: €500.00');
    expect(doc.currency).toBe('EUR');
  });

  test('handles OCR-garbled "Tota1"', () => {
    const doc = parseText('Tota1: 100.00');
    expect(doc.total).toBe(100);
  });

  test('handles OCR-garbled "Subtota1"', () => {
    const doc = parseText('Sub-tota1: 90.00\nTax: 10.00\nTotal: 100.00');
    expect(doc.subtotal).toBe(90);
  });

  test('extracts raw text', () => {
    const text = 'Some invoice text';
    const doc = parseText(text);
    expect(doc.rawText).toContain('Some invoice text');
  });
});

describe('extractSupplier', () => {
  test('explicit Supplier: label', () => {
    expect(extractSupplier('Supplier: Big Corp LLC')).toBe('Big Corp LLC');
  });

  test('company suffix detection', () => {
    expect(extractSupplier('ABC Industries\nInvoice #123')).toBe('ABC Industries');
  });

  test('skips recipient block', () => {
    const text = 'Invoice To:\nCustomer Inc\nBill Corp Ltd';
    const supplier = extractSupplier(text);
    // Should not pick "Customer Inc" from the recipient block.
    expect(supplier).not.toBe('Customer Inc');
  });

  test('returns null when no supplier found', () => {
    expect(extractSupplier('123\n456\n789')).toBeNull();
  });
});

describe('lineItemsFromTable', () => {
  test('extracts items from tabular rows', () => {
    const rows = [
      ['Description', 'Qty', 'Unit Price', 'Amount'],
      ['Widget A', '2', '50.00', '100.00'],
      ['Widget B', '3', '30.00', '90.00'],
      ['Total', '', '', '190.00'],
    ];
    const items = lineItemsFromTable(rows);
    expect(items).toHaveLength(2);
    expect(items[0].description).toBe('Widget A');
    expect(items[0].quantity).toBe(2);
    expect(items[0].unitPrice).toBe(50);
    expect(items[0].total).toBe(100);
  });

  test('skips summary rows', () => {
    const rows = [
      ['Item', 'Amount'],
      ['Service', '100'],
      ['Subtotal', '100'],
      ['Tax', '10'],
      ['Total', '110'],
    ];
    const items = lineItemsFromTable(rows);
    expect(items).toHaveLength(1);
    expect(items[0].description).toBe('Service');
  });

  test('returns empty for no rows', () => {
    expect(lineItemsFromTable([])).toHaveLength(0);
  });
});

describe('summaryFromTable', () => {
  test('extracts summary values from table footer', () => {
    const rows = [
      ['Description', 'Amount'],
      ['Widget', '100'],
      ['Subtotal', '100'],
      ['Tax', '10'],
      ['Total', '110'],
    ];
    const summary = summaryFromTable(rows);
    expect(summary.subtotal).toBe(100);
    expect(summary.tax).toBe(10);
    expect(summary.total).toBe(110);
  });
});
