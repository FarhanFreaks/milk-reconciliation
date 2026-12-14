import { Router } from 'express';
import { requireAuth, requireRole, requireOwnerBooth } from '../middleware/auth.js';
import { DailyRoundService } from '../services/dailyRoundService.js';
import { OwnerCorrectionService } from '../services/ownerCorrectionService.js';

function service(req) {
  return new DailyRoundService(req.app.locals.db, req.user, req.scope);
}

function roundRouter(role) {
  const router = Router({ mergeParams: true });
  const authenticated = [requireAuth, requireRole(role)];
  const read = role === 'owner' ? [...authenticated, requireOwnerBooth({ historical: true })] : authenticated;
  const write = role === 'owner' ? [...authenticated, requireOwnerBooth({ write: true })] : authenticated;

  router.get('/', read, (req, res) => res.json(service(req).byDate(req.query)));
  router.post('/', write, (req, res) => res.status(201).json(service(req).create(req.body)));
  router.get('/:id', read, (req, res) => res.json(service(req).byId(req.params.id)));
  router.put('/:id', write, (req, res) => res.json(service(req).save(req.params.id, req.body)));
  router.post('/:id/submit', write, (req, res) => res.json(service(req).submit(req.params.id, req.body)));
  if (role === 'owner') {
    const correction = req => new OwnerCorrectionService(req.app.locals.db, req.user, req.scope);
    router.post('/:id/reopen', write, (req, res) => res.json(correction(req).reopen(req.params.id, req.body)));
    router.post('/:id/owner-correction', write, (req, res) => res.json(correction(req).correct(req.params.id, req.body)));
  }
  return router;
}

export const ownerRounds = roundRouter('owner');
export const linemanRounds = roundRouter('lineman');
export const linemanHome = Router();
linemanHome.get('/territories', requireAuth, requireRole('lineman'), (req, res) => {
  res.json({ items: service(req).home(req.query) });
});
linemanHome.get('/rounds', requireAuth, requireRole('lineman'), (req, res) => {
  res.json({ items: service(req).history(req.query) });
});
