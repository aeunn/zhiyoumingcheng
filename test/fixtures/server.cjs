const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const http=require('node:http'), {EventEmitter}=require('node:events');
const sqlite=require('sqlite3').verbose();
const workdir=fs.realpathSync(path.join(__dirname,'../..'));
const allowed=new Set(['index.html','main.js','i18n.js','style.css',path.join('data','attractions.geojson')].map(name=>path.join(workdir,name)));
const serverSource=fs.readFileSync(path.join(workdir,'server.js'),'utf8');
const safeKey='unit-fixture-only';
const liteModel='doubao-seed-2-1-lite-260915';
const chatRequests=[];
const mapRequests=[];
async function withServer(model,run,config={},source=serverSource){
 let listener,db,ready;
 const reads=[];
 let pretendSymlink=false;
 let upstream;
 let connectArk=()=>({});
 const arkAttempts=[];
 let now=Date.UTC(2026,0,1,12), destroyed=0;
 const usage=[];
 class FixtureDate extends Date {
  constructor(...args){super(...(args.length?args:[now]));}
  static now(){return now;}
 }
 const opened=new Promise(resolve=>ready=resolve);
 const auditedFs={
  realpathSync(dir){assert.equal(dir,workdir);return fs.realpathSync(dir);},
  realpath(file,done){
   assert.ok(allowed.has(file),'unexpected path lookup');
   if(pretendSymlink&&file===path.join(workdir,'main.js')){
    return queueMicrotask(()=>done(null,path.join(workdir,'test-private.local')));
   }
   fs.realpath(file,done);
  },
  readFile(file,done){
   assert.ok(allowed.has(file),'unexpected filesystem read');
   reads.push(file);fs.readFile(file,done);
  }
 };
 const proxyHttp={createServer(handler){
  listener=http.createServer((req,res)=>{
   const fakePeer=req.headers['x-fixture-peer'];
   if(fakePeer){Object.defineProperty(req.socket,'remoteAddress',{value:fakePeer,configurable:true});}
   handler(req,res);
  });
  return {on:(...args)=>listener.on(...args),listen:(_,cb)=>listener.listen(0,'127.0.0.1',()=>{cb();ready();})};
 },request(){throw Error('network forbidden in fixture');}};
 const mockArk={request(options,callback){
  if(options.hostname==='restapi.amap.com'){
   assert.equal(options.method,'GET');
   const url=new URL(options.path,'https://unit.invalid');
   assert.ok(url.searchParams.get('key')==='map-fixture');
   mapRequests.push(url);
   const results={
    '/v3/geocode/geo':{geocodes:[{citycode:'010',location:'116,40'}]},
    '/v3/weather/utf8/air/010':{lives:[{aqi:'22',level:'good',primary:'fixture'}]},
    '/v3/weather/geo.json':{lives:[{weather:'clear',temperature:'23',humidity:'37',windpower:'2'}]},
    '/v3/direction/driving':{route:{paths:[{distance:'520',duration:'97',steps:[{polyline:'116,40;116.01,40.02;116.03,40',tmcs:[{status:'clear'}]}]}]}},
    '/v3/place/detail':{pois:[{name:'fixture POI'}]}
   };
   assert.ok(Object.hasOwn(results,url.pathname));
   const request=new EventEmitter();
   request.end=()=>queueMicrotask(()=>{
    const response=new EventEmitter();
    callback(response);
    response.emit('data',JSON.stringify({status:'1',...results[url.pathname]}));
    response.emit('end');
   });
   return request;
  }
  assert.equal(options.hostname,'ark.cn-beijing.volces.com');
  assert.equal(options.path,'/api/v3/chat/completions');
  assert.equal(options.method,'POST');
  assert.ok(options.headers.Authorization==='Bearer '+safeKey,'unexpected fixture authorization');
  const request=new EventEmitter();
  arkAttempts.push(performance.now());
  const connection=connectArk(arkAttempts.length);
  let text='';
  request.write=chunk=>{text+=chunk;};
  request.setTimeout=()=>{};
  let cancelled=false;
  request.destroy=()=>{if(cancelled)return; cancelled=true;destroyed++;queueMicrotask(()=>request.emit('error',Error('fixture abort')));};
  queueMicrotask(()=>{
   if(cancelled)return;
   const socket=new EventEmitter();
   socket.connecting=!connection.reused;
   socket.authorized=Boolean(connection.reused);
   request.reusedSocket=Boolean(connection.reused);
   request.emit('socket',socket);
   if(connection.reused)return;
   if(connection.tlsError||!connection.errorCode){
    socket.connecting=false;
    socket.emit('connect');
   }
   if(connection.errorCode){
    request.emit('error',Object.assign(Error('fixture connection failure'),{code:connection.errorCode}));
    return;
   }
   socket.authorized=true;
   socket.emit('secureConnect');
  });
  request.end=(last='')=>queueMicrotask(async ()=>{
   text+=last;
   const requestBody=JSON.parse(text);
   chatRequests.push(requestBody);
   const content=await upstream(requestBody);
   if(cancelled)return;
   if(content?.testTransportError){
    request.emit('error',Object.assign(Error('fixture upstream connection failed'),{code:'ECONNRESET'}));
    return;
   }
   const response=new EventEmitter();
   response.statusCode=content?.testStatus??(content?.testQuota||content?.testPaused||content?.testOther429?429:200);
   response.setEncoding=()=>{};
   callback(response);
   if(content?.testQuota||content?.testPaused){
    response.emit('data',JSON.stringify({error:{code:content.testPaused?'SetLimitExceeded':'QuotaExceeded',message:'synthetic private '+safeKey},model:'hidden-fixture'}));
    response.emit('end');return;
   }
   if(content?.testOther429){
    response.emit('data',JSON.stringify({error:{code:'ServerOverloaded',message:'synthetic private '+safeKey}}));
    response.emit('end');return;
   }
   if(content?.testResponseAborted){
    response.emit('aborted');
    response.emit('error',Object.assign(Error('fixture upstream response failed'),{code:'ECONNRESET'}));
    return;
   }
   if(content?.testBody!==undefined){
    response.emit('data',content.testBody);response.emit('end');return;
   }
   if(content?.testInvalidJSON){
    response.emit('data','not-json');response.emit('end');return;
   }
   response.emit('data',JSON.stringify({choices:[{message:{content:typeof content==='string'?content:JSON.stringify(content)}}],model:'fixture-private-upstream-model',usage:{total_tokens:321}}));
   response.emit('end');
  });
  return request;
 }};
 const fixtures={http:proxyHttp,https:mockArk,'node:crypto':require('node:crypto'),'node:timers/promises':require('node:timers/promises'),'./ai-catalog':require('../../ai-catalog'),fs:auditedFs,path,'dotenv':{config(){}},'sqlite3':{verbose:()=>({Database:function(){return db=new sqlite.Database(':memory:');}})}};
 function send(target,method='GET',data,overrides={}){
  let req;
  const promise=new Promise((resolve,reject)=>{
   req=http.request({
    hostname:'127.0.0.1',port:listener.address().port,path:target,method,agent:false,
    headers:{...(data!==undefined?{'Content-Type':'application/json'}:{}),...overrides.headers}
   },res=>{
    const body=[];
    res.on('data',b=>body.push(b));
    res.on('end',()=>{resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(body)});if(overrides.holdOpen)req.destroy();});
   });
   req.on('error',reject);
   const content=typeof data==='string'?data:data===undefined?undefined:JSON.stringify(data);
   if(overrides.holdOpen)req.write(content||' ');
   else req.end(content);
  });
  return {promise,cancel:()=>req.destroy()};
 }
 const get=(...args)=>send(...args).promise;
 try{
  vm.runInNewContext(source,{
   require:id=>{assert.ok(Object.hasOwn(fixtures,id),'unexpected runtime dependency');return fixtures[id];},
   __dirname:workdir,process:{env:{ARK_API_KEY:safeKey,ARK_MODEL:model,...config}},URL,URLSearchParams,Buffer,AbortController,Date:FixtureDate,performance,setTimeout,clearTimeout,console:{log(...args){usage.push(args);},error(){}}
  });
  await opened;
  upstream=()=> 'Fixture answer';
  await run({get,send,reads,usage,arkAttempts,advance:ms=>{now+=ms;},destroyed:()=>destroyed,
   setSymlink:flag=>{pretendSymlink=flag;},setUpstream:mode=>{upstream=mode;},setArkConnection:mode=>{connectArk=mode;}});
 }finally{
  if(listener)await new Promise(resolve=>{listener.close(resolve);listener.closeAllConnections();});
  if(db)await new Promise(resolve=>db.close(resolve));
 }
}

module.exports = { withServer, liteModel, chatRequests, mapRequests, safeKey, allowed };
