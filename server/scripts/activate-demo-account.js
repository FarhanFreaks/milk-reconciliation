// Activate ONE disabled synthetic account without reseeding or modifying historical data.
import path from 'node:path';
import { existsSync,lstatSync } from 'node:fs';
import { config } from '../src/config/index.js';
import { openDatabase } from '../src/db/connection.js';
import { hashPassword,validatePassword } from '../src/services/passwordService.js';
import { hiddenPassword } from './prompt-password.js';
const username=process.argv[2];
async function main(){
 if(process.env.NODE_ENV==='production'||!process.env.DB_PATH||!/(?:^|[-_.])(?:dev|demo)(?:[-_.]|$)/i.test(path.basename(config.dbPath))||!existsSync(config.dbPath)||lstatSync(config.dbPath).isSymbolicLink())throw new Error('Explicit existing dev/demo database required.');
 if(!username||process.argv.length!==3)throw new Error('Supply only the synthetic username, never a password.');
 const db=openDatabase(config.dbPath);
 try{
  const user=db.prepare(`SELECT u.id,u.username FROM users u JOIN workspaces w ON w.id=u.workspace_id WHERE u.username=? COLLATE NOCASE AND u.password_hash='DISABLED_UNTIL_STEP_011' AND w.name IN ('Demo Workspace A','Demo Workspace B')`).get(username);
  if(!user)throw new Error('No matching disabled synthetic account.');
  console.log(`Target: ${config.dbPath}; synthetic account: ${user.username}`);
  const password=await hiddenPassword('Temporary password: ');validatePassword(password,user.username);
  if(password!==await hiddenPassword('Confirm password: '))throw new Error('Passwords do not match.');
  const hash=await hashPassword(password);
  db.transaction(()=>{
   const r=db.prepare(`UPDATE users SET password_hash=?,must_change_password=1,failed_login_count=0,locked_until=NULL,updated_at=? WHERE id=? AND password_hash='DISABLED_UNTIL_STEP_011'`).run(hash,new Date().toISOString(),user.id);
   if(r.changes!==1)throw new Error('Account changed; retry.');
   db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  }).immediate();console.log('Synthetic account activated. First login requires password change.');
 }finally{db.close();}
}
try{await main();}catch(error){console.error(error.code?'Activation failed: database or system error':error.message);process.exitCode=1;}
