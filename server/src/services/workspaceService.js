import { WorkspaceRepository } from '../repositories/workspaceRepository.js';
import { hashPassword,validatePassword } from './passwordService.js';
import { text,invalid } from '../utils/authValidation.js';
export async function provisionWorkspace(db,{name,username,displayName,password}) {
 name=text(name,'Workspace name',1,80);username=text(username,'Username',3,40);displayName=text(displayName,'Display name',1,60);
 // Match SQLite NOCASE semantics and avoid ambiguous Unicode login identifiers.
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(username)) throw invalid('Use letters, digits, dots, underscores or hyphens for username.');
 validatePassword(password,username);
 const passwordHash=await hashPassword(password);
 return new WorkspaceRepository(db).createWithOwner({name,username,displayName,passwordHash},new Date().toISOString());
}
