import { AppError } from '../utils/errors.js';
import { authService } from '../services/authService.js';
import { readToken,clearSessionCookie,sessionDigest } from '../services/sessionService.js';
import { publicUser } from '../repositories/userRepository.js';
export function loadSession(req,res,next){
 try{
  const service=authService(req.app.locals.db);
  req.sessionToken=readToken(req);
  // Passive status checks must never renew an unattended session.
  const passive=req.method==='GET' && req.get('X-DairyTrack-Passive')==='1';
  req.user=publicUser(service.sessions.lookup(req.sessionToken,Date.now(),!passive));
  req.sessionId=sessionDigest(req.sessionToken);
  req.actorKey=String(req.user.id);
  res.set('Cache-Control','no-store');
  const actor=req.get('X-DairyTrack-Actor');
  if(actor!==undefined&&actor!==req.actorKey){
   return next(new AppError('SESSION_ACTOR_MISMATCH',409,'Signed-in account changed in another tab. Refresh before saving.'));
  }
  next();
 }catch(error){if(error.status===401&&req.sessionToken)clearSessionCookie(req,res);next(error);}
}
