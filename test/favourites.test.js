const assert = require('assert');
const { loadPlayer } = require('./support/env');

// Page/GM stubs must exist before the component runs.
global.GM = { store: {}, getValue: async k => GM.store[k], setValue: async (k, v) => { GM.store[k] = v; } };
global.location = { hostname: 'boards.4chan.org', pathname: '/mu/thread/123' };
let syncCb;
global.GM_addValueChangeListener = (prop, cb) => { prop === 'library' && (syncCb = cb); };

const Player = loadPlayer();
const fav = Player.favourites;
const wait = ms => new Promise(r => setTimeout(r, ms));
const warnings = [];
const realWarn = console.warn;
console.warn = (...a) => warnings.push(a);
let changes = 0;
Player.on('library-change', () => changes++);

const cat = { id: 's1', src: 'https://files.catbox.moe/a.mp3', title: 'T', image: 'i', thumb: 't', post: '456' };

(async () => {
  // A corrupt stored value: empty in memory, warned once, and never written back.
  GM.store.library = 'not json';
  await fav.initialize();
  assert.deepStrictEqual(fav.library, { version: 1, favourites: [], recent: [] });
  assert.strictEqual(GM.store.library, 'not json');
  assert.strictEqual(warnings.length, 1);
  console.warn = realWarn;

  // Recording a play takes the origin from the page.
  fav.recordPlay(cat);
  const r = fav.library.recent[0];
  assert.strictEqual(r.board, 'mu');
  assert.strictEqual(r.thread, '123');
  assert.strictEqual(r.post, '456');
  assert.strictEqual(r.site, 'boards.4chan.org');
  fav.recordPlay({ local: true, src: 'blob:x', id: 'l1' });
  assert.strictEqual(fav.library.recent.length, 1, 'local sound not recorded');

  // A built sound keeps its own origin.
  fav.recordPlay({ id: 'lib-1', src: 'https://x.y/b.mp3', library: { board: 'a', thread: '9', post: '8', site: 'archive.example' } });
  assert.deepStrictEqual(
    [ fav.library.recent[0].board, fav.library.recent[0].thread, fav.library.recent[0].post, fav.library.recent[0].site ],
    [ 'a', '9', '8', 'archive.example' ]
  );

  // Starring toggles and notifies.
  changes = 0;
  fav.toggle(cat);
  assert.strictEqual(fav.isFavourite(cat), true);
  fav.toggle(cat);
  assert.strictEqual(fav.isFavourite(cat), false);
  assert.strictEqual(changes, 2);
  fav.toggle({ local: true, src: 'blob:x' });
  assert.strictEqual(changes, 2, 'local toggle is a no-op');

  // By id: from Player.sounds, then the queue's sounds.
  Player.sounds = [ cat ];
  fav.toggle('s1');
  assert.strictEqual(fav.isFavourite(cat), true);
  fav.toggle('missing');
  assert.strictEqual(fav.library.favourites.length, 1);
  Player.queue = { sounds: [ { id: 'q1', src: 'https://x.y/q.mp3', title: 'Q' } ] };
  fav.toggle('q1');
  assert.strictEqual(fav.library.favourites.length, 2);
  delete Player.queue;

  // Debounced write.
  await wait(600);
  assert.strictEqual(JSON.parse(GM.store.library).favourites.length, 2);

  // A change from another tab replaces the library.
  changes = 0;
  syncCb('library', null, JSON.stringify({ version: 1, favourites: [], recent: [ { key: 'a/b', src: 'https://a/b' } ] }), true);
  assert.strictEqual(fav.library.recent.length, 1);
  assert.strictEqual(fav.library.favourites.length, 0);
  assert.strictEqual(changes, 1);
  console.log('favourites ok');
})().catch(e => { console.error(e); process.exit(1); });
