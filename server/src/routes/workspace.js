import { Router } from 'express';
import { requireAuth,requireRole } from '../middleware/auth.js';
import { WorkspaceService } from '../services/workspaceService.js';

const router=Router();
const guard=[requireAuth,requireRole('owner')];
const service=req=>new WorkspaceService(req.app.locals.db);

router.get('/booths',guard,(req,res)=>res.json(service(req).listBooths(req.user)));
router.post('/booths',guard,(req,res)=>res.status(201).json(service(req).createBooth(req.user.workspaceId,req.body)));
router.patch('/booths/:boothId',guard,(req,res)=>res.json(service(req).renameBooth(req.user.workspaceId,req.params.boothId,req.body)));

export default router;
