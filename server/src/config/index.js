import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
function hours(name,fallback){const n=Number(process.env[name]??fallback);if(!Number.isFinite(n)||n<=0||n>168)throw new Error(`Invalid ${name}`);return n*3600000;}
export const config={
 port:Number(process.env.PORT||3000),
 dbPath:path.resolve(root,process.env.DB_PATH||'data/milk.db'),
 backupDir:path.resolve(root,process.env.BACKUP_DIR||'../milk-backups'),
 businessTimeZone:process.env.BUSINESS_TZ||'Asia/Kolkata',
 sessionSecret:process.env.SESSION_SECRET,
 ownerIdleMs:hours('OWNER_IDLE_HOURS',8),
 linemanIdleMs:hours('LINEMAN_IDLE_HOURS',12),
};
