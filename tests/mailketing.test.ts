import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MailketingClient,MailketingError,readMailketingConfig,canonicalMessageId,type MailketingConfig } from '../packages/email/src/mailketing.js';

const config:MailketingConfig={apiToken:'token-uji-1234567890',fromName:'BimbelDesk',timeoutMs:1000,
  alamat:{support:'support@bimbeldesk.com',finance:'finance@bimbeldesk.com',promo:'promo@bimbeldesk.com'}};
const envelope={pengirim:'support' as const,recipient:'orang@contoh.id',subject:'Halo',html:'<p>Isi</p>'};

function fetchPalsu(jawab:(url:string,init:RequestInit)=>Response|Promise<Response>) {
  const panggilan:Array<{url:string;init:RequestInit}>=[];
  const f=(async(url:string|URL|Request,init?:RequestInit)=>{panggilan.push({url:String(url),init:init!});return jawab(String(url),init!);}) as typeof fetch;
  return {f,panggilan};
}
const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
async function hasil(p:Promise<unknown>) {
  try {await p;return 'ok';} catch(e){assert.ok(e instanceof MailketingError);return `${e.outcome}:${e.code}`;}
}

test('sends through REST API v2 with the token header and the sender for the kind of mail', async()=>{
  const {f,panggilan}=fetchPalsu(()=>json(200,{success:true,data:{message_id:'<abc@mailketing>'}}));
  const c=new MailketingClient(config,{fetch:f});
  assert.deepEqual(await c.kirim({...envelope,pengirim:'finance'}),{messageId:'abc@mailketing'});
  const p=panggilan[0]!;
  assert.equal(p.url,'https://api.mailketing.co.id/api/v2/send');
  assert.equal((p.init.headers as Record<string,string>)['X-Api-Token'],'token-uji-1234567890');
  assert.equal(p.init.redirect,'error');
  assert.deepEqual(JSON.parse(String(p.init.body)),{from_name:'BimbelDesk',from_email:'finance@bimbeldesk.com',recipient:'orang@contoh.id',subject:'Halo',content:'<p>Isi</p>'});
  assert.equal(c.alamat('promo'),'promo@bimbeldesk.com');
});

test('outcomes: 4xx rejected, 5xx/network/malformed unknown, invalid envelope not sent', async()=>{
  const dengan=(r:()=>Response|Promise<Response>)=>new MailketingClient(config,{fetch:fetchPalsu(r).f}).kirim(envelope);
  assert.equal(await hasil(dengan(()=>json(401,{}))),'rejected:MAILKETING_REJECTED_401');
  assert.equal(await hasil(dengan(()=>json(422,{}))),'rejected:MAILKETING_REJECTED_422');
  assert.equal(await hasil(dengan(()=>json(500,{}))),'unknown:MAILKETING_SEND_OUTCOME_UNKNOWN');
  assert.equal(await hasil(dengan(()=>json(408,{}))),'unknown:MAILKETING_SEND_OUTCOME_UNKNOWN');
  assert.equal(await hasil(dengan(()=>{throw new TypeError('network');})),'unknown:MAILKETING_SEND_OUTCOME_UNKNOWN');
  assert.equal(await hasil(dengan(()=>new Response('bukan json',{status:200}))),'unknown:MAILKETING_SEND_OUTCOME_UNKNOWN');
  assert.equal(await hasil(dengan(()=>json(200,{success:false}))),'unknown:MAILKETING_SEND_OUTCOME_UNKNOWN');
  assert.equal(await hasil(dengan(()=>json(200,{success:true,data:{message_id:'a b'}}))),'unknown:MAILKETING_MESSAGE_ID_INVALID');
  const {f,panggilan}=fetchPalsu(()=>json(200,{success:true,data:{message_id:'x'}}));
  const c=new MailketingClient(config,{fetch:f});
  assert.equal(await hasil(c.kirim({...envelope,subject:'Baris\r\nBcc: x@y.z'})),'not_sent:MAILKETING_ENVELOPE_INVALID');
  assert.equal(await hasil(c.kirim({...envelope,recipient:'bukan-email'})),'not_sent:MAILKETING_ENVELOPE_INVALID');
  assert.equal(panggilan.length,0,'an invalid envelope never reaches the network');
});

test('the test endpoint override only accepts plain-http localhost', ()=>{
  assert.throws(()=>new MailketingClient(config,{baseUrl:'https://contoh.id'}),/TEST_ENDPOINT_INVALID/);
  assert.doesNotThrow(()=>new MailketingClient(config,{baseUrl:'http://127.0.0.1:9999'}));
});

test('config: off without a token, defaults to the bimbeldesk.com senders, invalid values throw', ()=>{
  assert.equal(readMailketingConfig({}),null);
  assert.equal(readMailketingConfig({MAILKETING_API_TOKEN:'  '}),null);
  const c=readMailketingConfig({MAILKETING_API_TOKEN:'token-uji-1234567890'})!;
  assert.deepEqual(c.alamat,{support:'support@bimbeldesk.com',finance:'finance@bimbeldesk.com',promo:'promo@bimbeldesk.com'});
  assert.equal(c.fromName,'BimbelDesk');assert.equal(c.timeoutMs,10000);
  assert.throws(()=>readMailketingConfig({MAILKETING_API_TOKEN:'CHANGE_ME'}),/MAILKETING_CONFIGURATION_INVALID/);
  assert.throws(()=>readMailketingConfig({MAILKETING_API_TOKEN:'token-uji-1234567890',MAILKETING_FINANCE_EMAIL:'bukan'}),/MAILKETING_CONFIGURATION_INVALID/);
  assert.throws(()=>readMailketingConfig({MAILKETING_API_TOKEN:'token-uji-1234567890',MAILKETING_FROM_NAME:'A\nB'}),/MAILKETING_CONFIGURATION_INVALID/);
  assert.equal(canonicalMessageId('<a@b>'),'a@b');
});
