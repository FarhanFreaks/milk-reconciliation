import { AppError } from '../utils/errors.js';
import { exactBody,text,invalid } from '../utils/authValidation.js';
import { UserRepository,enabled,publicUser } from '../repositories/userRepository.js';
import { SessionService,disabled,expired } from './sessionService.js';
import { hashPassword,verifyPassword,validatePassword } from './passwordService.js';
// Valid-format dummy hash makes unknown-user failures perform the same scrypt work.
const DUMMY='scrypt:'+ '00'.repeat(16)+':'+ '00'.repeat(64);
const validHash=h=>typeof h==='string'&&/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(h);
const wrong=()=>new AppError('AUTH_INVALID_CREDENTIALS',401,'Invalid username or password.');
const limit=5, lockMs=5*60000;
const throttled=()=>new AppError('AUTH_THROTTLED',429,'Too many attempts. Wait up to 5 minutes before trying again.',{retryAfterSeconds:Math.ceil(lockMs/1000)});
let expensiveInFlight=0;
const byIp=new Map();
async function boundedScrypt(ip,fn){
 const current=byIp.get(ip)||0;
 if(expensiveInFlight>=8||current>=2)throw throttled();
 expensiveInFlight++;byIp.set(ip,current+1);
 try{return await fn();}finally{expensiveInFlight--;const n=byIp.get(ip)-1;if(n)byIp.set(ip,n);else byIp.delete(ip);}
}
// Per-process, bounded anonymous/IP limiter. Known-account lock is persisted in users.
export class AttemptLimiter {
 constructor(max=10000){this.max=max;this.entries=new Map();}
 get(key,now){const row=this.entries.get(key);if(row&&row.until>now)return row;this.entries.delete(key);return null;}
 check(key,now){if((this.get(key,now)?.count??0)>=limit)throw throttled();}
 fail(key,now){const row=this.get(key,now);if(!row&&this.entries.size>=this.max){for(const [k,v] of this.entries)if(v.until<=now)this.entries.delete(k);if(this.entries.size>=this.max)throw throttled();}this.entries.set(key,{count:(row?.count??0)+1,until:now+lockMs});}
 clear(key){this.entries.delete(key);}
}
export class AuthService {
 constructor(db,{clock=Date.now,limiter=new AttemptLimiter(),sessions=new SessionService(db)}={}){this.db=db;this.users=new UserRepository(db);this.sessions=sessions;this.clock=clock;this.limiter=limiter;}
 async login(role,body,oldToken,ip='local') {
  exactBody(body,['username','password']);
  const username=text(body.username,'Username',1,100),password=text(body.password,'Password',1,100,false);
  const key='login:'+ip+':'+username.replace(/[A-Z]/g,c=>c.toLowerCase());
  const now=this.clock();this.limiter.check(key,now);
  const initial=this.users.findForLogin(username);
  if(initial&&Date.parse(initial.locked_until)>now)throw throttled();
  const hash=validHash(initial?.password_hash)?initial.password_hash:DUMMY;
  const matched=await boundedScrypt(ip,()=>verifyPassword(password,hash));
  // Do not hold a SQLite transaction across asynchronous scrypt.
  const outcome=this.db.transaction(()=>{
   const time=this.clock(),user=this.users.findForLogin(username);
   if(user&&Date.parse(user.locked_until)>time)return {error:throttled()};
   if(!initial||!user||initial.id!==user.id||initial.password_hash!==user.password_hash||!validHash(user.password_hash)||!matched||user.role!==role){
    if(user&&initial?.id===user.id&&initial.password_hash===user.password_hash)this.users.failed(user,time,limit,lockMs);
    return {error:wrong(),failure:true};
   }
   if(!enabled(user))return {error:disabled()};
   if(oldToken){let existing;try{existing=this.sessions.lookup(oldToken,time,false);}catch(e){if(!(e instanceof AppError))throw e;}
    if(existing&&existing.role!==role)return {error:new AppError('FORBIDDEN_ROLE',403,'Sign out before switching portals.')};}
   this.users.successful(user,time);
   return {user:publicUser(user),token:this.sessions.issue(user,oldToken,time)};
  }).immediate();
  if(outcome.failure)this.limiter.fail(key,this.clock());
  if(outcome.error)throw outcome.error;
  this.limiter.clear(key);return outcome;
 }
 async changePassword(token,body,ip='local') {
  exactBody(body,['currentPassword','newPassword']);
  const current=text(body.currentPassword,'Current password',1,100,false),next=text(body.newPassword,'New password',1,72,false);
  const initial=this.sessions.lookup(token,this.clock(),false),key='password:'+initial.id+':'+ip;
  this.limiter.check(key,this.clock());
  if(!await boundedScrypt(ip,()=>verifyPassword(current,initial.password_hash))){this.limiter.fail(key,this.clock());throw wrong();}
  validatePassword(next,initial.username,current);
  const hash=await boundedScrypt(ip,()=>hashPassword(next));
  const result=this.db.transaction(()=>{
   const time=this.clock(),live=this.sessions.lookup(token,time,false);
   if(live.id!==initial.id||live.password_hash!==initial.password_hash||!this.users.changePassword(live,hash,time))throw expired();
   this.sessions.revokeUser(live.id);
   return this.sessions.issue(live,token,time);
  }).immediate();
  this.limiter.clear(key);return result;
 }
}
// Shared across both login portals and password changes for the same application DB.
const services=new WeakMap();
export function authService(db){if(!db)throw new Error('Application database is not initialized');if(!services.has(db))services.set(db,new AuthService(db));return services.get(db);}
