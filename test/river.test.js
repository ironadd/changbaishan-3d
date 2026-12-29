import test from 'node:test';
import assert from 'node:assert/strict';
import { OUTLET, LIP, DROP, riverSection } from '../src/changRiver.js';
test('Continuous downhill reach from Tianchi to the lip of the 68 m waterfall', () => {
  let distance = 0,
    last = riverSection(-OUTLET[1]);
  for (let d = -OUTLET[1] + 1; d <= -LIP[2]; d++) {
    const next = riverSection(d);
    assert.ok(next.y <= last.y && next.w > 0);
    distance += Math.hypot(next.x - last.x, 1);
    last = next;
  }
  assert.ok(Math.abs(distance - 1250) < 5);
  assert.equal(last.y - riverSection(-LIP[2] + 4).y, 68);
  assert.equal(DROP, 68);
});
