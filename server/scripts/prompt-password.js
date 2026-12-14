// Linux/Fedora TTY input. Echo disabled using raw mode; restored even on cancellation.
import { emitKeypressEvents } from 'node:readline';
export function hiddenPassword(label){
 const input=process.stdin;
 if(!input.isTTY||!process.stdout.isTTY)return Promise.reject(new Error('TTY required.'));
 return new Promise((resolve,reject)=>{
  let value='';const original=input.isRaw;
  const finish=(err)=>{input.removeListener('keypress',onKey);input.setRawMode(Boolean(original));input.pause();process.stdout.write('\n');err?reject(err):resolve(value);};
  function onKey(str,key={}){
   if((key.ctrl&&key.name==='c')||(key.ctrl&&key.name==='d'))return finish(new Error('Cancelled.'));
   if(key.name==='return'||key.name==='enter')return finish();
   if(key.name==='backspace'){value=[...value].slice(0,-1).join('');return;}
   if(!key.ctrl&&!key.meta&&str&&!/[\x00-\x1f\x7f]/.test(str)&&[...value+str].length<=100)value+=str;
  }
  emitKeypressEvents(input);input.setRawMode(true);input.on('keypress',onKey);process.stdout.write(label);input.resume();
 });
}
