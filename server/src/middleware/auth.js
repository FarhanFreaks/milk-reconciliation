import { AppError } from '../utils/errors.js';
import { loadSession } from './session.js';
import { AccessPolicy,forbiddenRole } from '../services/accessPolicy.js';
export const requireAuth=[loadSession,(req,_res,next)=>{
 if(req.user.mustChangePassword)return next(new AppError('PASSWORD_CHANGE_REQUIRED',403,'Change your temporary password first.'));
 next();
}];
export const requireRole=role=>(req,_res,next)=>req.user?.role===role?next():next(forbiddenRole());
export const requireOwnerBooth=(options={})=>(req,_res,next)=>{
 try{req.scope=new AccessPolicy(req.app.locals.db).ownerBooth(req.user,req.params.boothId,options);next();}catch(error){next(error);}
};
// Callers supply a single authoritative route-specific selector, not a merge of client fields.
export const requireTerritoryAccess=select=>(req,_res,next)=>{
 try{req.scope=new AccessPolicy(req.app.locals.db).territory(req.user,{...select(req),scope:req.scope});next();}catch(error){next(error);}
};
