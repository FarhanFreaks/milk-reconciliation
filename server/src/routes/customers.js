import { Router } from 'express';
import { requireAuth, requireRole, requireOwnerBooth } from '../middleware/auth.js';
import { CustomerService } from '../services/customerService.js';

const router = Router({ mergeParams: true });
const owner = [requireAuth, requireRole('owner')];
const read = [...owner, requireOwnerBooth()];
const write = [...owner, requireOwnerBooth({ write: true })];

function service(req) {
  return new CustomerService(req.app.locals.db, req.scope);
}

router.get('/customers', read, (req, res) => {
  res.json({ items: service(req).list(req.query) });
});

router.post('/customers', write, (req, res) => {
  res.status(201).json(service(req).create(req.body, {
    userId: req.user.id,
    idempotencyKey: req.get('Idempotency-Key'),
  }));
});

router.patch('/customers/:id', write, (req, res) => {
  res.json(service(req).update(req.params.id, req.body));
});

router.get('/customers/:id/quantity-history', read, (req, res) => {
  res.json({ items: service(req).quantityHistory(req.params.id) });
});

router.post('/customers/:id/quantity-history', write, (req, res) => {
  res.status(201).json({ items: service(req).changeQuantity(req.params.id, req.body) });
});

router.post('/customers/:id/deactivate', write, (req, res) => {
  res.json(service(req).deactivate(req.params.id, req.body));
});

router.post('/customers/:id/reactivate', write, (req, res) => {
  res.json(service(req).reactivate(req.params.id, req.body));
});

router.post('/customers/:id/transfer', write, (req, res) => {
  res.json(service(req).transfer(req.params.id, req.body));
});

router.get('/customers/:id/history', read, (req, res) => {
  res.json(service(req).history(req.params.id));
});

export default router;
