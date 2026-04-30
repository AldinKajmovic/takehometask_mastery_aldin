/**
 * Document routes — upload, list, get, update, confirm, delete.
 */
import { Router } from 'express';
import os from 'node:os';
import multer from 'multer';
import { authMiddleware, csrfMiddleware } from '../middleware/auth.js';
import { uploadLimiter, defaultLimiter, mutationLimiter } from '../middleware/rateLimiter.js';
import { MAX_UPLOAD_SIZE, BULK_DELETE_MAX } from '../config/constants.js';
import * as service from '../services/documentService.js';

const router = Router();

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_UPLOAD_SIZE },
});

function sendError(res, err, fallback = 'Internal server error') {
  // SECURITY: only surface err.message for client errors (4xx). 5xx hides internals.
  const status = err?.status || 500;
  const message = status >= 400 && status < 500 ? (err.message || fallback) : fallback;
  res.status(status).json({ detail: message });
}

// POST /api/documents — upload
router.post('/', csrfMiddleware, uploadLimiter, authMiddleware, upload.single('file'), async (req, res) => {
  try {
    const doc = await service.processUpload(req.file, req.user._id);
    res.status(201).json(doc);
  } catch (err) {
    if (!err.status) console.error('Upload error:', err);
    sendError(res, err);
  }
});

// GET /api/documents
router.get('/', defaultLimiter, authMiddleware, async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;

    const result = await service.listDocuments(req.user._id, { status, page, limit });
    res.json(result);
  } catch (err) {
    console.error('List documents error:', err);
    sendError(res, err);
  }
});

// POST /api/documents/bulk-delete
router.post('/bulk-delete', csrfMiddleware, mutationLimiter, authMiddleware, async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > BULK_DELETE_MAX) {
      return res.status(400).json({ detail: `ids must be an array of 1–${BULK_DELETE_MAX} elements` });
    }
    await service.bulkDeleteDocuments(req.user._id, ids);
    res.status(204).end();
  } catch (err) {
    console.error('Bulk delete error:', err);
    sendError(res, err);
  }
});

// GET /api/documents/:id
router.get('/:id', defaultLimiter, authMiddleware, async (req, res) => {
  try {
    const doc = await service.getOwnedDocument(req.params.id, req.user._id);
    res.json(doc);
  } catch (err) {
    if (!err.status) console.error('Get document error:', err);
    sendError(res, err);
  }
});

// PATCH /api/documents/:id
router.patch('/:id', csrfMiddleware, mutationLimiter, authMiddleware, async (req, res) => {
  try {
    const doc = await service.getOwnedDocument(req.params.id, req.user._id);
    const updated = await service.updateDocument(doc, req.body);
    res.json(updated);
  } catch (err) {
    if (!err.status) console.error('Update document error:', err);
    sendError(res, err);
  }
});

// POST /api/documents/:id/confirm
router.post('/:id/confirm', csrfMiddleware, mutationLimiter, authMiddleware, async (req, res) => {
  try {
    const doc = await service.getOwnedDocument(req.params.id, req.user._id);
    const confirmed = await service.confirmDocument(doc);
    if (confirmed.status !== 'validated') {
      return res.status(400).json({
        detail: 'Document still has validation errors — fix them or reject the document.',
      });
    }
    res.json(confirmed);
  } catch (err) {
    if (!err.status) console.error('Confirm document error:', err);
    sendError(res, err);
  }
});

// DELETE /api/documents/:id
router.delete('/:id', csrfMiddleware, mutationLimiter, authMiddleware, async (req, res) => {
  try {
    const doc = await service.getOwnedDocument(req.params.id, req.user._id);
    await service.deleteDocument(doc);
    res.status(204).end();
  } catch (err) {
    if (!err.status) console.error('Delete document error:', err);
    sendError(res, err);
  }
});

export default router;
