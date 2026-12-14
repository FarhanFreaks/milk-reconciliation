import { AppError } from '../utils/errors.js';
import { WorkspaceRepository } from '../repositories/workspaceRepository.js';
import { hashPassword,validatePassword } from './passwordService.js';
import { text,invalid,exactBody,positiveId } from '../utils/authValidation.js';
import { notFound } from './accessPolicy.js';

const duplicateBooth=()=>new AppError('CONFLICT_DUPLICATE',409,'Booth name already exists.');
const boothView=booth=>({id:booth.id,name:booth.name,active:Boolean(booth.active)});

export class WorkspaceService {
 constructor(db,{clock=Date.now}={}){this.db=db;this.workspaces=new WorkspaceRepository(db);this.clock=clock;}
 listBooths(user){
  return {workspace:{id:user.workspaceId,name:user.workspaceName},items:this.workspaces.listBooths(user.workspaceId).map(boothView)};
 }
 createBooth(workspaceId,body){
  const name=text(exactBody(body,['name']).name,'Booth name',1,60);
  return this.db.transaction(()=>{
   if(this.workspaces.boothNameExists(workspaceId,name))throw duplicateBooth();
   const now=new Date(this.clock()).toISOString();
   const id=this.workspaces.insertBooth(workspaceId,name,now);
   return {id,name,active:true};
  }).immediate();
 }
 renameBooth(workspaceId,boothId,body){
  const id=positiveId(boothId);
  return this.db.transaction(()=>{
   // Verify booth ownership/activity before validating body so foreign IDs return 404 even on empty payloads.
   if(!this.workspaces.findActiveBooth(workspaceId,id))throw notFound();
   const name=text(exactBody(body,['name']).name,'Booth name',1,60);
   if(this.workspaces.boothNameExists(workspaceId,name,id))throw duplicateBooth();
   const now=new Date(this.clock()).toISOString();
   this.workspaces.updateBoothName(workspaceId,id,name,now);
   return {id,name,active:true};
  }).immediate();
 }
}

export async function provisionWorkspace(db,{name,username,displayName,password}) {
 name=text(name,'Workspace name',1,80);username=text(username,'Username',3,40);displayName=text(displayName,'Display name',1,60);
 // Match SQLite NOCASE semantics and avoid ambiguous Unicode login identifiers.
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(username)) throw invalid('Use letters, digits, dots, underscores or hyphens for username.');
 validatePassword(password,username);
 const passwordHash=await hashPassword(password);
 return new WorkspaceRepository(db).createWithOwner({name,username,displayName,passwordHash},new Date().toISOString());
}
