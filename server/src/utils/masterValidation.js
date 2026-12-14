import { AppError } from './errors.js';
import { invalid, dateOnly } from './authValidation.js';
export function fields(value, required=[], optional=[]) {
 if(!value||typeof value!=='object'||Array.isArray(value)||required.some(k=>!Object.hasOwn(value,k))||Object.keys(value).some(k=>![...required,...optional].includes(k)))throw invalid('Unexpected or missing request fields.');
 return value;
}
export function patch(value,allowed){fields(value,[],allowed);if(!Object.keys(value).length)throw invalid('Supply at least one field.');return value;}
export function bool(value){if(typeof value!=='boolean')throw invalid('Expected a boolean.');return value;}
export function queryBool(value){if(value===undefined||value==='false')return false;if(value==='true')return true;throw invalid('Expected true or false.');}
export function integer(value,min=Number.MIN_SAFE_INTEGER,max=Number.MAX_SAFE_INTEGER){if(!Number.isSafeInteger(value)||value<min||value>max)throw invalid('Invalid integer.');return value;}
export function previousDay(day){dateOnly(day);const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return dateOnly(d.toISOString().slice(0,10));}
export const rule=(name,message)=>new AppError('BUSINESS_RULE_VIOLATION',422,message,{rule:name});
export const duplicate=()=>new AppError('CONFLICT_DUPLICATE',409,'A record with that unique value already exists.');
