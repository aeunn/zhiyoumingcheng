const test = require('node:test');
const assert = require('node:assert/strict');
const { withServer, liteModel, chatRequests, safeKey, allowed } = require('./fixtures/server.cjs');
const { frontFor } = require('./fixtures/catalog.cjs');

const json=r=>JSON.parse(r.body);
const question={message:'\u51fa\u53d1\u524d\u5e94\u8be5\u51c6\u5907\u4ec0\u4e48\uff1f'};
const codeIs=(r,status,code)=>{
 assert.equal(r.status,status);
 const payload=json(r);
 assert.equal(payload.code,code);
 assert.equal(payload.success,false);
 assert.equal(payload.catalogProtocol,'zhiyou-catalog-v1');
 assert.ok(typeof payload.error==='string'&&payload.error.length>0);
 assert.ok(!r.body.toString().includes(safeKey));
};
const waitFor=async predicate=>{
 const end=Date.now()+3000;
 while(!predicate()){
  assert.ok(Date.now()<end,'timed out waiting for fixture event');
  await new Promise(r=>setTimeout(r,2));
 }
};
const fixtureHost='https://tour.example';

function aiLogs(logs) {
 return logs.flatMap(([line]) => line.startsWith('{"event":"ai.') ? [JSON.parse(line)] : []);
}

async function diagnosticsAreUsefulAndRedacted() {
 await withServer(liteModel, async ({get, usage, setUpstream}) => {
  const visited = new Set();
  const privateMessage = 'private-message-fixture';
  const privatePlace = 'private-place-fixture';
  const body = {message:privateMessage, context:{attractions:[{name:privatePlace, coordinates:[1,2]}]}};

  async function check(fixture, expectedStatus, expectedDetails) {
   setUpstream(() => fixture);
   const reply = await get('/api/chat', 'POST', body, {
    headers:{Origin:fixtureHost, 'X-Request-Id':'untrusted-fixture-id'}
   });
   assert.equal(reply.status, expectedStatus);
   assert.match(reply.headers['access-control-expose-headers'], /X-Request-Id/i);
   const id = reply.headers['x-request-id'];
   assert.match(id, /^[0-9a-f-]{36}$/);
   assert.equal(visited.has(id), false);
   visited.add(id);
   const events = aiLogs(usage).filter(event => event.requestId === id);
   assert.deepEqual(events.map(event => event.event), ['ai.request.received', 'ai.upstream.finished', 'ai.request.finished']);
   const [, upstream, finished] = events;
   assert.equal(upstream.attempt, 1);
   assert.equal(upstream.mode, 'general');
   assert.equal(upstream.cancelled, false);
   for (const [field, value] of Object.entries(expectedDetails)) assert.equal(upstream[field], value, field);
   assert.ok(upstream.elapsedMs >= 0);
   assert.ok(finished.elapsedMs >= upstream.elapsedMs);
   assert.equal(finished.status, expectedStatus);
   assert.equal(finished.code, json(reply).code ?? null);
   assert.equal(finished.cancelled, false);
  }

  await check('private-response-fixture', 200, {outcome:'success', upstreamStatus:200, emptyContent:false});
  await check({testQuota:true}, 429, {outcome:'http_error', upstreamStatus:429, upstreamErrorCode:'QuotaExceeded'});
  await check({testStatus:500, testBody:JSON.stringify({error:{code:safeKey, message:privateMessage}})}, 502,
   {outcome:'http_error', upstreamStatus:500, upstreamErrorCode:'UNKNOWN_CODE'});
  await check({testTransportError:true}, 502, {outcome:'request_error', upstreamStatus:null, networkError:'ECONNRESET'});
  await check({testResponseAborted:true}, 502, {outcome:'response_aborted', upstreamStatus:200, emptyContent:null});
  await check({testInvalidJSON:true}, 502, {outcome:'invalid_json', upstreamStatus:200, emptyBody:false});
  await check({testBody:'  '}, 502, {outcome:'empty_body', upstreamStatus:200, emptyBody:true, emptyContent:null});
  await check({testBody:JSON.stringify({choices:[{message:{content:' '}, finish_reason:'length'}]})}, 502,
   {outcome:'empty_content', upstreamStatus:200, emptyBody:false, emptyContent:true, finishReason:'length'});
  await check('blocked ' + safeKey, 502, {outcome:'blocked_sensitive_content', emptyContent:false});

  setUpstream(() => 'not structured model JSON');
  const front = frontFor(get);
  const catalog = front.context.getAIMapContext();
  const reply = await get('/api/chat', 'POST', {message:'请推荐三个景点。', context:catalog});
  assert.equal(reply.status, 200);
  const model = aiLogs(usage).find(event => event.requestId === reply.headers['x-request-id'] && event.event === 'ai.model.output');
  assert.ok(model?.invalidJson && model.fallback && model.accepted);
  assert.equal(model.mode, 'catalog');

  const serialized = JSON.stringify(usage);
  for (const value of [safeKey, privateMessage, privatePlace, 'private-response-fixture',
   'not structured model JSON', 'untrusted-fixture-id', 'Authorization', catalog.attractions[0].name]) {
   assert.equal(serialized.includes(value), false);
  }
 }, {AI_ALLOWED_ORIGINS:fixtureHost, AI_REQUESTS_PER_MINUTE:'30'});
}

async function inputsAndOrigins(){
 await withServer(liteModel,async ({get,reads,usage,setSymlink})=>{
  const sent=chatRequests.length;
  const front=frontFor(get);
  const actual=front.context.getAIMapContext();
  const initial=await get('/api/chat','POST',{message:'\u63a8\u8350\u4e09\u4e2a\u666f\u70b9\u3002',context:actual,model:'client-value',baseURL:'https://fixture.invalid',max_tokens:1},{headers:{Origin:fixtureHost}});
  assert.equal(initial.status,200);
  assert.equal(initial.headers['access-control-allow-origin'],fixtureHost);
  assert.equal(json(initial).catalog.received,actual.attractions.length);
  assert.equal(json(initial).catalog.valid,actual.attractions.length);
  assert.match(json(initial).answer,/\u7cfb\u7edf\u5185\u666f\u70b9\u63a8\u8350/);
  assert.equal(chatRequests.at(-1).model,liteModel);
  assert.equal(chatRequests.at(-1).max_tokens,400);
  assert.equal(chatRequests.at(-1).temperature,0.7);
  assert.equal(chatRequests.at(-1).thinking.type,'disabled');
  const larger={attractions:Array.from({length:20},(_,i)=>actual.attractions.map(p=>({...p,name:p.name+' \u6d4b\u8bd5\u76ee\u5f55\u6837\u672c '+i}))).flat()};
  const expanded=await get('/api/chat','POST',{message:'\u63a8\u8350\u4e09\u4e2a\u666f\u70b9\u3002',context:larger});
  assert.equal(expanded.status,200);
  assert.equal(json(expanded).catalog.received,larger.attractions.length);
  assert.equal(json(expanded).catalog.valid,larger.attractions.length);

  const general=await get('/api/chat','POST',question);
  assert.equal(json(general).answer,'Fixture answer');
  assert.equal(json(general).catalog.mode,'general');
  assert.equal(json(general).data,undefined);
  assert.equal(chatRequests.at(-1).max_tokens,800);
  assert.equal(chatRequests.length-sent,3);
  const logs=usage.filter(([label])=>label==='AI usage UTC');
  assert.equal(logs.length,3);
  assert.equal(logs.at(-1)[1].reportedTokens,963);
  assert.equal(logs.at(-1)[1].reportedCalls,3);
  assert.ok(!JSON.stringify(usage).includes(safeKey));

  const preflight=await get('/api/chat','OPTIONS',undefined,{headers:{Origin:fixtureHost,'Access-Control-Request-Method':'POST'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers['access-control-allow-origin'],fixtureHost);
  assert.match(preflight.headers['access-control-allow-headers'],/Content-Type/);
  codeIs(await get('/api/chat','OPTIONS',undefined,{headers:{Origin:'https://elsewhere.example'}}),403,'AI_ORIGIN_DENIED');
  const sameOrigin=await get('/api/chat?capabilities=catalog','GET',undefined,{headers:{Origin:'https://same.example',Host:'same.example'}});
  assert.equal(sameOrigin.status,200);
  assert.equal(sameOrigin.headers['access-control-allow-origin'],'https://same.example');
  assert.equal((await get('/api/chat?capabilities=catalog+')).status,405);
  assert.equal((await get('/api/chat?capabilities=catalog')).status,200);
  assert.equal((await get('/api/chat-other','POST',question)).status,404);
  codeIs(await get('/api/chat','PUT',question),405,'AI_METHOD');
  codeIs(await get('/api/chat','POST',question,{headers:{'Content-Type':'text/plain'}}),415,'AI_CONTENT_TYPE');
  const cross=await get('/api/chat','POST',question,{headers:{Origin:'https://elsewhere.example'}});
  codeIs(cross,403,'AI_ORIGIN_DENIED');
  assert.equal(cross.headers['access-control-allow-origin'],undefined);
  assert.equal(chatRequests.length-sent,3);

  for(const denied of ['/.env','/.git/config','/favorites.db','/server.js','/ai-catalog.js','/server.log']){
   const response=await get(denied);
   assert.equal(response.status,404);
  }
  assert.equal((await get('/main.js')).status,200);
  setSymlink(true);
  assert.equal((await get('/main.js')).status,404);
  assert.ok(reads.every(p=>allowed.has(p)));
 },{AI_ALLOWED_ORIGINS:fixtureHost,AI_REQUESTS_PER_MINUTE:'30'});
}

async function invalidAndBodyLimits(){
 await withServer(liteModel,async ({get,send})=>{
  const before=chatRequests.length;
  codeIs(await get('/api/chat','POST',{message:'\u65c5'.repeat(2001)}),400,'AI_MESSAGE_TOO_LONG');
  for(const invalid of [[],{message:13},{message:'\u65c5\u6e38',context:null},{message:'\u65c5\u6e38',context:{attractions:'bad'}},'{invalid JSON']){
   codeIs(await get('/api/chat','POST',invalid),400,'AI_INVALID_REQUEST');
  }
  codeIs(await get('/api/chat','POST',{message:'  '}),400,'AI_MESSAGE_REQUIRED');
  codeIs(await get('/api/chat','POST',{...question,pad:'x'.repeat(262144)}),413,'AI_BODY_TOO_LARGE');
  const chunked=send('/api/chat','POST','x'.repeat(262145),{headers:{'Transfer-Encoding':'chunked'},holdOpen:true});
  codeIs(await chunked.promise,413,'AI_BODY_TOO_LARGE');
  assert.equal(chatRequests.length,before);
  const boundary=await get('/api/chat','POST',{message:'\u65c5'.repeat(2000)});
  assert.equal(boundary.status,200);
  const list=await get('/api/favorites');
  assert.deepEqual(json(list),[]);
  const hugeFavorite=await get('/api/favorites','POST',{attraction_id:'large',name:'fixture',description:'x'.repeat(32768)});
  assert.equal(hugeFavorite.status,413);
  const chunkedFavorite=send('/api/favorites','POST','x'.repeat(32769),{headers:{'Transfer-Encoding':'chunked'},holdOpen:true});
  assert.equal((await chunkedFavorite.promise).status,413);
  const payload={attraction_id:'test-park',name:'Fixture park'};
  assert.equal((await get('/api/favorites','POST',payload)).status,200);
  assert.equal(json(await get('/api/favorites/check?attraction_id=test-park')).isFavorite,true);
  assert.equal((await get('/api/favorites?attraction_id=test-park','DELETE')).status,200);
  assert.equal(json(await get('/api/favorites/check?attraction_id=test-park')).isFavorite,false);
  assert.equal((await get('/api/favorites/check')).status,400);
  assert.equal((await get('/api/favorites','PUT',payload)).status,405);
  assert.equal((await get('/api/favorites-other')).status,404);
  assert.equal((await get('/api/poi/detail?name=Fixture')).status,200);
 },{AI_REQUESTS_PER_MINUTE:'30'});
}

async function rateAndConcurrency(){
 await withServer(liteModel,async ({get,advance})=>{
  const before=chatRequests.length;
  for(let i=0;i<6;i++)assert.equal((await get('/api/chat','POST',question,{headers:{'X-Forwarded-For':'198.51.100.'+(i+5)}})).status,200);
  const denied=await get('/api/chat','POST',question,{headers:{'X-Forwarded-For':'198.51.100.217'}});
  codeIs(denied,429,'AI_RATE_LIMITED');
  assert.equal(denied.headers['retry-after'],'60');
  assert.equal(chatRequests.length-before,6);
  advance(60001);
  assert.equal((await get('/api/chat','POST',question)).status,200);
 });
 await withServer(liteModel,async ({get,setUpstream})=>{
  const holds=[];
  const before=chatRequests.length;
  setUpstream(()=>new Promise(resolve=>holds.push(resolve)));
  const busy=peer=>get('/api/chat','POST',question,{headers:{'X-Fixture-Peer':peer}});
  const first=busy('192.0.2.1');
  await waitFor(()=>holds.length===1);
  codeIs(await busy('192.0.2.1'),429,'AI_CLIENT_BUSY');
  const second=busy('192.0.2.2');
  const third=busy('192.0.2.3');
  await waitFor(()=>holds.length===3);
  codeIs(await busy('192.0.2.4'),503,'AI_SERVER_BUSY');
  assert.equal(chatRequests.length-before,3);
  holds.forEach(complete=>complete('Fixture released'));
  for(const result of await Promise.all([first,second,third]))assert.equal(result.status,200);
  setUpstream(()=>'Fixture recovery');
  assert.equal((await busy('192.0.2.4')).status,200);
 });
}
async function timeoutFailuresAndRelease(){
 await withServer(liteModel,async ({get,send,setUpstream,destroyed,usage})=>{
  setUpstream(()=>new Promise(()=>{}));
  const timedOut = await get('/api/chat','POST',question);
  codeIs(timedOut,504,'AI_TIMEOUT');
  const timeoutEvent = aiLogs(usage).find(event => event.requestId === timedOut.headers['x-request-id'] && event.event === 'ai.upstream.finished');
  assert.equal(timeoutEvent?.outcome,'timeout');
  assert.equal(timeoutEvent.cancelled,false);
  assert.equal(destroyed(),1);
  setUpstream(()=>({testTransportError:true}));
  codeIs(await get('/api/chat','POST',question),502,'AI_UPSTREAM_UNAVAILABLE');
  setUpstream(()=>({testInvalidJSON:true}));
  codeIs(await get('/api/chat','POST',question),502,'AI_UPSTREAM_UNAVAILABLE');
  setUpstream(()=> 'Model content repeats '+safeKey);
  codeIs(await get('/api/chat','POST',question),502,'AI_UPSTREAM_UNAVAILABLE');
  setUpstream(()=>({testQuota:true}));
  codeIs(await get('/api/chat','POST',question),429,'AI_QUOTA_EXHAUSTED');
  setUpstream(()=>({testPaused:true}));
  codeIs(await get('/api/chat','POST',question),429,'AI_QUOTA_EXHAUSTED');
  setUpstream(()=>({testOther429:true}));
  codeIs(await get('/api/chat','POST',question),503,'AI_UPSTREAM_BUSY');
  const upload=send('/api/chat','POST','{"message":',{headers:{'Transfer-Encoding':'chunked'},holdOpen:true});
  codeIs(await upload.promise,408,'AI_UPLOAD_TIMEOUT');
  setUpstream(()=> 'Recovered');
  assert.equal(json(await get('/api/chat','POST',question)).answer,'Recovered');

  setUpstream(()=>new Promise(()=>{}));
  const base=chatRequests.length;
  const connection=send('/api/chat','POST',question);
  const cancelled=connection.promise.catch(()=>null);
  await waitFor(()=>chatRequests.length===base+1);
  const id = aiLogs(usage).at(-1).requestId;
  connection.cancel();
  await cancelled;
  await waitFor(()=>destroyed()===2);
  const events = aiLogs(usage).filter(event => event.requestId === id);
  assert.deepEqual(events.map(event => event.event), ['ai.request.received', 'ai.upstream.finished', 'ai.request.finished']);
  const finished = events.filter(event => event.event === 'ai.request.finished');
  assert.equal(finished.length,1);
  assert.equal(finished[0].cancelled,true);
  assert.equal(finished[0].status,null);
  const upstream = events.filter(event => event.event === 'ai.upstream.finished');
  assert.equal(upstream.length,1);
  assert.equal(upstream[0].outcome,'client_cancelled');
  assert.equal(upstream[0].cancelled,true);
  setUpstream(()=> 'Recovered after disconnect');
  assert.equal(json(await get('/api/chat','POST',question)).answer,'Recovered after disconnect');
 },{AI_UPSTREAM_TIMEOUT_MS:'120',REQUEST_BODY_TIMEOUT_MS:'85',AI_REQUESTS_PER_MINUTE:'30'});
}
async function dailyBudget(){
 await withServer(liteModel,async ({get,advance,usage,setUpstream})=>{
  const before=chatRequests.length;
  assert.equal((await get('/api/chat','POST',question)).status,200);
  assert.equal((await get('/api/chat','POST',question)).status,200);
  codeIs(await get('/api/chat','POST',question),429,'AI_DAILY_BUDGET');
  assert.equal(chatRequests.length-before,2);
  const firstUsage=usage.filter(([label])=>label==='AI usage UTC').at(-1)[1];
  assert.equal(firstUsage.reportedTokens,642);
  advance(24*60*60*1000);
  assert.equal((await get('/api/chat','POST',question)).status,200);
  const newUsage=usage.filter(([label])=>label==='AI usage UTC').at(-1)[1];
  assert.equal(newUsage.calls,1);
  assert.equal(newUsage.reportedTokens,321);
  assert.notEqual(newUsage.date,firstUsage.date);
 },{AI_DAILY_CALL_LIMIT:'2'});
 await withServer(liteModel,async ({get,setUpstream})=>{
  const before=chatRequests.length;
  const front=frontFor(async()=>{throw Error('only catalog fixture');});
  setUpstream(()=>({places:[]}));
  codeIs(await get('/api/chat','POST',{message:'\u8bf7\u63a8\u8350\u4e09\u4e2a\u7cfb\u7edf\u5916\u666f\u70b9\u3002',context:front.context.getAIMapContext()}),429,'AI_DAILY_BUDGET');
  assert.equal(chatRequests.length-before,1);
  const local=await get('/api/chat','POST',{message:'\u8bf7\u63a8\u8350\u66fc\u5f7b\u65af\u7279\u5e02\u7684\u666f\u70b9\u3002',context:front.context.getAIMapContext()});
  assert.equal(local.status,200);
  assert.match(json(local).answer,/\u6682\u65e0/);
  assert.equal(chatRequests.length-before,1);
 },{AI_DAILY_CALL_LIMIT:'1'});
}

test("D07 and S05 accept the complete catalog and restrict cross-origin and static access", inputsAndOrigins);
test("D05 and D07 validate payloads and preserve isolated SQLite favorites", invalidAndBodyLimits);
test("D07 limits frequency and concurrent calls by direct peer", rateAndConcurrency);
test("D07 releases capacity after timeout, disconnect, and upstream errors", timeoutFailuresAndRelease);
test("D07 enforces and resets its daily budget and tracks reported use", dailyBudget);
test('AI diagnostics correlate status, transport and model failures without recording private fields', diagnosticsAreUsefulAndRedacted);

test('Ark retries one pre-write timeout and charges both attempts to the daily budget', async () => {
 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection}) => {
  const sentBefore = chatRequests.length;
  setArkConnection(attempt => attempt === 1 ? {errorCode:'ETIMEDOUT'} : {});
  const front = frontFor(get);
  const request = {message:'帮我制定两日旅游计划', context:front.context.getAIMapContext()};
  const reply = await get('/api/chat', 'POST', request);
  assert.equal(reply.status, 200);
  assert.equal(json(reply).catalog.mode, 'plan');
  assert.equal(arkAttempts.length, 2);
  assert.ok(arkAttempts[1] - arkAttempts[0] >= 700);
  assert.equal(chatRequests.length - sentBefore, 1);
  assert.equal(chatRequests.at(-1).messages.at(-1).content, request.message);
  const events = aiLogs(usage).filter(event => event.requestId === reply.headers['x-request-id']);
  const attempts = events.filter(event => event.event === 'ai.upstream.finished');
  assert.deepEqual(attempts.map(event => [
   event.attempt, event.outcome, event.connectionStage, event.retryKind, event.retryReason
  ]), [
   [1, 'request_error', 'dns_or_tcp', null, null],
   [2, 'success', 'response', 'network', 'ETIMEDOUT']
  ]);
  assert.ok(events.some(event => event.event === 'ai.upstream.retry' && event.delayMs === 750));
  const counts = usage.find(([label]) => label === 'AI usage UTC')[1];
  assert.equal(counts.calls, 2);
  assert.equal(counts.reportedCalls, 1);
  codeIs(await get('/api/chat', 'POST', question), 429, 'AI_DAILY_BUDGET');
  assert.equal(arkAttempts.length, 2);
 }, {AI_DAILY_CALL_LIMIT:'2'});

 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection}) => {
  setArkConnection(() => ({errorCode:'EAI_AGAIN'}));
  codeIs(await get('/api/chat', 'POST', question), 429, 'AI_DAILY_BUDGET');
  assert.equal(arkAttempts.length, 1);
  assert.ok(aiLogs(usage).some(event => event.event === 'ai.upstream.retry' && event.outcome === 'budget_exhausted'));
 }, {AI_DAILY_CALL_LIMIT:'1'});
});

test('Ark network and model-output retries share two upstream slots', async () => {
 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection, setUpstream}) => {
  const sentBefore = chatRequests.length;
  setArkConnection(attempt => ({errorCode:attempt === 1 ? 'ECONNRESET' : 'EAI_AGAIN', tlsError:attempt === 1}));
  const failed = await get('/api/chat', 'POST', question);
  codeIs(failed, 502, 'AI_UPSTREAM_UNAVAILABLE');
  const attempts = aiLogs(usage).filter(event =>
   event.requestId === failed.headers['x-request-id'] && event.event === 'ai.upstream.finished');
  assert.deepEqual(attempts.map(event => [event.networkError, event.connectionStage]), [
   ['ECONNRESET', 'tls_handshake'], ['EAI_AGAIN', 'dns_or_tcp']
  ]);
  assert.equal(arkAttempts.length, 2);
  assert.equal(chatRequests.length, sentBefore);

  const front = frontFor(get);
  const askOutside = {message:'请推荐三个系统外景点。', context:front.context.getAIMapContext()};
  setUpstream(() => ({places:[]}));
  setArkConnection(attempt => attempt === 3 || attempt === 6 ? {errorCode:'ETIMEDOUT'} : {});
  const netThenModel = await get('/api/chat', 'POST', askOutside);
  assert.equal(netThenModel.status, 200);
  assert.match(json(netThenModel).answer, /未取得可用/);
  assert.equal(arkAttempts.length, 4);
  const modelThenNet = await get('/api/chat', 'POST', askOutside);
  codeIs(modelThenNet, 502, 'AI_UPSTREAM_UNAVAILABLE');
  assert.equal(arkAttempts.length, 6);
 });
});

test('Ark skips retry when the caller disconnects during the wait', async () => {
 await withServer(liteModel, async ({send, get, usage, arkAttempts, setArkConnection}) => {
  setArkConnection(() => ({errorCode:'ETIMEDOUT'}));
  const connection = send('/api/chat', 'POST', question);
  const closed = connection.promise.catch(() => null);
  await waitFor(() => aiLogs(usage).some(event => event.event === 'ai.upstream.retry' && event.outcome === 'scheduled'));
  connection.cancel();
  await closed;
  await waitFor(() => aiLogs(usage).some(event => event.event === 'ai.upstream.retry' && event.outcome === 'client_cancelled'));
  assert.equal(arkAttempts.length, 1);
  setArkConnection(() => ({}));
  assert.equal((await get('/api/chat', 'POST', question)).status, 200);
  assert.equal(arkAttempts.length, 2);
 });
});

test('Ark retry uses the remaining deadline and skips a wait that cannot fit', async () => {
 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection, setUpstream}) => {
  setArkConnection(attempt => attempt === 1 ? {errorCode:'ETIMEDOUT'} : {});
  setUpstream(() => new Promise(() => {}));
  codeIs(await get('/api/chat', 'POST', question), 504, 'AI_TIMEOUT');
  assert.equal(arkAttempts.length, 2);
  const logs = aiLogs(usage);
  const retry = logs.find(event => event.event === 'ai.upstream.finished' && event.attempt === 2);
  assert.equal(retry.outcome, 'timeout');
  assert.ok(retry.elapsedMs < 850);
  assert.ok(logs.find(event => event.event === 'ai.request.finished').elapsedMs < 1550);
 }, {AI_UPSTREAM_TIMEOUT_MS:'1100'});

 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection}) => {
  setArkConnection(() => ({errorCode:'ETIMEDOUT'}));
  codeIs(await get('/api/chat', 'POST', question), 502, 'AI_UPSTREAM_UNAVAILABLE');
  assert.equal(arkAttempts.length, 1);
  assert.ok(aiLogs(usage).some(event => event.event === 'ai.upstream.retry' && event.outcome === 'insufficient_time'));
 }, {AI_UPSTREAM_TIMEOUT_MS:'600'});
});

test('Ark does not retry after HTTP data may have been sent or for permanent failures', async () => {
 await withServer(liteModel, async ({get, usage, arkAttempts, setArkConnection, setUpstream}) => {
  for (const reused of [false, true]) {
   setArkConnection(() => ({reused}));
   setUpstream(() => ({testTransportError:true}));
   const reply = await get('/api/chat', 'POST', question);
   codeIs(reply, 502, 'AI_UPSTREAM_UNAVAILABLE');
   const event = aiLogs(usage).find(event =>
    event.requestId === reply.headers['x-request-id'] && event.event === 'ai.upstream.finished');
   assert.equal(event.connectionStage, 'request_write');
   assert.equal(event.reusedSocket, reused);
  }
  assert.equal(arkAttempts.length, 2);

  setArkConnection(() => ({errorCode:'CERT_HAS_EXPIRED', tlsError:true}));
  codeIs(await get('/api/chat', 'POST', question), 502, 'AI_UPSTREAM_UNAVAILABLE');
  setArkConnection(() => ({}));
  for (const [status, code] of [[401,'AuthenticationError'], [400,'InvalidParameter'], [429,'QuotaExceeded']]) {
   setUpstream(() => ({testStatus:status, testBody:JSON.stringify({error:{code}})}));
   codeIs(await get('/api/chat', 'POST', question), status === 429 ? 429 : 502,
    status === 429 ? 'AI_QUOTA_EXHAUSTED' : 'AI_UPSTREAM_UNAVAILABLE');
  }
  assert.equal(arkAttempts.length, 6);
  assert.equal(aiLogs(usage).filter(event => event.event === 'ai.upstream.retry').length, 0);
 });
});
