const assert=require('node:assert/strict');
const vm=require('node:vm');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const test = require('node:test');
const source = require('node:fs').readFileSync(require('node:path').join(__dirname,'../main.js'),'utf8');
const root = acorn.parse(source,{ecmaVersion:'latest'});
const fetchBlocks = root.body.filter(n => n.expression?.callee?.type === 'FunctionExpression' &&
 source.slice(n.start,n.end).includes('window.fetch ='));
const code=node=>source.slice(node.start,node.end);
const iife=node=>node.expression?.type==='CallExpression'&&node.expression.callee.type==='FunctionExpression';
const locateBlock=flag=>root.body.find(n=>iife(n)&&code(n).includes('window.'+flag));

const groundFunctions=['resetView','getSelectedRouteOrigin','clearRouteResult','escapeHtml','clearRoutes'];
const isDef=(node,names)=>node.type==='FunctionDeclaration'&&names.includes(node.id.name);
const isVar=(node,name)=>node.type==='VariableDeclaration'&&node.declarations.some(d=>d.id.name===name);
function mockSources(){
 class Source{
   constructor(){this.features=[];}
   clear(){this.features=[];}
   getFeatures(){return this.features;}
   addFeature(x){this.features.push(x);}
   addFeatures(items){this.features.push(...items);}
   getExtent(){return [0,0,4,4];}
 }
 class LineString{
   constructor(coords){this.coords=coords;}
   getExtent(){return [0,0,4,4];}

 }
 class Point{constructor(c){this.c=c;} setCoordinates(c){this.c=c;} getCoordinates(){return this.c;}}
 class Feature{
   constructor(properties){this.properties={...properties};}
   getGeometry(){return this.properties.geometry;}
   get(k){return this.properties[k];}
   getProperties(){return this.properties;}
   setProperties(properties){Object.assign(this.properties,properties);}
   setStyle(style){this.style=style;}
 }
 class Holder{constructor(options){this.options=options;}}
 const ol={
   Feature,geom:{Point,LineString},layer:{Vector:Holder},source:{Vector:Source},
   style:Object.fromEntries(['Style','Icon','Circle','Stroke','Fill','Text'].map(k=>[k,Holder])),
   extent:{isEmpty:()=>false,createEmpty:()=>[],extend:()=>{}}
 };
 return {Source,Feature,Point,ol};
}
function makeWorld(){
 assert.equal(fetchBlocks.length,2);
 const {Source,ol}=mockSources();
 const elements=new Map(), calls=[], timers=new Map(), alerts=[];
 let id=1,nativeRoute='success',sdkMode='known',nativeInterceptor;
 const sdkCalls=[];
 const waitingSdk=[];
 const data=new Map([['zhiyou_mingcheng_favorites_final','[{"id":"poi-1","name":"poi-one"}]']]);
 const entry=(initialId)=>{
   const a={id:initialId||'',value:'',innerHTML:'',firstElementChild:{},selectedOptions:[],style:{},classList:{add(){},remove(){}},options:[],
     listeners:new Map(),
     addEventListener(type,fn){this.listeners.set(type,fn);},
     fire(type){this.listeners.get(type)?.({target:this});},
     appendChild(child){elements.set(child.id,child);},
     remove(){elements.delete(a.id);},
     querySelector(){return a;}
   };
   if(initialId)elements.set(initialId,a);
   return a;
 };
 for(const id of ['weatherPanel','routeModal','routeOrigin','routeOriginSelect','routeDestination','routeResult','trackOrigin','trackWaypoints','trackDestination','trackModal','trackListContent','trackListModal','trackActionButtons','selectedTrackName','featureInfo','infoPanel','favoriteBtn','routeStrategy']){
   entry(id);
 }
 const routeSelect=elements.get('routeOriginSelect');
 Object.defineProperty(routeSelect,'selectedOptions',{get(){return this.options.filter(option=>option.value===this.value);}});
 ol.format={GeoJSON:class{readFeatures(data){return data.features.map(item=>new ol.Feature({name:item.properties.name,geometry:new ol.geom.Point(item.geometry.coordinates)}));}}};
 const document={
   body:entry(),head:entry(),
   getElementById:id=>elements.get(id)||null,
   createElement:()=>entry(),
   querySelector:()=>entry(),
   querySelectorAll:()=>Array.from({length:10},()=>entry())
 };
 const a=[0,0], bend=[1,1], b=[2,0];
 const mockSteps=(road,withTraffic=true)=>[{
  road,instruction:'continue on real road',distance:3250,time:540,
  path:[a,bend,b],
  ...(withTraffic?{tmcs:[{status:'畅通',path:[a,bend]},{status:'拥堵',path:[bend,b]}]}:{})
 }];
 const native=async (input,init)=>{
   calls.push({layer:0,input,init});
   if(nativeInterceptor)return nativeInterceptor(input,init);
   const url=typeof input==='string'?input:input.url||input.href;
   if(url.startsWith('/api/route?')){
      if(nativeRoute==='html')return new Response('<h1>route unavailable</h1>',{status:404,headers:{'content-type':'text/html'}});
      if(nativeRoute==='empty')return Response.json({status:'0',info:'no road'});
      if(nativeRoute==='noTraffic')return Response.json({status:'1',route:{paths:[{distance:3600,duration:600,steps:mockSteps('REST road no traffic',false)}]}});
      return Response.json({status:'1',route:{paths:[{distance:3600,duration:600,steps:[{
       road:'REST road',instruction:'take REST road',distance:3600,duration:600,polyline:'0,0;1,1;2,0',
       tmcs:[{status:'缓行',polyline:'0,0;1,1'},{status:'拥堵',polyline:'1,1;2,0'}]
      }]}]}});
   }
   if(url.endsWith('attractions.geojson'))return Response.json({type:'FeatureCollection',features:[]});
   return Response.json({native:true});
 };
 let fetch=native, installing=0;
 const target={
   console:{log(){},warn(){},error(){}},Response,URL,URLSearchParams,ol,document,
   localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
   map:{
    addLayer(){},removeInteraction(){},
    renderSync(){},
    getView:()=>({fit(){},getCenter:()=>[20,20],animate(){}})
   },
   setTimeout(fun,delay){const token=id++;timers.set(token,{fun,delay});return token;},
   clearTimeout(token){timers.delete(token);},
   trackSource:new Source(),trackMarkerSource:new Source(),routeSource1:new Source(),routeSource2:new Source(),
   originMarkerSource:new Source(),destinationMarkerSource:new Source(),originCoords:null,
   drawInteraction:{name:'draw'},selectInteraction:{name:'select'},attractionsSource:new Source(),
   bootstrap:{Modal:class Modal{show(){}static getInstance(){return {hide(){}};}}},
   alert(message){alerts.push(message);},
   confirm:()=>true,
   showInfoPanel(){},
   supplementProvinceCityAttractions(){},
   normalizeAttractionCategories(){},
   normalizeAttractionProvinceCityFields(){},
   refreshAllQueryAnalysisDropdowns(){},
   AMap:{
    plugin(name,handler){handler();},DrivingPolicy:{LEAST_TIME:1},
    LngLat:class LngLat{constructor(lon,lat){this.lng=lon;this.lat=lat;}getLng(){return this.lng;}getLat(){return this.lat;}},
    Driving:class Driving{
     search(start,end,config,callback){
      if(!callback)callback=config;
      sdkCalls.push({origin:[start.lng,start.lat],destination:[end.lng,end.lat],waypoints:(config.waypoints||[]).map(p=>[p.lng,p.lat])});
      if(sdkMode==='pending')return;
      if(sdkMode==='held-error'){waitingSdk.push(()=>callback('error',{info:'OLD_SDK_FAILURE'}));return;}
      if(sdkMode==='error')return callback('error',{info:'NO_ROAD'});
      if(sdkMode==='zero')return callback('complete',{routes:[{distance:0,time:0,steps:[{path:[a,a]}]}]});
      const withTraffic=sdkMode==='known'||sdkMode==='held';
      const steps=mockSteps(start.lng===5?'SDK second road':'SDK road',withTraffic);
      if(start.lng===5){
       steps[0].path=[[5,1],[6,2],[7,1]];
       if(withTraffic)steps[0].tmcs=[{status:'畅通',path:[[5,1],[6,2]]},{status:'拥堵',path:[[6,2],[7,1]]}];
       steps[0].instruction='continue on second real road';
      }
      if(config?.waypoints) {
       const startPoint=[start.lng,start.lat],endPoint=[end.lng,end.lat];
       const midpoint=[(start.lng+end.lng)/2,(start.lat+end.lat)/2+0.2];
       steps[0].path=[startPoint,midpoint,endPoint];
       if(withTraffic)steps[0].tmcs=[{status:'畅通',path:[startPoint,midpoint]},{status:'拥堵',path:[midpoint,endPoint]}];
      }
      if(typeof config==='function')steps[0].path=[[start.lng,start.lat],[start.lng+1,start.lat+1],[end.lng,end.lat]].map(p=>({lng:p[0],lat:p[1]}));
      const route={routes:[{distance:start.lng===5?5800:3250,time:start.lng===5?720:540,steps}]};
      if(sdkMode==='held'){waitingSdk.push(()=>callback('complete',route));return;}
      callback('complete',route);
     }
    }
   }
 };
 Object.defineProperty(target,'fetch',{
   get(){return fetch;},set(fn){const layer=installing;fetch=(input,init)=>{calls.push({layer,input,init});return fn(input,init);};}
 });
 target.window=target;
 const ctx=vm.createContext(target);
 vm.runInContext(root.body.filter(n=>isDef(n,groundFunctions)).map(code).join('\n'),ctx);
 for(const name of ['routeOriginInput','routeOriginSelect']){
  const declaration=root.body.find(n=>isVar(n,name));
  if(declaration)vm.runInContext(code(declaration),ctx);
 }
 const versionDeclaration=root.body.find(n=>isVar(n,'routeRenderVersion'));
 if(versionDeclaration)vm.runInContext(code(versionDeclaration),ctx);
 vm.runInContext(root.body.filter(n=>isDef(n,['planRoute','getTrafficColor','getTrafficIcon','formatDuration','getLocalFavorites','saveLocalFavorites','getFavoriteName','findFeatureByAttractionId','isFavorite','toggleFavorite','updateFavoriteButton'])||isVar(n,'LOCAL_FAVORITES_KEY')).map(code).join('\n'),ctx);
 vm.runInContext(code(root.body.find(n=>isVar(n,'originalFetch'))),ctx);
 for(const node of root.body.filter(n=>fetchBlocks.includes(n)||n===locateBlock('__amapStablePatchInstalled')||n===locateBlock('__amapTrafficSummaryPatchInstalled')||n===locateBlock('__routeTrafficPanelAutoTextInstalled'))){
   installing=['__githubPagesPatchInstalledV2','__staticRouteFinalPatchInstalled','__amapStablePatchInstalled','__amapTrafficSummaryPatchInstalled','__routeTrafficPanelAutoTextInstalled','__amapTrafficSegmentRouteInstalled'].findIndex(flag=>code(node).includes('window.'+flag))+1;
   assert.ok(installing);
   vm.runInContext(code(node),ctx);
 }
 for(const node of root.body.filter(n=>n.type==='ExpressionStatement'&&/^(?:routeOrigin(?:Input|Select)|document\.getElementById\('routeOriginSelect'\))\.addEventListener\(/.test(code(n)))){
  vm.runInContext(code(node),ctx);
 }
 return {
  target,sdkCalls,calls,alerts,
  setMode(mode){sdkMode=mode;},setNative(mode){nativeRoute=mode;},setInterceptor(fn){nativeInterceptor=fn;},waitingSdk,entry,
  flush(delay){for(const [key,rec] of [...timers])if(rec.delay===delay){timers.delete(key);rec.fun();}},
 };
}
const plain=x=>JSON.parse(JSON.stringify(x));


const alpha={name:'Alpha Attraction',coords:[116.3,39.8]};
const charlie={name:'Charlie Park',coords:[116.5,40.0]};
const final=[116.8,39.9];
const addressB='Alpha Attraction 东门 12,34 号 & 50% 广场';
const addressD='城市第二站 6 号';
const emptyLocation='未知测试地址';
const fixtures={
 [addressB]:[116.32,39.85], [addressD]:[116.42,39.92]
};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const routeURL=input=>new URL(input,'http://unit.invalid');
function seed(w){
 const c=w.target, select=c.document.getElementById('routeOriginSelect');
 const sites=[alpha,charlie];
 for(const [i,site] of sites.entries()){
   c.attractionsSource.addFeature(new c.ol.Feature({name:site.name,geometry:new c.ol.geom.Point(site.coords)}));
   select.options.push({value:i===0?JSON.stringify(site.coords):site.name,dataset:{name:site.name,lon:String(site.coords[0]),lat:String(site.coords[1])}});
 }
 c.document.getElementById('routeDestination').value=JSON.stringify(final);
 c.document.getElementById('routeStrategy').value='best';
 return {c, select, input:c.document.getElementById('routeOrigin'), result:c.document.getElementById('routeResult')};
}
function choose(m,i){
 m.select.value=m.select.options[i].value;
 m.select.fire('change');
}
function edit(m,value){
 m.input.value=value;
 m.input.fire('input');
}
function plan(w){
 const prev=w.calls.length;
 w.target.planRoute();
 const request=w.calls.slice(prev).find(c=>c.layer===6&&typeof c.input==='string'&&c.input.startsWith('/api/route?'));
 return request?routeURL(request.input).searchParams:null;
}
function path(w){
 return plain(w.target.routeSource1.getFeatures()[0]?.getGeometry().coords||[]);
}
const rest=(start,end=final)=>{
 const mid=[(start[0]+end[0])/2,(start[1]+end[1])/2+0.05];
 const one=start.join(',')+';'+mid.join(','),two=mid.join(',')+';'+end.join(',');
 return Response.json({status:'1',route:{paths:[{distance:'4620',duration:'512',steps:[{
  road:'REST geocoded route',instruction:'follow actual road',polyline:[start,mid,end].map(c=>c.join(',')).join(';'),
  tmcs:[{status:'畅通',polyline:one},{status:'拥堵',polyline:two}]
 }]}]}});
};
const geocodeFailure=()=>Response.json({error:'无法解析起点地址'},{status:400});
function installBackend(w){
 const requests=[],waiting=new Map();
 w.setInterceptor(input=>{
  const url=routeURL(input);
  if(url.pathname.endsWith('attractions.geojson')){
   return Response.json({type:'FeatureCollection',features:[alpha,charlie].map(site=>({type:'Feature',geometry:{type:'Point',coordinates:site.coords},properties:{name:site.name}}))});
  }
  assert.equal(url.pathname,'/api/route');
  const query=url.searchParams;
  assert.equal(query.get('destination'),final.join(','));
  assert.equal(query.get('traffic'),'1');
  assert.equal(query.get('strategy'),'2');
  const address=query.get('origin');
  requests.push(address);
  return new Promise(resolve=>waiting.set(address,resolve));
 });
 return {requests,waiting,reply(address,failed=false){
  assert.ok(waiting.has(address), 'expected a queued HTTP origin');
  const resolve=waiting.get(address);waiting.delete(address);
  resolve(failed?geocodeFailure():rest(fixtures[address]));
 }};
}
test('D02 preserves the latest input and sends the correct origin coordinates', async () => {
 const w=makeWorld(),m=seed(w),backend=installBackend(w);
 choose(m,0);
 assert.equal(m.input.value,alpha.name);
 assert.deepEqual(plain(m.c.originMarkerSource.getFeatures()[0].getGeometry().getCoordinates()),alpha.coords);
 const pick=plan(w);
 assert.equal(pick.get('origin'),alpha.coords.join(','));
 assert.equal(pick.get('destination'),final.join(','));
 await wait();
 assert.deepEqual(w.sdkCalls.at(-1).origin,alpha.coords);
 assert.deepEqual(path(w)[0],alpha.coords);
 assert.equal(backend.requests.length,0);

 edit(m,addressB);
 assert.equal(m.select.value,'');
 assert.equal(m.c.originMarkerSource.getFeatures().length,0);
 assert.equal(plan(w).get('origin'),addressB);
 await wait();
 assert.deepEqual(backend.requests,[addressB]);
 assert.equal(w.sdkCalls.length,1);
 backend.reply(addressB);
 await wait();
 assert.deepEqual(path(w)[0],fixtures[addressB]);
 assert.equal(m.input.value,addressB);

 choose(m,1);
 assert.equal(m.input.value,charlie.name);
 assert.equal(plan(w).get('origin'),charlie.coords.join(','));
 await wait();
 assert.deepEqual(w.sdkCalls.at(-1).origin,charlie.coords);
 assert.deepEqual(path(w)[0],charlie.coords);
 edit(m,charlie.name+' ');
 assert.equal(m.select.value,charlie.name);
 assert.equal(plan(w).get('origin'),charlie.coords.join(','));
 await wait();

 const manual=makeWorld(),m2=seed(manual),standalone=installBackend(manual);
 edit(m2,addressD);
 assert.equal(plan(manual).get('origin'),addressD);
 await wait();
 standalone.reply(addressD);
 await wait();
 assert.deepEqual(path(manual)[0],fixtures[addressD]);

 const oldRequest=plan(manual);
 assert.equal(oldRequest.get('origin'),addressD);
 await wait();
 edit(m2,addressB);
 standalone.reply(addressD);
 await wait();
 manual.flush(500);manual.flush(1200);
 assert.equal(m2.input.value,addressB);
 assert.equal(m2.result.innerHTML,'');
 assert.deepEqual(path(manual),[]);
 assert.equal(m2.c.document.getElementById('amapRouteInstructionPanel'),null);

 assert.equal(plan(manual).get('origin'),addressB);
 await wait();
 edit(m2,addressD);
 assert.equal(plan(manual).get('origin'),addressD);
 await wait();
 standalone.reply(addressD);
 await wait();
 manual.flush(500);manual.flush(1200);
 const latest=path(manual);
 const newestPanel=m2.result.innerHTML;
 assert.deepEqual(latest[0],fixtures[addressD]);
 standalone.reply(addressB);
 await wait();
 manual.flush(500);manual.flush(1200);
 assert.deepEqual(path(manual),latest);
 assert.equal(m2.result.innerHTML,newestPanel);
 assert.equal(m2.input.value,addressD);

 edit(m2,'  ');
 assert.equal(plan(manual),null);
 assert.match(manual.alerts.at(-1),/起点/);
 assert.equal(m2.select.value,'');
 edit(m2,emptyLocation);
 assert.equal(plan(manual).get('origin'),emptyLocation);
 await wait();
 standalone.reply(emptyLocation,true);
 await wait();
 assert.deepEqual(path(manual),[]);
 assert.match(m2.result.firstElementChild.textContent,/无法解析起点地址/);
 assert.equal(manual.sdkCalls.length,0);

 choose(m,0);
 m.c.clearRoutes();
 assert.equal(m.input.value,'');
 assert.equal(m.select.value,'');
 assert.equal(m.c.document.getElementById('routeDestination').value,'');
 m.c.document.getElementById('routeDestination').value=JSON.stringify(final);
 edit(m,addressD);
 assert.equal(plan(w).get('origin'),addressD);
 await wait();backend.reply(addressD);await wait();
 assert.deepEqual(path(w)[0],fixtures[addressD]);

 choose(m,0);
 edit(m,addressB);
 m.c.resetView();
 await wait();
 assert.ok(w.calls.some(c=>c.layer===0&&c.input==='data/attractions.geojson'));
 assert.equal(m.input.value,addressB);
 assert.equal(m.select.value,'');
 assert.equal(plan(w).get('origin'),addressB);
 await wait();backend.reply(addressB);await wait();
 assert.deepEqual(path(w)[0],fixtures[addressB]);

 edit(m,charlie.name);
 assert.equal(plan(w).get('origin'),charlie.name);
 await wait();
 assert.deepEqual(w.sdkCalls.at(-1).origin,charlie.coords);
 assert.deepEqual(path(w)[0],charlie.coords);

});

test('B01 accepts destination coordinates from both active refreshers', async () => {
 const world = makeWorld(), controls = seed(world);
 choose(controls,0);
 const destination = controls.c.document.getElementById('routeDestination');
 destination.value = charlie.name;
 destination.selectedOptions = [{value:charlie.name,dataset:{lon:String(charlie.coords[0]),lat:String(charlie.coords[1])}}];
 const current = plan(world);
 assert.equal(current.get('destination'),charlie.coords.join(','));
 await wait();
 assert.deepEqual(world.sdkCalls.at(-1).destination,charlie.coords);

 destination.value = JSON.stringify(final);
 destination.selectedOptions = [];
 assert.equal(plan(world).get('destination'),final.join(','));
 await wait();
 assert.deepEqual(world.sdkCalls.at(-1).destination,final);

 const callsBefore = world.sdkCalls.length;
 destination.value = charlie.name;
 assert.equal(plan(world),null);
 assert.match(world.alerts.at(-1),/终点景点坐标/);
 assert.equal(world.sdkCalls.length,callsBefore);
});

test('D01 discards cleared, out-of-order and failing road requests', async () => {
 const world = makeWorld(), controls = seed(world);
 const destination = controls.c.document.getElementById('routeDestination');
 const latestDestination = JSON.stringify(final);
 choose(controls,0);
 world.setMode('held');
 assert.equal(plan(world).get('origin'),alpha.coords.join(','));
 await wait();
 controls.c.clearRoutes();
 world.waitingSdk.shift()();
 await wait();
 world.flush(500);world.flush(1200);
 assert.deepEqual(path(world),[]);
 assert.equal(controls.result.innerHTML,'');
 assert.equal(controls.c.document.getElementById('amapRouteInstructionPanel'),null);

 destination.value=latestDestination;
 choose(controls,0);
 plan(world);await wait();
 choose(controls,1);
 world.setMode('known');plan(world);await wait();
 world.flush(500);world.flush(1200);
 const newestCoordinates=path(world), newestPanel=controls.result.innerHTML;
 assert.deepEqual(newestCoordinates[0],charlie.coords);
 assert.ok(newestCoordinates.length>=3);
 world.waitingSdk.shift()();
 await wait();world.flush(500);world.flush(1200);
 assert.deepEqual(path(world),newestCoordinates);
 assert.equal(controls.result.innerHTML,newestPanel);

 world.setMode('error');world.setNative('empty');
 plan(world);await wait();
 assert.deepEqual(path(world),[]);
 assert.match(controls.result.firstElementChild.textContent,/no road|失败|未能/);
});
