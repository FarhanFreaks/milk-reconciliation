export class AssignmentRepository {
 constructor(db){this.db=db;}
 findTerritory(workspaceId,boothId,territoryId){return this.db.prepare('SELECT id,name,active FROM territories WHERE workspace_id=? AND booth_id=? AND id=?').get(workspaceId,boothId,territoryId);}
 findForDate(workspaceId,boothId,userId,date){return this.db.prepare(`SELECT t.id,t.name,t.active FROM territory_assignments a JOIN territories t ON t.id=a.territory_id AND t.workspace_id=a.workspace_id AND t.booth_id=a.booth_id WHERE a.workspace_id=? AND a.booth_id=? AND a.lineman_user_id=? AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?) AND t.active=1`).all(workspaceId,boothId,userId,date,date);}
 findRound(workspaceId,boothId,roundId){return this.db.prepare('SELECT id,territory_id,lineman_user_id,delivery_date,status FROM daily_rounds WHERE workspace_id=? AND booth_id=? AND id=?').get(workspaceId,boothId,roundId);}
}
