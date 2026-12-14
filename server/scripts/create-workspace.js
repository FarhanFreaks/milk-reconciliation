// Trusted OS administrator only; no HTTP provisioning or secret in argv/env.
import { createInterface } from 'node:readline/promises';
import { openDatabase } from '../src/db/connection.js';
import { config } from '../src/config/index.js';
import { provisionWorkspace } from '../src/services/workspaceService.js';
import { hiddenPassword } from './prompt-password.js';
import { existsSync } from 'node:fs';
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('Interactive terminal required.');
 if(!process.env.DB_PATH||!existsSync(config.dbPath))throw new Error('Set DB_PATH to an existing migrated database.');
 console.log(`Target database: ${config.dbPath}`);
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let name,username,displayName;
 try{
  if(await rl.question('Type CREATE to confirm target: ')!=='CREATE')throw new Error('Cancelled.');
  name=await rl.question('Workspace name: ');username=await rl.question('Owner username: ');displayName=await rl.question('Owner display name: ');
 }finally{rl.close();}
 const password=await hiddenPassword('Temporary password: ');
 if(password!==await hiddenPassword('Confirm password: '))throw new Error('Passwords do not match.');
 const db=openDatabase(config.dbPath);
 try{
  if(!db.prepare('SELECT 1 FROM schema_migrations WHERE version=3').get())throw new Error('Migration 003 required.');
  const result=await provisionWorkspace(db,{name,username,displayName,password});
  console.log('Workspace and owner created:',result,'Owner must change password on first login.');
 }finally{db.close();}
}
try{await main();}catch(error){console.error(error.name==='AppError'?error.message:('Provisioning failed: '+(error.code?'database or system error: '+error.code:error.message)));process.exitCode=1;}
