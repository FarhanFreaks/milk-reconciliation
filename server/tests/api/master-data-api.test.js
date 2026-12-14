import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import app from '../../src/app.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { SessionService,COOKIE } from '../../src/services/sessionService.js';
import { UserRepository } from '../../src/repositories/userRepository.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
const error=(r,status,code,rule)=>{assert.equal(r.status,status);assert.equal(r.body.error.code,code);if(rule)assert.equal(r.body.error.details.rule,rule);};
test('Master data HTTP routes enforce session, role, booth and workspace boundaries and preserve DB integrity',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'dairytrack-master-api-')),db=openDatabase(path.join(dir,'test.db'));let server;
 t.after(async()=>{try{if(server)await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}finally{db.close();rmSync(dir,{recursive:true,force:true});}});
 runMigrations(db,{backupDir:path.join(dir,'backups'),allowTenantMigration:true});db.transaction(()=>seedTenantDemo(db)).immediate();
 const owners=db.prepare("SELECT * FROM users WHERE role='owner' ORDER BY id").all(),owner=owners[0],foreign=owners[1];
 const lineman=db.prepare("SELECT * FROM users WHERE username='lineman1'").get();const booth=lineman.booth_id,otherBooth=db.prepare('SELECT id FROM booths WHERE workspace_id=? AND id<>?').get(owner.workspace_id,booth).id,foreignBooth=db.prepare('SELECT id FROM booths WHERE workspace_id=? LIMIT 1').get(foreign.workspace_id).id;
 // Issue test sessions directly; the real login and password-change routes are covered by Batch 2 tests.
 db.exec('UPDATE users SET must_change_password=0');const sessions=new SessionService(db),users=new UserRepository(db);const cookie=u=>`${COOKIE}=${sessions.issue(users.findForSession(u.id))}`;const a=cookie(owner),b=cookie(foreign),line=cookie(lineman);
 app.locals.db=db;server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 async function call(route,{method='GET',body,cookie,origin}={}){const headers={};if(cookie)headers.Cookie=cookie;if(body!==undefined)headers['Content-Type']='application/json';if(origin)headers.Origin=origin;const res=await fetch(base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const raw=await res.text();return {status:res.status,body:raw?JSON.parse(raw):null};}
 const route=`/api/booths/${booth}`,other=`/api/booths/${otherBooth}`,foreignRoute=`/api/booths/${foreignBooth}`;
 const post=(url,body,cookie=a)=>call(url,{method:'POST',body,cookie});const patch=(url,body,cookie=a)=>call(url,{method:'PATCH',body,cookie});
 error(await call(route+'/territories'),401,'AUTH_REQUIRED');error(await call(route+'/territories',{cookie:line}),403,'FORBIDDEN_ROLE');error(await call(foreignRoute+'/territories',{cookie:a}),404,'NOT_FOUND');
 assert.equal((await call(route+'/territories',{cookie:a})).body.items.length,3);assert.equal((await call(foreignRoute+'/territories',{cookie:b})).body.items.length,1);
 error(await post(route+'/territories',{name:'north street'}),409,'CONFLICT_DUPLICATE');const east=await post(route+'/territories',{name:'East Lane'});assert.equal(east.status,201);const east2=await post(other+'/territories',{name:'East Lane'});assert.equal(east2.status,201);error(await patch(route+'/territories/'+east2.body.id,{name:'Leak'}),404,'NOT_FOUND');error(await post(route+'/territories',{name:'Override',workspaceId:foreign.workspace_id}),400,'VALIDATION_ERROR');
 error(await call(route+'/territories',{method:'POST',body:{name:'Wrong Origin'},cookie:a,origin:'https://foreign.invalid'}),403,'FORBIDDEN_ROLE');
 const added=await post(route+'/linemen',{username:'new-http-line',displayName:'New Line',temporaryPassword:'Fixture-Password-2026'});assert.equal(added.status,201);assert.equal(Object.hasOwn(added.body,'passwordHash'),false);error(await post(other+'/linemen',{username:'NEW-HTTP-LINE',displayName:'New Line',temporaryPassword:'Fixture-Password-2026'}),409,'CONFLICT_DUPLICATE');
 error(await post(other+'/linemen/'+added.body.id+'/reset-password',{temporaryPassword:'Fixture-New-2026'}),404,'NOT_FOUND');
 const assigned=await post(route+'/territory-assignments',{territoryId:east.body.id,linemanUserId:added.body.id,effectiveFrom:'2026-12-10'});assert.equal(assigned.status,201);error(await post(other+'/territory-assignments',{territoryId:east2.body.id,linemanUserId:added.body.id,effectiveFrom:'2026-12-10'}),404,'NOT_FOUND');
 assert.equal((await call(route+'/territory-assignments?territoryId='+east.body.id,{cookie:a})).body.items[0].id,assigned.body.id);
 error(await patch(other+'/territory-assignments/'+assigned.body.id,{effectiveTo:'2026-12-12'}),404,'NOT_FOUND');
 const presets='/api/workspace/return-presets';const p=await post(presets,{productName:'HTTP Pack',packSizeMl:250});assert.equal(p.status,201);assert.equal((await call('/api/return-presets',{cookie:line})).body.items.some(x=>x.id===p.body.id),true);assert.equal((await call(presets,{cookie:b})).body.items.some(x=>x.id===p.body.id),false);error(await patch(presets+'/'+p.body.id,{active:false},b),404,'NOT_FOUND');error(await call(presets,{cookie:line}),403,'FORBIDDEN_ROLE');error(await call('/api/return-presets',{cookie:a}),403,'FORBIDDEN_ROLE');assert.equal((await patch(presets+'/'+p.body.id,{active:false})).status,200);assert.equal((await call('/api/return-presets',{cookie:line})).body.items.some(x=>x.id===p.body.id),false);
 db.prepare('UPDATE users SET must_change_password=1 WHERE id=?').run(owner.id);error(await call(route+'/territories',{cookie:a}),403,'PASSWORD_CHANGE_REQUIRED');assert.equal(runIntegrityChecks(db).ok,true);
});
