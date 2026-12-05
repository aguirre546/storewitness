import {test} from 'node:test';
import assert from 'node:assert/strict';
import {api,hash} from '../src/server.mjs';
import {localDB} from '../src/local-db.mjs';

const now=1800000000000;
const secret=()=>crypto.randomUUID()+crypto.randomUUID();
const proposal=()=>({replacementToken:secret(),replacementRecoveryCode:secret()});
const req=(path,body,token)=>new Request('https://replacement.test'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
async function fixture(fn){const db=localDB();try{const response=await api(req('/api/boards',{name:'Credential replacement fixture',mode:'camera'}),db,now);assert.equal(response.status,201);const b=await response.json();await fn(db,b,'/api/boards/'+b.id);}finally{db.close();}}
const row=(db,id)=>db.prepare('SELECT * FROM boards WHERE id=?').bind(id).first();

test('A privately backed-up rotation remains usable when its committed response is lost',()=>fixture(async(db,b,p)=>{
 const proposed=proposal();
 const committed=await api(req(p+'/rotate',proposed,b.token),db,now+1000);assert.equal(committed.status,200);
 // The caller deliberately does not consume the replacement response body.
 assert.equal((await api(req(p+'/pair',{},proposed.replacementToken),db,now+2000)).status,200);
 assert.equal((await api(req(p+'/pair',{},b.token),db,now+2000)).status,401);
 const saved=await row(db,b.id),state=JSON.parse(saved.state);
 assert.equal(saved.token_hash,await hash(proposed.replacementToken));assert.equal(state.recoveryHash,await hash(proposed.replacementRecoveryCode));
 for(const value of [b.token,...Object.values(proposed)])assert.ok(!saved.state.includes(value));
 assert.equal((await api(req(p+'/recover',{recoveryCode:proposed.replacementRecoveryCode}),db,now+3000)).status,200);
}));

test('A privately backed-up recovery remains usable when its committed response is lost',()=>fixture(async(db,b,p)=>{
 const original=await(await api(req(p+'/rotate',{},b.token),db,now+1000)).json(),proposed=proposal();
 const committed=await api(req(p+'/recover',{recoveryCode:original.recoveryCode,...proposed}),db,now+2000);assert.equal(committed.status,200);
 assert.equal((await api(req(p+'/pair',{},proposed.replacementToken),db,now+3000)).status,200);
 assert.equal((await api(req(p+'/pair',{},original.token),db,now+3000)).status,401);
 assert.equal((await api(req(p+'/recover',{recoveryCode:original.recoveryCode}),db,now+3000)).status,401);
 assert.equal((await api(req(p+'/recover',{recoveryCode:proposed.replacementRecoveryCode}),db,now+4000)).status,200);
}));

test('Partial, malformed, equal and previously used proposals cannot mutate active credentials',()=>fixture(async(db,b,p)=>{
 const original=await(await api(req(p+'/rotate',{},b.token),db,now+1000)).json();
 const device=await(await api(req(p+'/device-key',{},original.token),db,now+2000)).json();
 const equal=secret(),before=await row(db,b.id);
 const invalid=[{replacementToken:secret()},{replacementRecoveryCode:secret()},
  {replacementToken:null,replacementRecoveryCode:secret()},
  {replacementToken:'x'.repeat(72),replacementRecoveryCode:secret()},
  {replacementToken:secret().replace(/-4/g,'-1'),replacementRecoveryCode:secret()},
  {replacementToken:equal,replacementRecoveryCode:equal},
  {replacementToken:original.token,replacementRecoveryCode:secret()},
  {replacementToken:secret(),replacementRecoveryCode:original.token},
  {replacementToken:original.recoveryCode,replacementRecoveryCode:secret()},
  {replacementToken:secret(),replacementRecoveryCode:original.recoveryCode},
  {replacementToken:device.deviceToken,replacementRecoveryCode:secret()}];
 for(const proposed of invalid){
  assert.equal((await api(req(p+'/rotate',proposed,original.token),db,now+3000)).status,400);
  const after=await row(db,b.id);assert.equal(after.state,before.state);assert.equal(after.token_hash,before.token_hash);assert.equal(after.revision,before.revision);
 }
 assert.equal((await api(req(p+'/pair',{},original.token),db,now+4000)).status,200);
 assert.equal((await api(req(p+'/recover',{recoveryCode:original.recoveryCode,replacementToken:secret()}),db,now+4000)).status,400);
 assert.equal((await api(req(p+'/recover',{recoveryCode:original.recoveryCode}),db,now+5000)).status,200);
}));

test('Concurrent proposed recoveries create one successor and expose no secret in public reads',()=>fixture(async(db,b,p)=>{
 const original=await(await api(req(p+'/rotate',{},b.token),db,now+1000)).json();
 const proposals=[proposal(),proposal(),proposal()];
 const responses=await Promise.all(proposals.map(proposed=>api(req(p+'/recover',{recoveryCode:original.recoveryCode,...proposed}),db,now+2000)));
 assert.equal(responses.filter(response=>response.status===200).length,1);assert.ok(responses.every(response=>[200,401,409].includes(response.status)));
 for(let i=0;i<responses.length;i++)assert.equal((await api(req(p+'/pair',{},proposals[i].replacementToken),db,now+3000)).status,responses[i].status===200?200:401);
 const publicText=await(await api(req(p),db,now+3000)).text();
 for(const value of [b.token,original.token,original.recoveryCode,...proposals.flatMap(Object.values)])assert.ok(!publicText.includes(value));
 for(const field of ['token_hash','deviceHash','recoveryHash','replacementToken','replacementRecoveryCode'])assert.ok(!publicText.includes('"'+field+'"'));
}));

test('Legacy rotation and recovery without proposed replacements still work',()=>fixture(async(db,b,p)=>{
 const rotated=await(await api(req(p+'/rotate',{},b.token),db,now+1000)).json();assert.match(rotated.token,/^[a-f0-9-]{72}$/);assert.notEqual(rotated.token,rotated.recoveryCode);
 const recovered=await(await api(req(p+'/recover',{recoveryCode:rotated.recoveryCode}),db,now+2000)).json();
 assert.equal((await api(req(p+'/pair',{},recovered.token),db,now+3000)).status,200);assert.notEqual(recovered.token,rotated.token);
}));
