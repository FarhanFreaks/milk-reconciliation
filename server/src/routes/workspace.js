import { Router } from 'express';
import { requireAuth,requireRole } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';
import { exactBody,text,positiveId } from '../utils/authValidation.js';
import { notFound } from '../services/accessPolicy.js';
const router=Router();
const guard=[requireAuth,requireRole('owner')];
const duplicate=()=>new AppError('CONFLICT_DUPLICATE',409,'Booth name already exists.');
const view=b=>({id:b.id,name:b.name,active:Boolean(b.active)});
router.get('/booths',guard,(req,res)=>{
 const db=req.app.locals.db,workspaceId=req.user.workspaceId;
 const items=db.prepare('SELECT id,name,active FROM booths WHERE workspace_id=? ORDER BY name COLLATE NOCASE,id').all(workspaceId).map(view);
 res.json({workspace:{id:workspaceId,name:req.user.workspaceName},items});
});
router.post('/booths',guard,(req,res)=>{
 const name=text(exactBody(req.body,['name']).name,'Booth name',1,60),db=req.app.locals.db,workspaceId=req.user.workspaceId;
 const item=db.transaction(()=>{
  if(db.prepare('SELECT 1 FROM booths WHERE workspace_id=? AND name=? COLLATE NOCASE').get(workspaceId,name))throw duplicate();
  const now=new Date().toISOString();
  const id=Number(db.prepare('INSERT INTO booths(workspace_id,name,created_at,updated_at) VALUES(?,?,?,?)').run(workspaceId,name,now,now).lastInsertRowid);
  return {id,name,active:true};
 }).immediate();res.status(201).json(item);
});
router.patch('/booths/:boothId',guard,(req,res)=>{
 const id=positiveId(req.params.boothId),name=text(exactBody(req.body,['name']).name,'Booth name',1,60),db=req.app.locals.db,workspaceId=req.user.workspaceId;
 const item=db.transaction(()=>{
  if(!db.prepare('SELECT 1 FROM booths WHERE workspace_id=? AND id=? AND active=1').get(workspaceId,id))throw notFound();
  if(db.prepare('SELECT 1 FROM booths WHERE workspace_id=? AND name=? COLLATE NOCASE AND id<>?').get(workspaceId,name,id))throw duplicate();
  db.prepare('UPDATE booths SET name=?,updated_at=? WHERE workspace_id=? AND id=? AND active=1').run(name,new Date().toISOString(),workspaceId,id);
  return {id,name,active:true};
 }).immediate();res.json(item);
});
export default router;
