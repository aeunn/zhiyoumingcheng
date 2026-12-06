const test = require('node:test');
const assert = require('node:assert/strict');
const { withServer, liteModel, mapRequests } = require('./fixtures/server.cjs');

async function verifyAMapMigration(){
 await withServer(liteModel,async({get})=>{
  const route=await get('/api/route?origin='+encodeURIComponent('Fixture address')+'&destination=116.03,40&waypoints=116.01,40.02');
  const path=JSON.parse(route.body).route.paths[0];
  assert.equal(path.distance,'520');
  assert.equal(path.duration,'97');
  assert.equal(path.steps[0].polyline.split(';').length,3);
  assert.equal(path.steps[0].tmcs[0].status,'clear');
  assert.equal(mapRequests[1].searchParams.get('origin'),'116,40');
  assert.equal(mapRequests[1].searchParams.get('waypoints'),'116.01,40.02');
  assert.equal(JSON.parse((await get('/api/weather?lon=116&lat=40')).body).temp,23);
  assert.equal(JSON.parse((await get('/api/airquality?lon=116&lat=40')).body).aqi,22);
  assert.ok(Array.isArray(JSON.parse((await get('/api/poi/detail?name=fixture')).body).reviews));
  assert.equal(mapRequests.length,6);
  assert.equal((await get('/.env.example')).status,404);
 },{AMAP_SERVER_KEY:'map-fixture'});
 await withServer(liteModel,async({get})=>{
  const route=await get('/api/route?origin=116,40&destination=116.03,40');
  assert.equal(route.status,503);
  assert.ok(!Object.hasOwn(JSON.parse(route.body),'route'));
  assert.ok(Array.isArray(JSON.parse((await get('/api/poi/detail?name=fixture')).body).reviews));
  assert.equal((await get('/api/weather?lon=116&lat=40')).status,200);
  assert.equal((await get('/api/airquality?lon=116&lat=40')).status,200);
  assert.equal(mapRequests.length,6);
 });
}

test('D08 uses HTTPS and handles absent Web Service credentials', verifyAMapMigration);
