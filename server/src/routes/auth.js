import { Router } from 'express';
import { authService } from '../services/authService.js';
import { readToken,setSessionCookie,clearSessionCookie } from '../services/sessionService.js';
import { loadSession } from '../middleware/session.js';
import { businessDate,exactBody } from '../utils/authValidation.js';
import { config } from '../config/index.js';
const router=Router();
router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
function login(role){return async(req,res)=>{
 const result=await authService(req.app.locals.db).login(role,req.body,readToken(req),req.ip);
 setSessionCookie(req,res,result.token);res.status(200).json({user:result.user});
};}
router.post('/owner/login',login('owner'));
router.post('/lineman/login',login('lineman'));
router.get('/me',loadSession,(req,res)=>res.json({user:req.user,businessDate:businessDate(Date.now(),config.businessTimeZone),timeZone:config.businessTimeZone}));
router.post('/logout',loadSession,(req,res)=>{
 if(req.body!==undefined)exactBody(req.body,[]);
 authService(req.app.locals.db).sessions.revoke(req.sessionToken);
 clearSessionCookie(req,res);res.status(204).end();
});
router.post('/change-password',loadSession,async(req,res)=>{
 const token=await authService(req.app.locals.db).changePassword(req.sessionToken,req.body,req.ip);
 setSessionCookie(req,res,token);res.status(204).end();
});
export default router;
