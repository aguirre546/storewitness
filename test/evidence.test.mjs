import {test} from 'node:test';import assert from 'node:assert/strict';import {expectedHours,assessEvidence,brightnessOf} from '../src/evidence.mjs';
const schedule={open:'09:00',close:'18:00',timeZone:'Asia/Manila',days:[1,2,3,4,5]};
test('Schedule applies timezone, weekdays and closing boundary',()=>{assert.equal(expectedHours(schedule,Date.parse('2026-11-12T09:00:00+08:00')),'OPEN');assert.equal(expectedHours(schedule,Date.parse('2026-11-12T18:00:00+08:00')),'CLOSED');assert.equal(expectedHours(schedule,Date.parse('2026-11-14T12:00:00+08:00')),'CLOSED');});
test('Overnight hours belong to their opening day',()=>{const s={...schedule,open:'20:00',close:'02:00',days:[5]};assert.equal(expectedHours(s,Date.parse('2026-11-14T01:00:00+08:00')),'OPEN');assert.equal(expectedHours(s,Date.parse('2026-11-14T03:00:00+08:00')),'CLOSED');});
test('Invalid hours and timezones remain unknown',()=>{assert.equal(expectedHours({...schedule,open:'99:00'}),null);assert.equal(expectedHours({...schedule,timeZone:'invalid'}),null);});
test('Darkness and no people never independently assert CLOSED',()=>{const r=assessEvidence({brightness:10,people:0},schedule,Date.parse('2026-11-12T23:00:00+08:00'));assert.equal(r.status,'UNCERTAIN');assert.match(r.reason,/Likely closed/);});
test('People and lights do not independently assert OPEN',()=>{assert.equal(assessEvidence({brightness:200,people:2}).status,'UNCERTAIN');});
test('Conflicting or low-quality sign text stays uncertain',()=>{assert.equal(assessEvidence({text:'OPEN CLOSED',ocrConfidence:99}).status,'UNCERTAIN');assert.equal(assessEvidence({text:'OPEN',ocrConfidence:30}).status,'UNCERTAIN');});
test('Readable sign and schedule conflict needs confirmation',()=>{assert.equal(assessEvidence({text:'OPEN',ocrConfidence:95},schedule,Date.parse('2026-11-12T23:00:00+08:00')).status,'UNCERTAIN');assert.equal(assessEvidence({text:'OPEN',ocrConfidence:95},schedule,Date.parse('2026-11-12T12:00:00+08:00')).status,'OPEN');assert.equal(assessEvidence({text:'CLOSED',ocrConfidence:95}).status,'CLOSED');});
test('Pixel brightness is measured, empty input unknown',()=>{assert.equal(brightnessOf({width:1,height:1,data:new Uint8ClampedArray([255,255,255,255])}),255);assert.equal(brightnessOf({}),null);});
test('Both CLOSE and CLOSED normalize to CLOSED, case-insensitively',()=>{for(const text of ['CLOSE','CLOSED','close','Closed','Sorry, we are CLOSED.'])assert.equal(assessEvidence({text,ocrConfidence:96}).status,'CLOSED');});
test('Partial words do not accidentally become opening or closure signs',()=>{for(const text of ['OPENING','REOPEN','CLOSEUP','ENCLOSED'])assert.equal(assessEvidence({text,ocrConfidence:99}).status,'UNCERTAIN');});
test('OPEN and CLOSE together remain conflicting; low-confidence CLOSE is uncertain',()=>{assert.equal(assessEvidence({text:'OPEN CLOSE',ocrConfidence:99}).status,'UNCERTAIN');assert.equal(assessEvidence({text:'CLOSE',ocrConfidence:79}).status,'UNCERTAIN');});
test('Negative and contextual wording never becomes a confident store status',()=>{
 for(const text of ['NOT OPEN','NOT\nOPEN','NOT CLOSED','NOT CLOSE','WE ARE NOT OPEN','WE ARE NOT CLOSED','NOT YET OPEN','PLEASE CLOSE THE DOOR','PLEASE\nCLOSE\nTHE DOOR','KEEP THE DOOR CLOSED','OPEN THE DOOR','DO NOT CLOSE','CLOSED CIRCUIT TV','OPEN 24','OPEN 9AM TO 6PM','OPEN/CLOSED','SORRY NOT OPEN','WE WERE OPEN']){
  const r=assessEvidence({text,ocrConfidence:99,brightness:200,people:3},schedule,Date.parse('2026-11-12T12:00:00+08:00'));
  assert.equal(r.status,'UNCERTAIN',text);assert.equal(r.confidence,0,text);assert.equal(r.evidence.sign,'UNREADABLE',text);
 }
});
test('Common whole-sign forms retain opening and closure readings',()=>{
 const forms={OPEN:['OPEN','NOW OPEN','OPEN NOW','WE ARE OPEN','YES WE ARE OPEN',"WE’RE OPEN","YES, WE’RE NOW OPEN!"],CLOSED:['CLOSE','CLOSED','NOW CLOSED','CLOSED NOW','CURRENTLY CLOSED','TEMPORARILY CLOSED','WE ARE CLOSED',"Sorry, we’re closed.",'SORRY\nWE ARE\nCLOSED','SORRY WE ARE TEMPORARILY CLOSED','CLOSED TODAY','CLOSED FOR TODAY','CLOSED FOR THE DAY','CLOSED FOR LUNCH','CLOSED FOR A BREAK']};
 for(const [expected,texts] of Object.entries(forms))for(const text of texts)assert.equal(assessEvidence({text,ocrConfidence:99}).status,expected,text);
});
test('Invalid or out-of-range OCR confidence cannot authorize a sign',()=>{
 for(const ocrConfidence of [NaN,Infinity,-Infinity,101,-1])assert.equal(assessEvidence({text:'OPEN',ocrConfidence}).status,'UNCERTAIN');
});
