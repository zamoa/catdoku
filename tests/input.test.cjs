const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Exercise the shipped inline script with a small DOM stand-in. No dependencies.
function game() {
  const elements = new Map();
  function element(index) {
    return { dataset: { index }, listeners: {},
      addEventListener(type, listener) { this.listeners[type] = listener; },
      closest() { return this; }, contains(node) { return node.dataset.index !== undefined; },
      setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture() { return true; },
    };
  }
  const tiles = Array.from({ length: 100 }, (_, i) => element(i));
  let now = 0;
  const context = vm.createContext({
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      querySelectorAll() { return []; },
      elementFromPoint(x, y) {
        return x >= 0 && x < 300 && y >= 0 && y < 300 ? tiles[Math.floor(y / 30) * 10 + Math.floor(x / 30)] : null;
      },
    },
    performance: { now: () => now },
  });
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  vm.runInContext(script.slice(0, script.indexOf('const incomingSeed')), context);
  vm.runInContext('moves = Array(100).fill(0); history = []; puzzle = { solution: [0, 1] }; render = () => {}; setFocus = index => { focusIndex = index; };', context);
  function fire(type, index, pointerType = 'mouse', extra = {}) {
    const event = { target: tiles[index], pointerId: 1, pointerType, isPrimary: true, button: 0,
      clientX: index % 10 * 30 + 15, clientY: Math.floor(index / 10) * 30 + 15,
      preventDefault() {}, ...extra };
    elements.get('#board').listeners[type](event);
  }
  return {
    fire,
    tap(index, pointerType) { fire('pointerdown', index, pointerType); fire('pointerup', index, pointerType); now += 100; },
    wait() { now += 600; },
    state() { return JSON.parse(vm.runInContext('JSON.stringify({ moves, history })', context)); },
    undo() { elements.get('#undo').listeners.click(); },
    run(code) { return vm.runInContext(code, context); },
  };
}

for (const pointerType of ['mouse', 'touch', 'pen']) {
  test(`${pointerType}: tap X, double tap cat, undo restores original`, () => {
    const g = game();
    g.tap(0, pointerType);
    assert.equal(g.state().moves[0], 2);
    g.tap(0, pointerType);
    assert.equal(g.state().moves[0], 1);
    assert.equal(g.state().history.length, 1);
    g.undo();
    assert.equal(g.state().moves[0], 0);
    g.wait(); g.tap(0, pointerType); g.wait(); g.tap(0, pointerType);
    assert.equal(g.state().moves[0], 0);
  });

  test(`${pointerType}: fast swipe fills intervening cells, undo and erase swipe`, () => {
    const g = game();
    g.fire('pointerdown', 0, pointerType);
    g.fire('pointermove', 9, pointerType);
    g.fire('pointerup', 9, pointerType);
    assert.deepEqual(g.state().moves.slice(0, 10), Array(10).fill(2));
    assert.equal(g.state().history.length, 1);
    g.fire('pointerdown', 9, pointerType);
    g.fire('pointerup', 0, pointerType);
    assert.deepEqual(g.state().moves.slice(0, 10), Array(10).fill(0));
    g.undo(); g.undo();
    assert.deepEqual(g.state().moves, Array(100).fill(0));
  });
}

test('cat removal, preserved cats during marking, cancellation and different-cell taps', () => {
  const g = game();
  g.tap(1); g.tap(1); g.wait();
  g.fire('pointerdown', 0); g.fire('pointerup', 3);
  assert.equal(g.state().moves[1], 1);
  g.wait(); g.tap(1); g.tap(1);
  assert.equal(g.state().moves[1], 0);
  g.undo(); assert.equal(g.state().moves[1], 1);
  const before = g.state();
  g.fire('pointerdown', 10); g.fire('pointermove', 19); g.fire('pointercancel', 19);
  assert.deepEqual(g.state(), before);
  g.tap(20); g.tap(21);
  assert.equal(g.state().moves[20], 2);
  assert.equal(g.state().moves[21], 2);
});

test('keyboard cat placement and deletion', () => {
  const g = game();
  g.fire('keydown', 0, '', { key: 'c' });
  assert.equal(g.state().moves[0], 1);
  g.fire('keydown', 0, '', { key: 'Delete' });
  assert.equal(g.state().moves[0], 0);
});

for (const pointerType of ['mouse', 'touch']) {
  test(`${pointerType}: wrong cat shows error X, counts once, undo retains count`, () => {
    const g = game();
    g.tap(5, pointerType);
    assert.equal(g.run('mistakes'), 0, 'ordinary X is only a note');
    g.tap(5, pointerType);
    assert.equal(g.state().moves[5], 3);
    assert.equal(g.run('mistakes'), 1);
    g.undo();
    assert.equal(g.state().moves[5], 0);
    assert.equal(g.run('mistakes'), 1);
    g.wait(); g.tap(5, pointerType); g.tap(5, pointerType);
    assert.equal(g.run('mistakes'), 2);
    g.wait(); g.tap(5, pointerType);
    assert.equal(g.state().moves[5], 0, 'single tap clears red X');
    assert.equal(g.run('mistakes'), 2);
  });
}

test('keyboard mistakes are checked, key repeat is ignored', () => {
  const g = game();
  g.run('focusIndex = 5');
  g.fire('keydown', 5, '', { key: 'c' });
  assert.equal(g.state().moves[5], 3);
  assert.equal(g.run('mistakes'), 1);
  g.fire('keydown', 5, '', { key: 'c', repeat: true });
  assert.equal(g.run('mistakes'), 1);
  assert.equal(g.state().history.length, 1);
});

test('seed reproduces puzzle with one valid solution', () => {
  const g = game();
  assert.equal(g.run("JSON.stringify(createPuzzle('CAT-089')) === JSON.stringify(createPuzzle('CAT-089'))"), true);
  assert.equal(g.run("findSolutions(createPuzzle('CAT-089').regions).length"), 1);
});
