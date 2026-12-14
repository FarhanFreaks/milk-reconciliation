import { randomBytes,createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { config } from '../config/index.js';
import { UserRepository,enabled } from '../repositories/userRepository.js';
export const COOKIE='dairytrack.sid';
const digest=token=>createHash('sha256').update(token).digest('hex');
export const validToken=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
export const sessionDigest=token=>validToken(token)?digest(token):null;
export function readToken(req) {
 const parts=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));
 return parts.length===1&&validToken(parts[0].slice(COOKIE.length+1))?parts[0].slice(COOKIE.length+1):null;
}
export const required=()=>new AppError('AUTH_REQUIRED',401,'Sign in required.');
export const expired=()=>new AppError('AUTH_SESSION_EXPIRED',401,'Session expired. Sign in again.');
export const disabled=()=>new AppError('AUTH_ACCOUNT_DISABLED',403,'Account is unavailable.');
export class SessionService {
 constructor(db,{ownerIdleMs=config.ownerIdleMs,linemanIdleMs=config.linemanIdleMs}={}) {
  this.db=db;this.users=new UserRepository(db);this.idle={owner:ownerIdleMs,lineman:linemanIdleMs};
 }
 issue(user,oldToken,now=Date.now()) {
  const token=randomBytes(32).toString('hex'),stamp=new Date(now).toISOString();
  if(validToken(oldToken)) this.revoke(oldToken);
  this.db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(stamp);
  this.db.prepare('INSERT INTO sessions(sid,user_id,data,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?)').run(digest(token),user.id,'{}',new Date(now+this.idle[user.role]).toISOString(),stamp,stamp);
  return token;
 }
 lookup(token,now=Date.now(),touch=true) {
  if(!validToken(token)) throw required();
  const sid=digest(token),row=this.db.prepare('SELECT user_id,expires_at FROM sessions WHERE sid=?').get(sid);
  if(!row) throw expired();
  if(!Number.isFinite(Date.parse(row.expires_at))||Date.parse(row.expires_at)<=now){this.revoke(token);throw expired();}
  const user=this.users.findForSession(row.user_id);
  if(!enabled(user)){this.revoke(token);throw expired();}
  if(touch) this.db.prepare('UPDATE sessions SET expires_at=?,last_seen_at=? WHERE sid=?').run(new Date(now+this.idle[user.role]).toISOString(),new Date(now).toISOString(),sid);
  return user;
 }
 revoke(token) {if(validToken(token)) this.db.prepare('DELETE FROM sessions WHERE sid=?').run(digest(token));}
 revokeUser(userId){this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);}
}
export function setSessionCookie(req,res,token) {res.cookie(COOKIE,token,{httpOnly:true,sameSite:'lax',secure:req.secure,path:'/'});}
export function clearSessionCookie(req,res) {res.clearCookie(COOKIE,{httpOnly:true,sameSite:'lax',secure:req.secure,path:'/'});}
