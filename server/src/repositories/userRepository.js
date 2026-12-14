// Global username lookup is restricted to authentication; no unscoped business CRUD.
const SELECT = `SELECT u.*, w.name AS workspace_name, w.active AS workspace_active,
 b.name AS booth_name, b.active AS booth_active FROM users u
 JOIN workspaces w ON w.id=u.workspace_id
 LEFT JOIN booths b ON b.id=u.booth_id AND b.workspace_id=u.workspace_id`;
export class UserRepository {
  constructor(db) { this.db=db; }
  findForLogin(username) { return this.db.prepare(SELECT+' WHERE u.username=? COLLATE NOCASE').get(username); }
  findForSession(userId) { return this.db.prepare(SELECT+' WHERE u.id=?').get(userId); }
  findInWorkspace(workspaceId,userId) { return this.db.prepare(SELECT+' WHERE u.workspace_id=? AND u.id=?').get(workspaceId,userId); }
  failed(user,now,limit,lockMs) {
    const stamp=new Date(now).toISOString();
    const current=this.findForSession(user.id);
    if (!current || current.password_hash!==user.password_hash) return;
    if (Date.parse(current.locked_until)>now) return;
    const count=(current.locked_until?0:current.failed_login_count)+1;
    this.db.prepare(`UPDATE users SET failed_login_count=?,locked_until=?,updated_at=? WHERE id=? AND workspace_id=?`)
      .run(count,count>=limit?new Date(now+lockMs).toISOString():null,stamp,current.id,current.workspace_id);
  }
  successful(user,now) {
    const stamp=new Date(now).toISOString();
    this.db.prepare(`UPDATE users SET failed_login_count=0,locked_until=NULL,last_login_at=?,updated_at=? WHERE id=? AND workspace_id=?`).run(stamp,stamp,user.id,user.workspace_id);
  }
  changePassword(user,hash,now) {
    const result=this.db.prepare(`UPDATE users SET password_hash=?,must_change_password=0,failed_login_count=0,locked_until=NULL,updated_at=? WHERE id=? AND workspace_id=? AND password_hash=?`).run(hash,new Date(now).toISOString(),user.id,user.workspace_id,user.password_hash);
    return result.changes===1;
  }
}
export function publicUser(u) {
 return {id:u.id,username:u.username,displayName:u.display_name,role:u.role,workspaceId:u.workspace_id,workspaceName:u.workspace_name,boothId:u.booth_id,boothName:u.booth_name??null,mustChangePassword:Boolean(u.must_change_password)};
}
export function enabled(u) { return !!u && u.active===1 && u.workspace_active===1 && (u.role==='owner' || (u.role==='lineman' && u.booth_active===1)); }
