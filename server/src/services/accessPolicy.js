import { AppError } from '../utils/errors.js';
import { positiveId,dateOnly } from '../utils/authValidation.js';
import { WorkspaceRepository } from '../repositories/workspaceRepository.js';
import { AssignmentRepository } from '../repositories/assignmentRepository.js';
export const notFound=()=>new AppError('NOT_FOUND',404,'Resource not found.');
export const forbiddenRole=()=>new AppError('FORBIDDEN_ROLE',403,'Role not permitted.');
export const forbiddenTerritory=()=>new AppError('FORBIDDEN_TERRITORY',403,'Territory access denied.');
export class AccessPolicy {
 constructor(db){this.workspaces=new WorkspaceRepository(db);this.assignments=new AssignmentRepository(db);}
 ownerBooth(user,boothId,{write=false,historical=false}={}) {
  if(user.role!=='owner')throw forbiddenRole();
  const booth=this.workspaces.findBooth(user.workspaceId,positiveId(boothId));
  if(!booth)throw notFound();
  if(!booth.active && (write||!historical))throw notFound();
  return Object.freeze({workspaceId:user.workspaceId,boothId:booth.id});
 }
 territory(user,{scope,territoryId,date,write=false,historical=false}) {
  const id=positiveId(territoryId),day=dateOnly(date);
  const context=user.role==='owner'?scope:{workspaceId:user.workspaceId,boothId:user.boothId};
  if(!context||context.workspaceId!==user.workspaceId||!context.boothId)throw notFound();
  const t=this.assignments.findTerritory(context.workspaceId,context.boothId,id);
  if(!t)throw notFound();
  if(user.role==='lineman'){
   const active=this.assignments.findForDate(context.workspaceId,context.boothId,user.id,day);
   if(active.length!==1||active[0].id!==id)throw forbiddenTerritory();
  }
  if(!t.active&&(write||!historical))throw notFound();
  return Object.freeze({...context,territoryId:id,date:day});
 }
 // Historical deliveryman access is based on original round responsibility, not current assignment.
 historicalRound(user,scope,roundId){
  const ctx=user.role==='owner'?scope:{workspaceId:user.workspaceId,boothId:user.boothId};
  if(!ctx||ctx.workspaceId!==user.workspaceId||!ctx.boothId)throw notFound();
  const round=this.assignments.findRound(ctx.workspaceId,ctx.boothId,positiveId(roundId));
  if(!round)throw notFound();
  if(user.role==='lineman'&&round.lineman_user_id!==user.id)throw forbiddenTerritory();
  return round;
 }
}
