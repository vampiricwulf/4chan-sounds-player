const assert = require('assert');
const L = require('../src/library');

// keyOf
assert.strictEqual(L.keyOf('https://Files.Catbox.moe/A.mp3'), 'files.catbox.moe/a.mp3');
assert.strictEqual(L.keyOf('//x.y/z'), 'x.y/z');

// entryFromSound
assert.strictEqual(L.entryFromSound({ local: true, src: 'blob:x' }, { site: 'boards.4chan.org' }, 1), null);
assert.strictEqual(L.entryFromSound({ title: 't' }, { site: 's' }, 1), null, 'no src');
const cat = 'https://files.catbox.moe/a.mp3';
const e = L.entryFromSound({
  _origSrc: cat, src: 'https://files.fatbox.moe/a.mp3', title: 'T', name: 'N', image: 'i', thumb: 'th',
  filename: 'f', imageMD5: 'md5', standaloneVideo: true, post: '5'
}, { site: 'boards.4chan.org', board: 'a', thread: '1', post: '9' }, 42);
assert.strictEqual(e.src, cat);
assert.strictEqual(e.key, L.keyOf(cat));
assert.deepStrictEqual([ e.site, e.board, e.thread, e.post, e.at ], [ 'boards.4chan.org', 'a', '1', '5', 42 ]);
assert.deepStrictEqual([ e.title, e.name, e.image, e.thumb, e.filename, e.imageMD5, e.standaloneVideo ], [ 'T', 'N', 'i', 'th', 'f', 'md5', true ]);
assert.strictEqual(L.entryFromSound({ src: cat }, { site: 's', post: '9' }, 1).post, '9', 'post falls back to origin');
assert.strictEqual(L.entryFromSound({ src: cat }, { site: 's', postPrefix: '' }, 1).postPrefix, '', 'the post anchor prefix is kept');

const mk = n => ({ key: 'h/' + n, src: 'https://h/' + n, title: 't' + n, image: '', thumb: '', site: 's', at: n });

// recordRecent
let lib = L.empty();
const frozen = JSON.stringify(lib);
for (let i = 0; i < 205; i++) lib = L.recordRecent(lib, mk(i));
assert.strictEqual(lib.recent.length, 200);
assert.strictEqual(lib.recent[0].key, 'h/204');
lib = L.recordRecent(lib, mk(150));
assert.strictEqual(lib.recent[0].key, 'h/150');
assert.strictEqual(lib.recent.filter(x => x.key === 'h/150').length, 1);
assert.strictEqual(lib.recent.length, 200);
assert.strictEqual(JSON.stringify(L.empty()), frozen);

// favourites + no mutation
const base = L.empty();
const a1 = L.addFavourite(base, mk(1));
assert.strictEqual(base.favourites.length, 0, 'input untouched');
const a2 = L.addFavourite(a1, mk(1));
assert.strictEqual(a2.favourites.length, 1);
assert.strictEqual(L.addFavourite(a1, mk(2)).favourites[0].key, 'h/2', 'prepends');
assert.strictEqual(L.isFavourite(a1, 'h/1'), true);
assert.strictEqual(L.isFavourite(a1, 'h/9'), false);
const r1 = L.removeFavourite(a1, 'h/1');
assert.strictEqual(r1.favourites.length, 0);
assert.strictEqual(a1.favourites.length, 1, 'input untouched');
const withRecent = L.recordRecent(a1, mk(3));
assert.strictEqual(L.removeRecent(withRecent, 'h/3').recent.length, 0);
assert.strictEqual(withRecent.recent.length, 1);
assert.strictEqual(L.clearRecent(withRecent).recent.length, 0);
assert.strictEqual(L.clearRecent(withRecent).favourites.length, 1);

// validate
for (const bad of [ null, 'x', { favourites: 'x' }, undefined, 5 ]) {
  assert.deepStrictEqual(L.validate(bad), L.empty());
}
const v = L.validate({
  favourites: [ mk(1), mk(1), { key: 'k', src: 'javascript:alert(1)' }, { src: 'https://a/b' }, { key: 'p', src: '//a/b' }, null, 'x' ],
  recent: Array.from({ length: 300 }, (_, i) => mk(i))
});
// The key is always worked out from src (a stored one is ignored), so '//a/b' is a duplicate of 'https://a/b'.
assert.deepStrictEqual(v.favourites.map(x => x.key), [ 'h/1', 'a/b' ]);
assert.strictEqual(v.favourites[1].src, 'https://a/b');
const fixed = L.validate({ favourites: [ { key: 'stale', src: 'https://X.y/Z.mp3' }, { key: 'x.y/z.mp3', src: '//x.y/z.mp3' }, { key: 'n', src: '//n.y/a.mp3' } ] });
assert.deepStrictEqual(fixed.favourites.map(x => x.key), [ 'x.y/z.mp3', 'n.y/a.mp3' ], 'stored keys ignored');
assert.strictEqual(fixed.favourites[1].src, 'https://n.y/a.mp3', 'a protocol-relative src gets https');
assert.strictEqual(v.recent.length, 200);
assert.strictEqual(v.version, 1);

// merge
const mine = { version: 1, favourites: [ mk(1), mk(2) ], recent: [ mk(10) ] };
const m = L.merge(mine, { favourites: [ mk(2), mk(3) ], recent: Array.from({ length: 250 }, (_, i) => mk(100 + i)) });
assert.deepStrictEqual(m.favourites.map(x => x.key), [ 'h/1', 'h/2', 'h/3' ]);
assert.strictEqual(m.recent[0].key, 'h/10');
assert.strictEqual(m.recent.length, 200);
assert.strictEqual(mine.favourites.length, 2, 'input untouched');

console.log('library: all assertions passed');
