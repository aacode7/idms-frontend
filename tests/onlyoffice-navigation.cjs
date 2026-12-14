// Opt-in regression checks against the real, version-pinned ONLYOFFICE UI module.
// Set IDMS_ONLYOFFICE_NAVIGATION_SOURCE to the script served by the gateway.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const sourcePath = process.env.IDMS_ONLYOFFICE_NAVIGATION_SOURCE;
if (!sourcePath) {
  test('ONLYOFFICE outline refresh', {skip: 'Set IDMS_ONLYOFFICE_NAVIGATION_SOURCE'}, () => {});
} else {
  function fixture() {
    let methods, nextTimer = 0, resets = 0;
    const timers = new Map();
    const headings = Array.from({length: 194}, (_, index) => ({
      name: `Heading ${index}`, level: index % 4, empty: false,
    }));
    class Model {
      constructor(values) { this.values = values; }
      get(key) { return this.values[key]; }
      set(key, value) { this.values[key] = value; }
    }
    const store = {
      models: [],
      get length() { return this.models.length; },
      reset(models) { resets++; this.models = Array.from(models); },
      add(models) { this.models.push(...models); },
      at(index) { return this.models[index]; },
    };
    const outline = {
      get_ElementsCount: () => headings.length,
      get_Level: index => headings[index].level,
      get_Text: index => headings[index].name,
      isEmptyItem: index => headings[index].empty,
      isFirstItemNotHeader: () => false,
      get_CurrentPosition: () => headings.length - 1,
    };
    const context = {
      define: (_dependencies, factory) => factory(),
      DE: {Controllers: {}},
      Backbone: {Controller: {extend: value => { methods = value; return value; }}},
      _: {extend: Object.assign},
      Common: {UI: {TreeViewModel: Model}},
      setTimeout: callback => { const id = ++nextTimer; timers.set(id, callback); return id; },
      clearTimeout: id => timers.delete(id),
    };
    vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
    const selected = [];
    const controller = {
      ...methods,
      api: {asc_GetDocumentOutlineManager: () => outline},
      getApplication: () => ({getCollection: () => store}),
      panelNavigation: {viewNavigationList: {updateTip() {}, scroller: {update() {}}}},
      onChangeOutlinePosition: index => selected.push(index),
    };
    function tick() {
      const [id, callback] = timers.entries().next().value;
      timers.delete(id);
      callback();
    }
    function flush() {
      let count = 0;
      while (timers.size) {
        assert(++count < 1000, 'navigation rendering must settle');
        tick();
      }
    }
    return {controller, store, headings, selected, tick, flush, resets: () => resets};
  }

  test('a burst of heading callbacks builds the complete navigation list once', () => {
    const state = fixture();
    for (let i = 0; i < state.headings.length; i++) state.controller.updateNavigation();
    assert.equal(state.resets(), 0, 'rendering must yield until the SDK burst ends');
    state.flush();
    assert.equal(state.resets(), 1);
    assert.equal(state.store.length, state.headings.length);
    assert.deepEqual(state.store.models.map(item => item.get('name')), state.headings.map(item => item.name));
    assert.deepEqual(state.store.models.map(item => item.get('level')), state.headings.map(item => item.level));
    assert(state.selected.includes(state.headings.length - 1), 'late navigation targets must remain reachable');
  });

  test('queued outline refreshes retain the latest rename, insertion and deletion', () => {
    const state = fixture();
    state.controller.updateNavigation();
    state.flush();
    state.headings[10].name = 'Renamed heading';
    state.controller.updateNavigation();
    state.headings.splice(50, 1);
    state.controller.updateNavigation();
    state.headings.push({name: 'New child heading', level: 3, empty: true});
    state.controller.updateNavigation();
    state.flush();
    assert.equal(state.resets(), 2);
    assert.deepEqual(state.store.models.map(item => item.get('name')), state.headings.map(item => item.name));
    assert.equal(state.store.models.at(-1).get('isEmptyItem'), true);
  });

  test('individual heading text changes retain the upstream immediate update path', () => {
    const state = fixture();
    state.controller.updateNavigation();
    state.flush();
    state.headings[10].name = 'Updated directly';
    state.controller.updateChangeNavigation(10);
    assert.equal(state.store.at(10).get('name'), 'Updated directly');
    assert.equal(state.resets(), 1);
  });

  test('deleting headings during progressive rendering cancels stale native chunks', () => {
    const state = fixture();
    state.controller.updateNavigation();
    state.tick();
    assert.equal(state.store.length, 50, 'the original renderer starts with 50 headings');
    state.headings.splice(4);
    state.controller.updateNavigation();
    state.flush();
    assert.equal(state.store.length, 4);
    assert.deepEqual(state.store.models.map(item => item.get('name')), state.headings.map(item => item.name));
  });
}
