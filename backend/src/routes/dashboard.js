/**
 * Dashboard route — aggregate stats for the current user.
 */
import { Router } from 'express';
import Document from '../models/Document.js';
import { authMiddleware } from '../middleware/auth.js';
import { defaultLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// GET /api/dashboard
router.get('/', defaultLimiter, authMiddleware, async (req, res) => {
  try {
    const userId = req.user._id;

    // Status counts.
    const statusAgg = await Document.aggregate([
      { $match: { userId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const byStatus = {};
    for (const row of statusAgg) {
      byStatus[row._id] = row.count;
    }

    // Currency totals.
    const currencyAgg = await Document.aggregate([
      { $match: { userId, currency: { $ne: null }, total: { $ne: null } } },
      { $group: { _id: '$currency', total: { $sum: '$total' }, count: { $sum: 1 } } },
    ]);
    const byCurrencyTotal = {};
    for (const row of currencyAgg) {
      if (row._id) byCurrencyTotal[row._id] = { total: row.total, count: row.count };
    }

    // Open error-severity issue count.
    const issueAgg = await Document.aggregate([
      { $match: { userId } },
      { $unwind: { path: '$issues', preserveNullAndEmptyArrays: false } },
      { $match: { 'issues.severity': 'error' } },
      { $count: 'count' },
    ]);
    const openIssueCount = issueAgg[0]?.count || 0;

    const totalDocuments = Object.values(byStatus).reduce((a, b) => a + b, 0);

    res.json({
      total_documents: totalDocuments,
      by_status: byStatus,
      by_currency_total: byCurrencyTotal,
      open_issue_count: openIssueCount,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

export default router;
