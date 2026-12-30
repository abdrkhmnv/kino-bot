import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bind, count, db, kv, saveUsage } from '../src/platform.js';

// D1 oʻrniga: har soʻrov 40 qator oʻqiydi, 2 qator yozadi
const saved = []; let fail = false;
const st = (sql, args = []) => ({ sql, args, bind: (...a) => st(sql, a), all: async () => ({ results: [{ value: '1', x: 1 }, { x: 2 }], meta: { rows_read: 40, rows_written: 2, changes: 1 } }), run() { return this.all(); } });
bind({ DB: { prepare: (sql) => st(sql), batch: async (l) => { if (fail) throw new Error('limit'); if (/INTO usage/.test(l[0].sql)) saved.push(...l.map((x) => x.args)); return Promise.all(l.map((x) => x.all())); } } });

test('sarf hisobi: yigʻindisi toʻgʻri, yozuvi kam, xatosi botni toʻxtatmaydi', async () => {
  assert.deepEqual(await db.get('SELECT 1'), { x: 1, value: '1' }); assert.equal((await db.all('SELECT 1')).length, 2); assert.equal(await kv.get('a'), 1); assert.equal(await kv.add('a', 1), true);
  await saveUsage(); saved.length = 0;
  for (let i = 0; i < 20000; i++) { count('req', 1); await db.get('SELECT 1'); await saveUsage(); }
  const sum = (k) => saved.filter((x) => x[1] === k).reduce((s, x) => s + x[2], 0);
  const near = (a, b) => assert.ok(Math.abs(a - b) < b * 0.3, `${a} ~ ${b}`);
  near(sum('req'), 20000); near(sum('read'), 800000); near(sum('write'), 40000);
  assert.ok(saved.length < 1600, `yozuvlar: ${saved.length}`); assert.ok(saved.every((x) => x[0] === Math.floor(Date.now() / 86400000)));
  saved.length = 0; count('read', 9000); await saveUsage(); assert.deepEqual(saved.map((x) => x.slice(1)), [['read', 9000]], 'katta soʻrov aniq yoziladi');
  fail = true; count('read', 9000); await saveUsage(); fail = false;
});
