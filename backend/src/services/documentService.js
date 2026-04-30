/**
 * Document business logic
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import { extract } from '../extractors/index.js';
import { ExtractedDoc, LineItem } from '../extractors/schema.js';
import { validate, checkDuplicate, normalizeDateInput } from '../validator/index.js';
import {
  SUPPORTED_EXTENSIONS, MAGIC_BYTES, MAGIC_HEADER_BYTES,
} from '../config/constants.js';

// Fields a client is allowed to overwrite via PATCH
const UPDATABLE_FIELDS = new Set([
  'documentType', 'supplier', 'documentNumber',
  'issueDate', 'dueDate',
  'currency', 'subtotal', 'tax', 'discount', 'total',
]);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function isValidObjectId(id) {
  return typeof id === 'string' && mongoose.isValidObjectId(id);
}

async function userDocumentNumbers(userId, excludeId = null) {
  const filter = { userId, documentNumber: { $ne: null } };
  // When updating a document, we want to exclude it from the duplicate check
  if (excludeId) filter._id = { $ne: excludeId };
  const docs = await Document.find(filter).select('documentNumber').lean();
  return new Set(docs.map((d) => d.documentNumber));
}

// ── Upload pipeline ─────────────────────────────────────────────────────────

async function readHeader(filePath, n = MAGIC_HEADER_BYTES) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await handle.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
// User renames .jpg to .pdf, could be harmful or it's just broken data
function verifyMagic(suffix, header) {
  const sigs = MAGIC_BYTES[suffix];
  if (!sigs) return; // Text formats have no reliable signature.
  const ok = sigs.some((sig) => header.subarray(0, sig.length).equals(sig));
  if (!ok) throw httpError(400, 'File content does not match its declared type');
}

async function safeUnlink(p) {
  try { await fs.unlink(p); } catch { /* ignore */ }
}

/**
 * Process an uploaded multer file: validate extension + magic bytes, extract,
 * validate, persist. Always cleans up temp files.
 */
export async function processUpload(file, userId) {
  if (!file) throw httpError(400, 'No file uploaded');

  const originalName = file.originalname || '';
  const suffix = path.extname(originalName).toLowerCase();

  if (!SUPPORTED_EXTENSIONS.has(suffix)) {
    await safeUnlink(file.path);
    throw httpError(400, `Unsupported file type: ${suffix}`);
  }

  let workingPath = file.path;
  try {
    const header = await readHeader(workingPath);
    verifyMagic(suffix, header);

    // Extractors rely on the file extension; rename in place.
    const renamed = `${file.path}${suffix}`;
    await fs.rename(workingPath, renamed);
    workingPath = renamed;

    return await processFile(originalName, workingPath, userId);
  } finally {
    await safeUnlink(workingPath);
  }
}

async function processFile(filename, filePath, userId) {
  const extracted = await extract(filePath);

  const issues = validate(extracted);
  const existingNums = await userDocumentNumbers(userId);
  const dup = checkDuplicate(extracted, existingNums);
  if (dup) issues.push(dup);

  const hasErrors = issues.some((i) => i.severity === 'error');
  const status = hasErrors ? 'needs_review' : 'validated';

  return Document.create({
    userId,
    filename,
    sourceFormat: extracted.sourceFormat,
    status,
    documentType: extracted.documentType,
    supplier: extracted.supplier,
    documentNumber: extracted.documentNumber,
    issueDate: extracted.issueDate,
    dueDate: extracted.dueDate,
    currency: extracted.currency,
    subtotal: extracted.subtotal,
    tax: extracted.tax,
    discount: extracted.discount,
    total: extracted.total,
    lineItems: extracted.lineItems.map((li) => ({ ...li })),
    issues,
    rawText: extracted.rawText,
  });
}

// ── CRUD ────────────────────────────────────────────────────────────────────

export async function getOwnedDocument(docId, userId) {
  if (!isValidObjectId(docId)) throw httpError(404, 'Document not found');
  const doc = await Document.findOne({ _id: docId, userId });
  if (!doc) throw httpError(404, 'Document not found');
  return doc;
}

export async function listDocuments(userId, { status = null, page = 1, limit = 10 } = {}) {
  const filter = { userId };
  if (typeof status === 'string' && status) filter.status = status;

  const skip = (Math.max(1, page) - 1) * limit;
  const [items, total] = await Promise.all([
    Document.find(filter).sort({ _id: -1 }).skip(skip).limit(limit),
    Document.countDocuments(filter),
  ]);

  return {
    items,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  };
}

export async function deleteDocument(doc) {
  await Document.deleteOne({ _id: doc._id });
}

export async function bulkDeleteDocuments(userId, ids) {
  // SECURITY: each id must be a valid ObjectId string. Drops any operator-injection attempts.
  const safe = ids.filter(isValidObjectId);
  if (!safe.length) return { deletedCount: 0 };
  return Document.deleteMany({ _id: { $in: safe }, userId });
}

function revalidate(doc, existingNumbers) {
  const ed = new ExtractedDoc({
    documentType: doc.documentType,
    supplier: doc.supplier,
    documentNumber: doc.documentNumber,
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    currency: doc.currency,
    subtotal: doc.subtotal,
    tax: doc.tax,
    discount: doc.discount,
    total: doc.total,
    lineItems: (doc.lineItems || []).map((li) => new LineItem(li)),
    rawText: doc.rawText || '',
    sourceFormat: doc.sourceFormat,
  });

  const issues = validate(ed);
  const dup = checkDuplicate(ed, existingNumbers);
  if (dup) issues.push(dup);

  doc.issues = issues;
  const hasErrors = issues.some((i) => i.severity === 'error');
  // 'rejected' is a user-driven terminal state — don't downgrade it on revalidation.
  if (hasErrors && doc.status !== 'rejected') doc.status = 'needs_review';

  return doc;
}

const ALLOWED_STATUSES = new Set(['needs_review', 'rejected']);

export async function updateDocument(doc, payload = {}) {
  if (payload && typeof payload === 'object') {
    // status: only allow user-driven transitions; re-validation may still flip back to needs_review.
    if (payload.status !== undefined) {
      if (!ALLOWED_STATUSES.has(payload.status)) {
        throw httpError(400, `Invalid status: ${payload.status}`);
      }
      doc.status = payload.status;
    }

    if (payload.lineItems !== undefined) {
      if (!Array.isArray(payload.lineItems)) {
        throw httpError(400, 'lineItems must be an array');
      }
      doc.lineItems = payload.lineItems.map((li) => ({
        description: li?.description,
        quantity: li?.quantity,
        unitPrice: li?.unitPrice,
        total: li?.total,
      }));
    }

    for (const key of Object.keys(payload)) {
      if (!UPDATABLE_FIELDS.has(key)) continue;
      let value = payload[key];
      if ((key === 'issueDate' || key === 'dueDate') && value) {
        value = normalizeDateInput(value) || value;
      }
      doc[key] = value;
    }
  }

  const existingNums = await userDocumentNumbers(doc.userId, doc._id);
  revalidate(doc, existingNums);
  await doc.save();
  return doc;
}

export async function confirmDocument(doc) {
  const existingNums = await userDocumentNumbers(doc.userId, doc._id);
  revalidate(doc, existingNums);

  const hasErrors = (doc.issues || []).some((i) => i.severity === 'error');
  if (!hasErrors) doc.status = 'validated';

  await doc.save();
  return doc;
}
