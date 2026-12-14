import { Router } from 'express';
import { requireAuth, requireRole, requireOwnerBooth } from '../middleware/auth.js';
import { OwnerReportService, reportCsv } from '../services/ownerReportService.js';

const router = Router({ mergeParams: true });
const read = [requireAuth, requireRole('owner'), requireOwnerBooth({ historical: true })];
const service = req => new OwnerReportService(req.app.locals.db, req.user, req.scope);

router.get('/reconciliation', read, (req, res) => res.json(service(req).reconciliation(req.query)));
router.get('/dashboard', read, (req, res) => res.json(service(req).dashboard(req.query)));
router.get('/reports/absences', read, (req, res) => res.json(service(req).absenceReport(req.query)));
router.get('/reports/absences/export', read, (req, res) => {
  const report = service(req).absenceReport(req.query);
  res.attachment(`absences-${report.referenceMonth.start.slice(0, 7)}.csv`);
  res.type('text/csv').send(reportCsv(report));
});

export default router;
