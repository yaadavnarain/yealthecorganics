import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validateFeedback,PAGES,THANK_YOU} from '../lib/feedback/validation.mjs';
import {createFeedbackHandler} from '../lib/feedback/handler.mjs';
import {isWebsiteFeedbackRoot} from '../lib/reservations/routing.mjs';
const valid=()=>({pagesRead:['Homepage','Membership'],membershipUnderstanding:'TEST: Mo pa sir. Éna “manze” ek travay.',agribusinessUnderstanding:'TEST: Not sure',membershipRequired:'Not sure',clarity:Object.fromEntries(PAGES.map(p=>[p,'Somewhat clear'])),confusing:'TEST: <words> & quotes',unanswered:'',improvement:'TEST: Explik plis an kreol.'});
test('feedback preserves Creole, quotes and literal markup safely as data',()=>{const v=validateFeedback(valid());assert.equal(v.ok,true);assert.equal(v.value.confusing,'TEST: <words> & quotes');assert.equal(v.value.membershipUnderstanding,valid().membershipUnderstanding);});
test('feedback rejects contact fields, incomplete ratings, bad choices and excessive answers',()=>{for(const patch of [{email:'x@example.com'},{pagesRead:[]},{pagesRead:['Homepage','Homepage']},{membershipUnderstanding:''},{membershipRequired:'Maybe'},{clarity:{Homepage:'Very clear'}},{confusing:'x'.repeat(2001)}])assert.equal(validateFeedback({...valid(),...patch}).ok,false);});
test('feedback accepts Not sure and normalizes Unicode',()=>{const v=validateFeedback({...valid(),membershipUnderstanding:'e\u0301',agribusinessUnderstanding:'Not sure'});assert.equal(v.ok,true);assert.equal(v.value.membershipUnderstanding,'é');});
test('feedback root rewrite is exact and leaves all other hostnames alone',()=>{assert.equal(isWebsiteFeedbackRoot(new URL('https://websitefeedback1.yealth.mu/')),true);for(const u of ['https://yealth.mu/','https://websitefeedback1.yealth.mu/other','https://evilwebsitefeedback1.yealth.mu/'])assert.equal(isWebsiteFeedbackRoot(new URL(u)),false);});
function fixture(){let time=100000;const rows=new Map();let allowed=true,fail=false;const handler=createFeedbackHandler({now:()=>time,signingSecret:'test-only-secret',allowedHosts:['websitefeedback1.yealth.mu'],store:{allow:async()=>allowed,save:async(v,k)=>{if(fail)throw Error('private database detail');if(rows.has(k)&&JSON.stringify(rows.get(k))!==JSON.stringify(v)){const e=Error();e.code='IDEMPOTENCY_CONFLICT';throw e;}rows.set(k,v);}}});const request=(method='GET',body,headers={})=>handler(new Request('https://websitefeedback1.yealth.mu/api/website-feedback',{method,headers:{origin:'https://websitefeedback1.yealth.mu',...(body?{'content-type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}));return{rows,request,advance:()=>time+=3000,allow:v=>allowed=v,fail:()=>fail=true};}
test('API accepts one submission and idempotent retries; changed payload conflicts',async()=>{const f=fixture(),token=(await(await f.request()).json()).token;f.advance();const body={...valid(),token,website:'',requestKey:randomUUID()};for(let i=0;i<2;i++){const r=await f.request('POST',body);assert.equal(r.status,201);assert.equal((await r.json()).message,THANK_YOU);}assert.equal(f.rows.size,1);assert.equal((await f.request('POST',{...body,improvement:'different'})).status,409);});
test('API rejects CSRF, spam traps, missing questions, forged tokens and oversized bodies',async()=>{const f=fixture(),token=(await(await f.request()).json()).token;f.advance();const b={...valid(),token,website:'',requestKey:randomUUID()};assert.equal((await f.request('POST',b,{origin:'https://evil.example'})).status,403);assert.equal((await f.request('POST',{...b,website:'spam'})).status,400);assert.equal((await f.request('POST',{...b,token:'forged'})).status,400);assert.equal((await f.request('POST',{...b,membershipUnderstanding:''})).status,422);assert.equal((await f.request('POST',{...b,improvement:'x'.repeat(40000)})).status,413);assert.equal(f.rows.size,0);});
test('API throttles and reports storage failure without leaking details',async()=>{const f=fixture(),token=(await(await f.request()).json()).token;f.advance();f.allow(false);assert.equal((await f.request('POST',{...valid(),token,website:'',requestKey:randomUUID()})).status,429);let last;for(let i=0;i<41;i++)last=(await f.request()).status;assert.equal(last,429);f.allow(true);f.fail();const r=await f.request('POST',{...valid(),token,website:'',requestKey:randomUUID()});assert.equal(r.status,503);assert.equal((await r.text()).includes('private database'),false);assert.equal(f.rows.size,0);});

import {createFeedbackStore} from '../lib/feedback/store.mjs';
test('cached feedback storage creates fresh per-query deadlines and parameterizes answers',async()=>{
 const calls=[];
 const store=createFeedbackStore('postgresql://membership_ingest:test@unit.neon.tech/yealth_forms',()=>({query:async(text,params,options)=>{calls.push({text,params,options});return text.includes('rate_limit')?[{allowed:true}]:[{id:params[0]}];}}));
 assert.equal(await store.allow('a'.repeat(64)),true);
 await store.save(valid(),'fee1bac0-0000-4000-8000-000000000001');
 assert.equal(await store.allow('a'.repeat(64)),true);
 assert.equal(new Set(calls.map(c=>c.options.fetchOptions.signal)).size,3);
 assert.equal(calls.every(c=>!c.options.fetchOptions.signal.aborted),true);
 assert.equal(calls[1].params[0],'fee1bac0-0000-4000-8000-000000000001');
 assert.equal(calls[1].text.includes('Mo pa sir'),false);
});
