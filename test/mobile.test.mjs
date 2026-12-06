import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MOBILE_STORE_KEY,parsePublicStore,readMobileStore,saveMobileStore,installGuide,publicPhoneLink} from '../web/mobile.mjs';
const origin='https://studio.victoraguirre.site', id='11111111-1111-4111-8111-111111111111';
function store(initial={}) {const data=new Map(Object.entries(initial));return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key),data};}
test('Phone app accepts public IDs and owned customer links while rejecting private and external inputs',()=>{
  for(const value of [id,' '+id+' ',origin+'/?store='+id,origin+'/?view=customer&store='+id,'https://storewitness.pages.dev/?store='+id]) assert.equal(parsePublicStore(value,origin),id);
  assert.equal(parsePublicStore('http://127.0.0.1:4330/?store='+id,'http://127.0.0.1:4330'),id);
  for(const value of ['',null,'my-private-key','rtsp://user:secret@camera.local/stream',origin+'/?store='+id+'&token=private',origin+'/?store='+id+'&view=operator',origin+'/?store='+id+'&store='+id,origin+'/?store='+id+'&view=customer&view=customer',origin+'/?store='+id+'#private',origin+'/inspect?store='+id,'https://attacker.example/?store='+id,'https://studio.victoraguirre.site.attacker.example/?store='+id,'https://user:private@studio.victoraguirre.site/?store='+id,'http://studio.victoraguirre.site/?store='+id,origin+'/?store=invalid']) assert.equal(parsePublicStore(value,origin),null,String(value));
});
test('An optional phone bookmark stores exactly one public UUID and is removed when consent is absent',()=>{
  const storage=store();assert.equal(saveMobileStore(storage,id,false),false);assert.equal(storage.data.size,0);
  assert.equal(saveMobileStore(storage,id,true),true);assert.deepEqual([...storage.data],[[MOBILE_STORE_KEY,id]]);assert.equal(readMobileStore(storage,true),id);
  assert.equal(readMobileStore(storage,false),null);assert.equal(storage.data.size,0);
  storage.setItem(MOBILE_STORE_KEY,JSON.stringify({id,token:'private',status:'OPEN'}));assert.equal(readMobileStore(storage,true),null);assert.equal(storage.data.size,0);
  assert.equal(saveMobileStore(storage,'private-key',true),false);assert.equal(storage.data.size,0);
  const blocked={getItem(){throw Error('Blocked');},setItem(){throw Error('Blocked');},removeItem(){throw Error('Blocked');}};assert.equal(readMobileStore(blocked,true),null);assert.equal(saveMobileStore(blocked,id,true),false);
});
test('Installation guidance covers iPhone, touch iPad, Android and unsupported browser fallback',()=>{
  assert.equal(installGuide({userAgent:'iPhone'}).platform,'iPhone or iPad');assert.equal(installGuide({platform:'MacIntel',maxTouchPoints:5}).platform,'iPhone or iPad');
  assert.match(installGuide({userAgent:'iPhone'}).steps.join(' '),/Share.*Add to Home Screen/);assert.equal(installGuide({userAgent:'Android'}).platform,'Android');assert.match(installGuide().steps.join(' '),/bookmark/);
});
test('Phone handoff carries only a public UUID and never a credential or arbitrary URL',()=>{
  assert.equal(publicPhoneLink(id),'/mobile?store='+id);for(const value of [null,undefined,'private-key','https://example.com/?token=secret',id+'&token=secret'])assert.equal(publicPhoneLink(value),'/mobile');
});
test('Manifest launches a public phone hub and contains deployable correctly sized PNG icons',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../web/app.webmanifest',import.meta.url),'utf8'));assert.equal(manifest.start_url,'/mobile');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');assert.equal(manifest.id,'/mobile');
  for(const icon of manifest.icons){assert.ok(icon.src.startsWith('/icons/'));assert.ok(!icon.src.includes('?'));const buffer=await readFile(new URL('../web'+icon.src,import.meta.url));assert.equal(buffer.toString('hex',0,8),'89504e470d0a1a0a');const [width,height]=icon.sizes.split('x').map(Number);assert.equal(buffer.readUInt32BE(16),width);assert.equal(buffer.readUInt32BE(20),height);}
  assert.ok(manifest.icons.some(icon=>icon.sizes==='192x192'));assert.ok(manifest.icons.some(icon=>icon.sizes==='512x512'&&icon.purpose==='maskable'));
});
