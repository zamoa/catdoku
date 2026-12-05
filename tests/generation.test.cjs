const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('<script type="module">')[1].split('const icons =')[0];
const context = vm.createContext({});
vm.runInContext(source, context);
for (const size of [6, 8, 10]) {
  test(`${size}x${size}: unique, connected and reproducible across three ordered levels`, () => {
    vm.runInContext(`SIZE = ${size}; neighbors = makeNeighbors();`, context);
    const scores = [];
    for (const level of ['easy', 'normal', 'hard']) {
      const puzzle = vm.runInContext(`createPuzzle('CAT-089', '${level}')`, context, { timeout: 45000 });
      assert.equal(puzzle.regions.length, size * size);
      assert.equal(puzzle.solution.length, size);
      context.regionsToCheck = puzzle.regions;
      assert.equal(vm.runInContext('findSolutions(regionsToCheck).length', context), 1);
      const repeat = vm.runInContext(`createPuzzle('CAT-089', '${level}')`, context, { timeout: 45000 });
      assert.equal(JSON.stringify(puzzle), JSON.stringify(repeat));
      for (let region = 0; region < size; region++) {
        const cells = puzzle.regions.flatMap((value, cell) => value === region ? [cell] : []);
        const seen = new Set([cells[0]]);
        for (const cell of seen) {
          for (const next of [cell-size,cell+size,cell-1,cell+1]) {
            if (next < 0 || next >= size*size || (Math.abs(next-cell) === 1 && Math.floor(next/size) !== Math.floor(cell/size))) continue;
            if (puzzle.regions[next] === region) seen.add(next);
          }
        }
        assert.equal(seen.size, cells.length, `region ${region} remains connected`);
      }
      scores.push(puzzle.rating.score);
    }
    assert.ok(scores[0] <= scores[1] && scores[1] <= scores[2]);
    assert.ok(scores[0] < scores[2], 'easy and hard have different deduction scores');
  });
}
