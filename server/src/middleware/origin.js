import { AppError } from '../utils/errors.js';
const safe=new Set(['GET','HEAD','OPTIONS']);
export function sameOrigin(req,_res,next){
 if(safe.has(req.method))return next();
 const origin=req.get('Origin'),fetchSite=req.get('Sec-Fetch-Site');
 const denied=()=>next(new AppError('FORBIDDEN_ROLE',403,'Request origin is not permitted.'));
 if(fetchSite==='cross-site')return denied();
 if(!origin)return !fetchSite||fetchSite==='same-origin'||fetchSite==='none'?next():denied(); // CLI/native requests without Origin.
 const allowed=new Set([`${req.protocol}://${req.get('Host')}`]);
 if(process.env.APP_ORIGIN)allowed.add(process.env.APP_ORIGIN);
 // Vite local proxy only; never allow arbitrary dev origins in production.
 if(process.env.NODE_ENV!=='production' && ['localhost','127.0.0.1','::1'].includes(req.hostname)){
  allowed.add('http://localhost:5173');allowed.add('http://127.0.0.1:5173');
 }
 return allowed.has(origin)?next():denied();
}
export function rejectScopeOverrides(req,_res,next){
 const forbidden=new Set(['workspaceId','workspace_id','boothId','booth_id','role']);
 function contains(value){const queue=[value];while(queue.length){const item=queue.pop();if(item&&typeof item==='object')for(const [k,v] of Object.entries(item)){if(forbidden.has(k))return true;if(v&&typeof v==='object')queue.push(v);}}return false;}
 if(contains(req.body)||contains(req.query))return next(new AppError('VALIDATION_ERROR',400,'Client scope overrides are not allowed.'));
 next();
}
