import { authService } from '../services/authService.js';
import { readToken,clearSessionCookie } from '../services/sessionService.js';
import { publicUser } from '../repositories/userRepository.js';
export function loadSession(req,res,next){
 try{
  const service=authService(req.app.locals.db);
  req.sessionToken=readToken(req);
  req.user=publicUser(service.sessions.lookup(req.sessionToken));
  res.set('Cache-Control','no-store');
  next();
 }catch(error){if(error.status===401&&req.sessionToken)clearSessionCookie(req,res);next(error);}
}
