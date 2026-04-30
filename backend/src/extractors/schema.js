/**
 * Extracted document schema
 */

export class LineItem {
  constructor({ description = null, quantity = null, unitPrice = null, total = null } = {}) {
    this.description = description;
    this.quantity = quantity;
    this.unitPrice = unitPrice;
    this.total = total;
  }
}

export class ExtractedDoc {
  constructor({
    documentType = null,
    supplier = null,
    documentNumber = null,
    issueDate = null,
    dueDate = null,
    currency = null,
    subtotal = null,
    tax = null,
    discount = null,
    total = null,
    lineItems = [],
    rawText = '',
    sourceFormat = '',
  } = {}) {
    this.documentType = documentType;
    this.supplier = supplier;
    this.documentNumber = documentNumber;
    this.issueDate = issueDate;
    this.dueDate = dueDate;
    this.currency = currency;
    this.subtotal = subtotal;
    this.tax = tax;
    this.discount = discount;
    this.total = total;
    this.lineItems = lineItems;
    this.rawText = rawText;
    this.sourceFormat = sourceFormat;
  }
}
