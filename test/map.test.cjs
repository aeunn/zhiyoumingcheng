const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');
const { Feature, Point } = require('./fixtures/catalog.cjs');

const source = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const statements = acorn.parse(source, { ecmaVersion: 'latest' }).body;
const seeds = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/attractions.geojson'), 'utf8'));
const code = node => source.slice(node.start, node.end);
const find = predicate => {
  const node = statements.find(predicate);
  assert.ok(node, 'expected application entry point');
  return code(node);
};
const definitions = (...names) => names.map(name => find(node => node.type === 'FunctionDeclaration' && node.id.name === name)).join('\n');

test('D03 loads GeoJSON without the optional menu and fits the map once', async () => {
  for (const shouldFail of [false, true]) {
    const fits = [];
    const errors = [];
    const featureSource = [];
    let resolveLoad;
    let rejectLoad;
    const load = new Promise((resolve, reject) => {
      resolveLoad = resolve;
      rejectLoad = reject;
    });
    const context = vm.createContext({
      attractionsSource: {
        addFeatures(features) { featureSource.push(...features); },
        getExtent() { return [0, 0, 20, 20]; }
      },
      document: { getElementById() { return null; } },
      fetch(url) {
        assert.equal(url, 'data/attractions.geojson');
        return load;
      },
      map: { getView: () => ({ fit: extent => fits.push(extent) }) },
      console: { error: (...args) => errors.push(args) },
      ol: { format: { GeoJSON: class {
        readFeatures(data) {
          return data.features.map(item => new Feature({
            ...item.properties,
            geometry: new Point(item.geometry.coordinates)
          }));
        }
      } } }
    });
    vm.runInContext(definitions('updateAttractionsListContent')+'\nlet attractionsFeaturesList = [];', context);
    const pending = vm.runInContext(find(node => node.type === 'ExpressionStatement' &&
      code(node).startsWith("fetch('data/attractions.geojson')")), context);
    assert.equal(featureSource.length, 0);
    assert.equal(fits.length, 0);
    if (shouldFail) rejectLoad(new Error('simulated load failure'));
    else resolveLoad(Response.json(seeds));
    await pending;
    assert.equal(errors.length, shouldFail ? 1 : 0);
    assert.equal(featureSource.length, shouldFail ? 0 : seeds.features.length);
    assert.equal(fits.length, shouldFail ? 0 : 1);
    assert.equal(vm.runInContext('attractionsFeaturesList.length', context), featureSource.length);
  }
});

class Layer {
  constructor(visible, items) {
    this.visible = visible;
    this.items = items;
  }
  on(event, callback) {
    assert.equal(event, 'change:visible');
    this.callback = callback;
  }
  getVisible() { return this.visible; }
  setVisible(visible) {
    if (visible === this.visible) return;
    this.visible = visible;
    this.callback?.();
  }
}

function vector(...features) {
  return {
    features,
    clear() { this.features.length = 0; },
    getFeatures() { return [...this.features]; },
    removeFeature(feature) { this.features.splice(this.features.indexOf(feature), 1); }
  };
}

test('BUG-05 clears cluster and heat overlays while preserving base attractions', () => {
  const base = vector(...seeds.features);
  const ordinary = { id: 'drawing' };
  const query = { id: 'query' };
  const cluster = new Layer(false, base);
  const plain = new Layer(true, base);
  const heat = new Layer(false, base);
  const state = { active: false, pressed: 'false' };
  const mapState = {
    clusterLayer: cluster,
    attractionsLayer: plain,
    heatmapLayer: heat,
    attractionsSource: base,
    drawSource: vector(ordinary, query),
    trackSource: vector({ id: 'track' }),
    trackMarkerSource: vector({ id: 'marker' }),
    routeSource1: vector({ id: 'route' }),
    routeSource2: vector(),
    originMarkerSource: vector(),
    destinationMarkerSource: vector(),
    searchResultSource: vector({ id: 'result' }),
    bufferSource: vector({ id: 'buffer' }),
    businessExpansionSource: vector({ id: 'highlight' }),
    overlayAnalysisSource: vector({ id: 'overlay' }),
    spatialQueryRangeFeatures: new WeakSet([query]),
    clusterToggleButton: {
      classList: { toggle(name, active) { assert.equal(name, 'active'); state.active = active; } },
      setAttribute(name, value) { assert.equal(name, 'aria-pressed'); state.pressed = value; }
    },
    setTimeout,
    document: { getElementById: () => ({ innerHTML: '' }) },
    t: key => key,
    alert() {},
    analysisClearVersion: 0,
    bufferAnalysisSelectionKey: null,
    serviceCircleSelectionKey: null,
    drawInteraction: null,
    trackAnimation: null,
    clearBoxSelectListeners() {},
    clearCircleSelectListeners() {},
    clearPolygonSelectListeners() {}
  };
  mapState.window = mapState;
  const context = vm.createContext(mapState);
  const functions = definitions('clearFeatures', 'clearAnalysisLayers', 'clearBusinessExpansionLayer',
    'clearOverlayAnalysisResult', 'clearSpatialQueryRangeFeatures', 'closeClusterLayer', 'toggleClusterLayer', 'toggleHeatmap');
  const visibleEvent = find(node => node.type === 'ExpressionStatement' && code(node).startsWith("clusterLayer.on('change:visible'"));
  vm.runInContext('let attractionsVisibleBeforeCluster, overlayAnalysisInteraction;\n'+functions+'\n'+visibleEvent, context);

  context.toggleClusterLayer();
  assert.equal(cluster.getVisible(), true);
  assert.equal(plain.getVisible(), false);
  assert.deepEqual(state, { active: true, pressed: 'true' });
  context.toggleHeatmap();
  context.clearAnalysisLayers();
  assert.equal(cluster.getVisible(), false);
  assert.equal(heat.getVisible(), false);
  assert.equal(plain.getVisible(), true);
  assert.deepEqual(state, { active: false, pressed: 'false' });
  assert.deepEqual(context.drawSource.getFeatures(), [ordinary]);
  assert.equal(context.overlayAnalysisSource.features.length, 0);
  assert.equal(context.bufferSource.features.length, 0);
  assert.equal(context.trackSource.features.length, 1);
  assert.equal(context.routeSource1.features.length, 1);

  for (let i = 0; i < 3; i++) {
    context.toggleClusterLayer();
    assert.equal(cluster.getVisible(), true);
    context.clearFeatures();
    context.clearFeatures();
    assert.equal(cluster.getVisible(), false);
    assert.equal(plain.getVisible(), true);
    assert.equal(base.features.length, seeds.features.length);
  }
  assert.equal(cluster.items, base);
  assert.equal(heat.items, base);
  assert.equal(context.drawSource.features.length, 0);
  assert.equal(context.trackSource.features.length, 0);
  assert.equal(context.routeSource1.features.length, 0);
});

test('D06 preserves literal markup in reviews and AI responses as escaped text', async () => {
  const markup = '<sample text="English">中文 & O\'Reilly</sample>';
  const escaped = '&lt;sample text=&quot;English&quot;&gt;中文 &amp; O&#039;Reilly&lt;/sample&gt;';
  const reviewPanel = { innerHTML: '', querySelector() { return null; } };
  const context = vm.createContext({
    document: { getElementById: () => reviewPanel },
    t: key => key,
    console,
    fetch: async () => Response.json({
      avgRating: '4',
      reviews: [{ user: markup, date: markup, rating: 4, content: markup }]
    })
  });
  context.window = context;
  vm.runInContext(definitions('escapeHtml', 'formatAIAnswer', 'loadReviews'), context);
  assert.equal(context.formatAIAnswer(markup + '\n**sample**'), escaped + '<br>**sample**');
  context.loadReviews(markup, [116.2, 39.4]);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(reviewPanel.innerHTML.includes(escaped));
  assert.ok(!reviewPanel.innerHTML.includes('<sample'));
});
