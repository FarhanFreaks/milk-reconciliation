import { AppError } from '../utils/errors.js';
export const initialCatalogue = Object.freeze([
 ['Green Magic (GM)',500,10],['Delite',500,20],['Full Cream Milk (FCM)',165,30],['Full Cream Milk (FCM)',500,40],['Full Cream Milk (FCM)',1000,50]
].map(Object.freeze));
export class WorkspaceRepository {
 constructor(db) {this.db=db;}
 createWithOwner({name,username,displayName,passwordHash},stamp) {
  return this.db.transaction(()=>{
   if(this.db.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE').get(username))
    throw new AppError('CONFLICT_DUPLICATE',409,'Username is already in use.');
   const workspaceId=Number(this.db.prepare('INSERT INTO workspaces(name,created_at,updated_at) VALUES(?,?,?)').run(name,stamp,stamp).lastInsertRowid);
   const userId=Number(this.db.prepare(`INSERT INTO users(workspace_id,booth_id,username,display_name,password_hash,role,must_change_password,created_at,updated_at) VALUES(?,NULL,?,?,?,'owner',1,?,?)`).run(workspaceId,username,displayName,passwordHash,stamp,stamp).lastInsertRowid);
   const insert=this.db.prepare('INSERT INTO return_product_presets(workspace_id,product_name,pack_size_ml,sort_order,created_at) VALUES(?,?,?,?,?)');
   for(const [product,size,order] of initialCatalogue) insert.run(workspaceId,product,size,order,stamp);
   return {workspaceId,userId};
  }).immediate();
 }
 findBooth(workspaceId,boothId) {return this.db.prepare('SELECT id,name,active FROM booths WHERE workspace_id=? AND id=?').get(workspaceId,boothId);}
 listBooths(workspaceId) {
  return this.db.prepare('SELECT id,name,active FROM booths WHERE workspace_id=? ORDER BY name COLLATE NOCASE,id').all(workspaceId);
 }
 findActiveBooth(workspaceId,boothId) {
  return this.db.prepare('SELECT id,name,active FROM booths WHERE workspace_id=? AND id=? AND active=1').get(workspaceId,boothId);
 }
 boothNameExists(workspaceId,name,excludeId=0) {
  return Boolean(this.db.prepare('SELECT 1 FROM booths WHERE workspace_id=? AND name=? COLLATE NOCASE AND id<>?').get(workspaceId,name,excludeId));
 }
 insertBooth(workspaceId,name,stamp) {
  return Number(this.db.prepare('INSERT INTO booths(workspace_id,name,created_at,updated_at) VALUES(?,?,?,?)').run(workspaceId,name,stamp,stamp).lastInsertRowid);
 }
 updateBoothName(workspaceId,boothId,name,stamp) {
  return this.db.prepare('UPDATE booths SET name=?,updated_at=? WHERE workspace_id=? AND id=? AND active=1').run(name,stamp,workspaceId,boothId).changes===1;
 }
}
