const assert = require('node:assert/strict');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');

const mainSource = fs.readFileSync(path.join(__dirname, '../../main.js'), 'utf8');
const ast = acorn.parse(mainSource, { ecmaVersion: 'latest' });

class Point {
 constructor(coordinates,type='Point'){this.coordinates=coordinates;this.type=type;}
 getType(){return this.type;} getCoordinates(){return this.coordinates;}
 getExtent(){return [...this.coordinates,...this.coordinates];}
}
class Feature {
 constructor(p){this.p={...p};}
 get(k){return this.p[k];} set(k,v){this.p[k]=v;}
 getGeometry(){return this.p.geometry;} setProperties(p){Object.assign(this.p,p);}
}
class Source extends EventEmitter {
 features=[];
 addFeature(feature){this.features.push(feature);this.emit('addfeature',{feature});}
 addFeatures(features){features.forEach(feature=>this.addFeature(feature));}
 getFeatures(){return [...this.features];}
 removeFeature(feature){this.features=this.features.filter(item=>item!==feature);}
}
function frontFor(get) {
 const source=new Source(),drawSource=new Source();
 const fixtureFile={name:'fixture.geojson', data:[]};
 const fileInput={files:[fixtureFile],value:'fixture'};
 const view={getProjection:()=> 'EPSG:4326',center:[116,39],zoom:15,fit(){},setCenter(c){this.center=c;},setZoom(z){this.zoom=z;}};
 const map={getView:()=>view};
 const received=[], requests=[], responses=[];
 const context=vm.createContext({
   attractionsSource:source,drawSource,map,
   attractionsFeaturesList:[],
   window:{location:{hostname:'localhost',protocol:'http:'},AI_API_BASE:'https://configured.example'},
   currentSelectedFeature:null,
   console:{error(){throw Error('unexpected import error');}},
   document:{getElementById(id){return id==='geojsonFile'?fileInput:{};}},
   bootstrap:{Modal:{getInstance:()=>null}},
   alert(msg){assert.match(msg,/^导入成功/);},
   ol:{Feature,geom:{Point},format:{GeoJSON:class {readFeatures(data,options){
      assert.equal(options.featureProjection,'EPSG:4326');return data;
   }}},extent:{createEmpty:()=>[],extend(){},isEmpty:()=>false}},
   FileReader:class {readAsText(file){this.onload({target:{result:file.data}});}},
   fetch:async (url,options)=>{
      const method=options?.method||'GET';
      requests.push({url,method});
      assert.match(url,/^(?:https:\/\/configured.example)?\/api\/chat(?:\?capabilities=catalog)?$/);
      const relative=url.replace('https://configured.example','');
      if (method==='GET') {
       assert.equal(options.cache,'no-store');
       const r=await get(relative,'GET');
       return new Response(r.body,{status:r.status,headers:r.headers});
      }
      assert.equal(options.headers.Authorization,undefined);
      const data=JSON.parse(options.body);
      received.push(data);
      const r=await get(relative,options.method,data);
      responses.push({status:r.status,...JSON.parse(r.body)});
      return new Response(r.body,{status:r.status,headers:r.headers});
   }
 });
 const nodes=ast.body.filter(n=>(n.type==='VariableDeclaration'&&n.declarations.some(x=>['aiSourceRatings','aiImportedFeatures','AI_CATALOG_PROTOCOL'].includes(x.id.name)))||
   (n.type==='ExpressionStatement'&&n.expression.type==='CallExpression'&&n.expression.callee.object?.name==='attractionsSource'&&n.expression.arguments[0]?.value==='addfeature')||
   (n.type==='FunctionDeclaration'&&['getAttractionName','getAttractionProvince','getAttractionCity','readAIAttractionRating','getAIMapContext','getGISFormatByFileName','importGISData','sendToAI','supplementProvinceCityAttractions','normalizeAttractionCategories','normalizeAttractionProvinceCityFields','assignRandomRatingsToAttractions','buildAddressFromParts','formatProvinceForAddress','formatCityForAddress','formatCountyForAddress','filterFeaturesByProvinceCityAndPreference','getAllAttractionFeatures','getAttractionCategory','getAttractionHeat','getAttractionRating'].includes(n.id.name)));
 vm.runInContext(nodes.map(n=>mainSource.slice(n.start,n.end)).join('\n'),context);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/attractions.geojson'),'utf8')).features;
 const initial=seed.map(item=>new Feature({...item.properties,geometry:new Point(item.geometry.coordinates)}));
 source.addFeatures(initial);
 const before=context.getAIMapContext().attractions.length;
 context.supplementProvinceCityAttractions();
 context.normalizeAttractionCategories();
 context.normalizeAttractionProvinceCityFields();
 context.assignRandomRatingsToAttractions();
 const all=context.getAIMapContext().attractions;
 assert.equal(before,seed.length);assert.ok(all.length>before);
 assert.equal(all.find(p=>p.name==='故宫博物院').rating,seed[0].properties.rating);
 assert.equal(all.find(p=>p.name==='灵隐寺').rating,undefined);
 return {source,drawSource,view,context,file:fixtureFile,received,requests,responses,count:all.length,seed:seed.length};
}

module.exports = { frontFor, Feature, Point };
