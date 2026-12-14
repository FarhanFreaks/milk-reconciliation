import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import app from '../../src/app.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { provisionWorkspace } from '../../src/services/workspaceService.js';
import { hashPassword } from '../../src/services/passwordService.js';
import { requireAuth,requireRole,requireOwnerBooth,requireTerritoryAccess } from '../../src/middleware/auth.js';
import { sameOrigin,rejectScopeOverrides } from '../../src/middleware/origin.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import apiRouter from '../../src/routes/index.js';
const password='Fixture-Secret-2026',nextPassword='Fixture-New-2026';
async function setup(t,application){
 const dir=mkdtempSync(path.join(tmpdir(),'dairytrack-http-')),db=openDatabase(path.join(dir,'test.db'));
 let server;
 t.after(async()=>{try{if(server)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}finally{db.close();rmSync(dir,{recursive:true,force:true});}});
 runMigrations(db,{backupDir:path.join(dir,'backups'),allowTenantMigration:true});
 db.transaction(()=>seedTenantDemo(db)).immediate();
 // Test-only credentials; never write them to real or demonstration accounts.
 db.prepare('UPDATE users SET password_hash=?').run(await hashPassword(password));
 application.locals.db=db;server=application.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}`;
 async function call(route,{method='GET',body,cookie,origin}={}){
  const headers={};if(body!==undefined)headers['Content-Type']='application/json';if(cookie)headers.Cookie=cookie;if(origin)headers.Origin=origin;
  const response=await fetch(base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const raw=await response.text(),setCookie=response.headers.get('set-cookie');
  return {status:response.status,data:raw?JSON.parse(raw):null,setCookie,cookie:setCookie?.split(';')[0]};
 }
 return {db,call,base};
}
const expectError=(result,status,code)=>{assert.equal(result.status,status);assert.equal(result.data.error.code,code);};
const login=(call,role,username,secret=password,cookie)=>call(`/api/auth/${role}/login`,{method:'POST',body:{username,password:secret},cookie});

test('Actual HTTP auth and workspace APIs: cookies, forced change, role, live scope, booth isolation, origin and logout',async t=>{
 const {db,call,base}=await setup(t,app);
 expectError(await call('/api/auth/me'),401,'AUTH_REQUIRED');
 expectError(await call('/api/workspace/booths'),401,'AUTH_REQUIRED');
 expectError(await call('/api/auth/login',{method:'POST',body:{username:'owner',password}}),404,'NOT_FOUND');
 const wrong=await login(call,'owner','lineman1');expectError(wrong,401,'AUTH_INVALID_CREDENTIALS');assert.equal(wrong.setCookie,null);
 const unknown=await login(call,'owner','unknown');assert.deepEqual(wrong.data,unknown.data);
 expectError(await call('/api/auth/owner/login',{method:'POST',body:{username:'owner',password,workspaceId:1}}),400,'VALIDATION_ERROR');
 const owner=await login(call,'owner','owner');assert.equal(owner.status,200);assert.match(owner.setCookie,/HttpOnly/i);assert.match(owner.setCookie,/SameSite=Lax/i);assert.doesNotMatch(owner.setCookie,/;\s*Secure(?:;|$)/i);
 assert.equal(owner.data.user.role,'owner');assert.equal(owner.data.user.boothId,null);assert.equal(owner.data.user.mustChangePassword,true);assert.equal(Object.hasOwn(owner.data.user,'password_hash'),false);assert.equal(Object.hasOwn(owner.data,'token'),false);
 const me=await call('/api/auth/me',{cookie:owner.cookie});assert.equal(me.status,200);assert.match(me.data.businessDate,/^\d{4}-\d{2}-\d{2}$/);assert.equal(me.data.user.workspaceId,owner.data.user.workspaceId);
 expectError(await call('/api/workspace/booths',{cookie:owner.cookie}),403,'PASSWORD_CHANGE_REQUIRED');
 const changed=await call('/api/auth/change-password',{method:'POST',cookie:owner.cookie,body:{currentPassword:password,newPassword:nextPassword},origin:base});assert.equal(changed.status,204);assert.ok(changed.cookie);assert.notEqual(changed.cookie,owner.cookie);
 expectError(await call('/api/auth/me',{cookie:owner.cookie}),401,'AUTH_SESSION_EXPIRED');
 const list=await call('/api/workspace/booths',{cookie:changed.cookie});assert.equal(list.status,200);assert.equal(list.data.items.length,2);assert.equal(list.data.workspace.id,owner.data.user.workspaceId);
 const foreign=db.prepare('SELECT id FROM booths WHERE workspace_id<>? LIMIT 1').get(owner.data.user.workspaceId).id;
 expectError(await call(`/api/workspace/booths/${foreign}`,{method:'PATCH',cookie:changed.cookie,body:{name:'Forbidden'}}),404,'NOT_FOUND');
 expectError(await call('/api/workspace/booths',{method:'POST',cookie:changed.cookie,body:{name:'Booth 1'}}),409,'CONFLICT_DUPLICATE');
 expectError(await call('/api/workspace/booths',{method:'POST',cookie:changed.cookie,origin:'https://foreign.invalid',body:{name:'Forbidden'}}),403,'FORBIDDEN_ROLE');
 expectError(await call('/api/workspace/booths',{method:'POST',cookie:changed.cookie,body:{name:'Forbidden',workspace_id:999}}),400,'VALIDATION_ERROR');
 const created=await call('/api/workspace/booths',{method:'POST',cookie:changed.cookie,body:{name:'  Booth 3  '}});assert.equal(created.status,201);assert.equal(created.data.name,'Booth 3');
 assert.equal(db.prepare('SELECT workspace_id FROM booths WHERE id=?').get(created.data.id).workspace_id,owner.data.user.workspaceId);
 const renamed=await call(`/api/workspace/booths/${created.data.id}`,{method:'PATCH',cookie:changed.cookie,body:{name:'New Booth'}});assert.equal(renamed.status,200);assert.equal(renamed.data.name,'New Booth');
 db.prepare('UPDATE booths SET active=0 WHERE id=?').run(created.data.id);
 expectError(await call(`/api/workspace/booths/${created.data.id}`,{method:'PATCH',cookie:changed.cookie,body:{name:'Forbidden'}}),404,'NOT_FOUND');
 const delivery=await login(call,'lineman','lineman1');assert.equal(delivery.status,200);assert.ok(delivery.data.user.boothId);
 const deliveryChanged=await call('/api/auth/change-password',{method:'POST',cookie:delivery.cookie,body:{currentPassword:password,newPassword:nextPassword}});assert.equal(deliveryChanged.status,204);
 expectError(await call('/api/workspace/booths',{cookie:deliveryChanged.cookie}),403,'FORBIDDEN_ROLE');
 expectError(await login(call,'lineman','lineman1',nextPassword,changed.cookie),403,'FORBIDDEN_ROLE');
 assert.equal((await call('/api/auth/me',{cookie:changed.cookie})).data.user.role,'owner');
 db.prepare('UPDATE users SET active=0 WHERE id=?').run(delivery.data.user.id);
 expectError(await call('/api/auth/me',{cookie:deliveryChanged.cookie}),401,'AUTH_SESSION_EXPIRED');
 expectError(await login(call,'lineman','lineman1',nextPassword),403,'AUTH_ACCOUNT_DISABLED');
 const logout=await call('/api/auth/logout',{method:'POST',cookie:changed.cookie});assert.equal(logout.status,204);assert.match(logout.setCookie,/dairytrack\.sid=;/);
 expectError(await call('/api/auth/me',{cookie:changed.cookie}),401,'AUTH_SESSION_EXPIRED');
 const newWorkspace=await provisionWorkspace(db,{name:'New Business',username:'new-owner',displayName:'New Owner',password});
 const newOwner=await login(call,'owner','new-owner');assert.equal(newOwner.data.user.workspaceId,newWorkspace.workspaceId);
 const newChanged=await call('/api/auth/change-password',{method:'POST',cookie:newOwner.cookie,body:{currentPassword:password,newPassword:nextPassword}});assert.equal(newChanged.status,204);
 const emptyList=await call('/api/workspace/booths',{cookie:newChanged.cookie});assert.equal(emptyList.status,200);assert.deepEqual(emptyList.data.items,[]);
});

test('Test-only HTTP routes verify reusable booth and territory guards, including independent owner scopes',async t=>{
 // Never mount these probes in the shipped application.
 const probe=express();probe.use(express.json());probe.use(sameOrigin,rejectScopeOverrides);
 probe.get('/probe/owner/:boothId/:territoryId',requireAuth,requireRole('owner'),requireOwnerBooth(),requireTerritoryAccess(req=>({territoryId:req.params.territoryId,date:req.query.date})),(req,res)=>res.json(req.scope));
 probe.get('/probe/lineman/:territoryId',requireAuth,requireRole('lineman'),requireTerritoryAccess(req=>({territoryId:req.params.territoryId,date:req.query.date})),(req,res)=>res.json(req.scope));
 probe.use('/api',apiRouter);probe.use(errorHandler);
 const {db,call}=await setup(t,probe);db.exec('UPDATE users SET must_change_password=0');
 const owner=await login(call,'owner','owner'),delivery=await login(call,'lineman','lineman1');assert.equal(owner.status,200);assert.equal(delivery.status,200);
 const a1=delivery.data.user.boothId,a2=db.prepare('SELECT id FROM booths WHERE workspace_id=? AND id<>?').get(owner.data.user.workspaceId,a1).id;
 const b=db.prepare('SELECT id FROM booths WHERE workspace_id<>? LIMIT 1').get(owner.data.user.workspaceId).id;
 const north=db.prepare("SELECT id FROM territories WHERE booth_id=? AND name='North Street'").get(a1).id,market=db.prepare("SELECT id FROM territories WHERE booth_id=? AND name='Market Road'").get(a1).id;
 const t2=db.prepare('SELECT id FROM territories WHERE booth_id=? LIMIT 1').get(a2).id,tb=db.prepare('SELECT id FROM territories WHERE booth_id=? LIMIT 1').get(b).id;
 const ownerRoute=(booth,territory)=>`/probe/owner/${booth}/${territory}?date=2026-12-06`;
 const lineRoute=territory=>`/probe/lineman/${territory}?date=2026-12-06`;
 expectError(await call(ownerRoute(a1,north)),401,'AUTH_REQUIRED');
 expectError(await call(ownerRoute(a1,north),{cookie:delivery.cookie}),403,'FORBIDDEN_ROLE');
 expectError(await call(ownerRoute(b,tb),{cookie:owner.cookie}),404,'NOT_FOUND');
 expectError(await call(ownerRoute(a1,t2),{cookie:owner.cookie}),404,'NOT_FOUND');
 const first=await call(ownerRoute(a1,north),{cookie:owner.cookie}),second=await call(ownerRoute(a2,t2),{cookie:owner.cookie});assert.equal(first.data.boothId,a1);assert.equal(second.data.boothId,a2);assert.equal((await call(ownerRoute(a1,north),{cookie:owner.cookie})).data.boothId,a1);
 assert.equal((await call(lineRoute(north),{cookie:delivery.cookie})).status,200);
 expectError(await call(lineRoute(market),{cookie:delivery.cookie}),403,'FORBIDDEN_TERRITORY');
 expectError(await call(lineRoute(t2),{cookie:delivery.cookie}),404,'NOT_FOUND');
 expectError(await call(lineRoute(tb),{cookie:delivery.cookie}),404,'NOT_FOUND');
 expectError(await call(lineRoute(north)+'&boothId='+a2,{cookie:delivery.cookie}),400,'VALIDATION_ERROR');
 db.prepare('UPDATE workspaces SET active=0 WHERE id=?').run(owner.data.user.workspaceId);
 expectError(await call(ownerRoute(a1,north),{cookie:owner.cookie}),401,'AUTH_SESSION_EXPIRED');
 expectError(await call(lineRoute(north),{cookie:delivery.cookie}),401,'AUTH_SESSION_EXPIRED');
});
