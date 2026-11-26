const assert = require('assert');
const m = require('../src/mirror');

// Host detection and rewrite
assert.strictEqual(m.toFatbox('https://files.catbox.moe/abc.mp3'), 'https://files.fatbox.moe/abc.mp3');
assert.strictEqual(m.toFatbox('//litter.catbox.moe/a b.mp3'), '//litter.fatbox.moe/a b.mp3', 'keeps raw bytes');
assert.strictEqual(m.toFatbox('https://user@catbox.moe/x'), 'https://user@fatbox.moe/x');
for (const u of [ 'https://xcatbox.moe/a', 'https://catbox.moe.evil.com/a', 'https://example.com/catbox.moe/a' ]) {
  assert.strictEqual(m.toFatbox(u), u, u);
  assert.strictEqual(m.isCatbox(u), false, u);
}
assert.strictEqual(m.isFatbox('https://files.fatbox.moe/a'), true);

// Modes
assert.strictEqual(m.normalizeMode(true), 'always');
assert.strictEqual(m.normalizeMode('true'), 'always');
assert.strictEqual(m.normalizeMode('off'), 'off');
assert.strictEqual(m.normalizeMode(false), 'error');
assert.strictEqual(m.normalizeMode(undefined), 'error');
assert.strictEqual(m.rerouteSrc('https://files.catbox.moe/a', 'always'), 'https://files.fatbox.moe/a');
assert.strictEqual(m.rerouteSrc('https://files.catbox.moe/a', 'error'), 'https://files.catbox.moe/a');

// alternateSrc
const cat = 'https://files.catbox.moe/a.mp3';
const fat = 'https://files.fatbox.moe/a.mp3';
assert.strictEqual(m.alternateSrc(cat, cat, 'error'), fat);
assert.strictEqual(m.alternateSrc(cat, cat, 'off'), null);
assert.strictEqual(m.alternateSrc(fat, cat, 'always'), cat, 'Always mode retries the original');
assert.strictEqual(m.alternateSrc(fat, cat, 'error'), null);
assert.strictEqual(m.alternateSrc(fat, fat, 'always'), null, 'a native fatbox link has no catbox original');
assert.strictEqual(m.alternateSrc('https://pomf.cat/a.mp3', 'https://pomf.cat/a.mp3', 'error'), null);
assert.strictEqual(m.alternateSrc('', '', 'error'), null);

// retryOnMirror: a fake start(url) that settles per URL and records calls and aborts
function fake(results) {
  const calls = [], aborts = [];
  const start = url => {
    calls.push(url);
    const r = results[url];
    let rej;
    const p = r === 'pending'
      ? new Promise((_, reject) => { rej = reject; })
      : r instanceof Error || (r && r.err) ? Promise.reject(r.err || r) : Promise.resolve(r);
    p.abort = () => { aborts.push(url); rej && rej(Object.assign(new Error('aborted'), { aborted: true })); };
    return p;
  };
  return { start, calls, aborts };
}

(async () => {
  const [ A, B ] = [ 'a', 'b' ];
  let f, switched;

  f = fake({ a: 'A' }); switched = [];
  assert.strictEqual(await m.retryOnMirror(f.start, A, B, x => switched.push(x)), 'A');
  assert.deepStrictEqual(f.calls, [ A ]);
  assert.deepStrictEqual(switched, []);

  f = fake({ a: new Error('x'), b: 'B' }); switched = [];
  assert.strictEqual(await m.retryOnMirror(f.start, A, B, x => switched.push(x)), 'B');
  assert.deepStrictEqual(f.calls, [ A, B ]);
  assert.deepStrictEqual(switched, [ B ]);

  f = fake({ a: Object.assign(new Error('x'), { aborted: true }), b: 'B' });
  await assert.rejects(m.retryOnMirror(f.start, A, B), { aborted: true });
  assert.deepStrictEqual(f.calls, [ A ]);

  f = fake({ a: Object.assign(new Error('x'), { name: 'AbortError' }), b: 'B' });
  await assert.rejects(m.retryOnMirror(f.start, A, B), { name: 'AbortError' });
  assert.deepStrictEqual(f.calls, [ A ]);

  const e1 = new Error('first');
  f = fake({ a: e1 });
  await assert.rejects(m.retryOnMirror(f.start, A, null), e => e === e1);
  assert.deepStrictEqual(f.calls, [ A ]);

  const e2 = new Error('second');
  f = fake({ a: new Error('first'), b: e2 });
  await assert.rejects(m.retryOnMirror(f.start, A, B), e => e === e2);
  assert.deepStrictEqual(f.calls, [ A, B ]);

  // abort while the alt request is pending
  f = fake({ a: new Error('x'), b: 'pending' });
  let p = m.retryOnMirror(f.start, A, B);
  await new Promise(r => setTimeout(r, 5));
  p.abort();
  await assert.rejects(p);
  assert.deepStrictEqual(f.aborts, [ B ]);

  // abort while the first request is pending: no retry
  f = fake({ a: 'pending', b: 'B' });
  p = m.retryOnMirror(f.start, A, B);
  p.abort();
  await assert.rejects(p);
  assert.deepStrictEqual(f.calls, [ A ]);

  console.log('mirror: all assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
