const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadPlayer } = require('./support/env');

// Page/GM stubs must exist before the component runs.
global.GM = { store: {}, getValue: async k => GM.store[k], setValue: async (k, v) => { GM.store[k] = v; } };
global.location = { hostname: 'boards.4chan.org', pathname: '/mu/thread/123' };
let syncCb;
global.GM_addValueChangeListener = (prop, cb) => { prop === 'library' && (syncCb = cb); };

const Player = loadPlayer();
const lib = require('../src/library');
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

  // Debounced write. The unreadable value was kept aside first.
  await wait(600);
  assert.strictEqual(JSON.parse(GM.store.library).favourites.length, 2);
  assert.strictEqual(GM.store['library-backup'], 'not json', 'the unreadable library is backed up before the first save');
  assert.ok(warnings.slice(1).some(w => String(w[0]).includes('library-backup')), 'warned where the backup went');
  console.warn = realWarn;

  // A change from another tab replaces the library.
  changes = 0;
  syncCb('library', null, JSON.stringify({ version: 1, favourites: [], recent: [ { key: 'a/b', src: 'https://a/b' } ] }), true);
  assert.strictEqual(fav.library.recent.length, 1);
  assert.strictEqual(fav.library.favourites.length, 0);
  assert.strictEqual(changes, 1);
  console.log('favourites ok');

  // --- the view ---
  Player.config.fatboxRerouter = 'always';
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
  Player.config.filters = [];
  const catEntry = { key: 'files.catbox.moe/a.mp3', src: 'https://files.catbox.moe/a.mp3', title: 'Cat', image: 'https://i.4cdn.org/mu/1.png',
    thumb: 'https://i.4cdn.org/mu/1s.jpg', board: 'mu', thread: '123', post: '456', site: 'boards.4chan.org', at: 1 };

  // Built sounds: rerouted src, original kept, no post, origin under `library`.
  let built = fav.buildSounds([ catEntry ])[0];
  assert.strictEqual(built.id, 'lib-0');
  assert.strictEqual(built.src, 'https://files.fatbox.moe/a.mp3');
  assert.strictEqual(built._origSrc, catEntry.src);
  assert.strictEqual('post' in built, false, 'no post field');
  assert.deepStrictEqual(built.library, { board: 'mu', thread: '123', post: '456', site: 'boards.4chan.org' });
  assert.strictEqual(built.imageOrThumb, catEntry.image);
  assert.ok(!built.disallow);
  Player.config.allow = [ 'example.com' ];
  assert.ok(fav.buildSounds([ catEntry ])[0].disallow, 'host not allowed');
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
  // A standalone video entry still has its host checked: an imported one can name any host.
  const evilVideo = { key: 'evil.example/x.webm', src: 'https://evil.example/x.webm', image: 'https://evil.example/x.webm', standaloneVideo: true, at: 1 };
  assert.ok(fav.buildSounds([ evilVideo ])[0].disallow, 'imported standalone video on an unallowed host');
  // A real one from 4chan's media host passes with the default Allowed Hosts.
  Player.config.allow = require('../src/config/filter').find(s => s.property === 'allow').default.slice();
  const cdnVideo = { key: 'i.4cdn.org/wsg/1.webm', src: 'https://i.4cdn.org/wsg/1.webm', image: 'https://i.4cdn.org/wsg/1.webm', standaloneVideo: true, at: 1 };
  assert.ok(!fav.buildSounds([ cdnVideo ])[0].disallow, '4cdn standalone video allowed by default');
  // A standalone video plays its image, so one whose image isn't its own link is blocked.
  const swapped = { key: 'i.4cdn.org/x.webm', src: 'https://i.4cdn.org/x.webm', image: 'https://evil.example/x.webm', standaloneVideo: true, at: 1 };
  assert.ok(fav.buildSounds([ swapped ])[0].disallow, 'standalone video playing an image from another host');
  // A real standalone thread sound survives the round trip: still standalone and allowed.
  const threadVideo = { id: '9:0', src: 'https://i.4cdn.org/wsg/9.webm', image: 'https://i.4cdn.org/wsg/9.webm', standaloneVideo: true, post: '9' };
  const roundTrip = fav.buildSounds(lib.validate({ favourites: [ lib.entryFromSound(threadVideo, {}, 1) ] }).favourites)[0];
  assert.strictEqual(roundTrip.standaloneVideo, true);
  assert.ok(!roundTrip.disallow, 'a real standalone video stays allowed');
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];

  // Untrusted fields: non-strings and unsafe links are dropped, so play() and showImage can use them.
  built = fav.buildSounds([ { key: 'x.y/z.mp3', src: 'https://x.y/z.mp3', title: 5, image: 'javascript:alert(1)', thumb: { a: 1 }, standaloneVideo: 'yes', board: 7 } ])[0];
  assert.strictEqual(built.title, '');
  assert.strictEqual(built.image, '');
  assert.strictEqual(built.thumb, '');
  assert.strictEqual(built.imageOrThumb, '');
  assert.strictEqual(built.standaloneVideo, false);
  assert.strictEqual(built.library.board, '');
  // The "from" link only for plain, well-formed origins.
  assert.strictEqual(fav.fromLink(catEntry), 'https://boards.4chan.org/mu/thread/123#p456');
  assert.strictEqual(fav.fromLink({ ...catEntry, post: undefined }), 'https://boards.4chan.org/mu/thread/123');
  assert.strictEqual(fav.fromLink({ ...catEntry, board: 'mu/../x' }), '');
  assert.strictEqual(fav.fromLink({ ...catEntry, thread: 123 }), '');
  assert.strictEqual(fav.fromLink({ ...catEntry, site: 'evil.com/"x' }), '');
  assert.strictEqual(fav.fromLink({ ...catEntry, board: undefined }), '');

  // Playing from the recent list plays a snapshot: later plays reorder recent, not the queue.
  const e = n => ({ key: `x.y/${n}.mp3`, src: `https://x.y/${n}.mp3`, title: n, site: 'boards.4chan.org', at: 1 });
  Player.config.allow.push('x.y');
  fav.library = { version: 1, favourites: [], recent: [ e('a'), e('b'), e('c') ] };
  const realPlayFromQueue = Player.actions.playFromQueue;
  let queued;
  Player.actions.playFromQueue = (queue, sound) => { queued = { queue, sound }; Player.queue = queue; };
  Player.config.shuffle = false;
  fav.playEntry('recent', 1);
  assert.strictEqual(queued.queue.name, 'recent');
  assert.deepStrictEqual(queued.queue.sounds.map(s => s.title), [ 'a', 'b', 'c' ]);
  assert.strictEqual(queued.sound.title, 'b');
  fav.recordPlay(queued.sound);
  assert.deepStrictEqual(fav.library.recent.map(r => r.title), [ 'b', 'a', 'c' ]);
  assert.deepStrictEqual(Player.queue.sounds.map(s => s.title), [ 'a', 'b', 'c' ], 'queue is a snapshot');
  // Shuffle reorders a copy and still plays the clicked entry.
  Player.config.shuffle = true;
  fav.playEntry('recent', 2);
  assert.strictEqual(queued.sound.title, 'c');
  assert.deepStrictEqual(queued.queue.sounds.map(s => s.title).sort(), [ 'a', 'b', 'c' ]);
  Player.config.shuffle = false;
  // The row playing from this list's queue pauses/resumes instead of restarting.
  const realTogglePlay = Player.togglePlay;
  let toggled = 0;
  Player.togglePlay = () => toggled++;
  queued = undefined;
  Player.playing = Player.queue.sounds.find(s => s.title === 'c');
  fav.playEntry('recent', fav.library.recent.findIndex(r => r.title === 'c'));
  assert.strictEqual(toggled, 1, 'the playing row toggles play');
  assert.strictEqual(queued, undefined, 'and does not restart it');
  Player.queue = { ...Player.queue, name: 'favourites' };
  fav.playEntry('recent', fav.library.recent.findIndex(r => r.title === 'c'));
  assert.strictEqual(queued.sound.title, 'c', 'the same sound from another list restarts');
  Player.togglePlay = realTogglePlay;
  Player.playing = null;
  // A blocked entry isn't played.
  queued = undefined;
  fav.library = { version: 1, favourites: [], recent: [ { ...e('a'), src: 'https://blocked.example/a.mp3' } ] };
  fav.playEntry('recent', 0);
  assert.strictEqual(queued, undefined, 'blocked entry not played');
  Player.actions.playFromQueue = realPlayFromQueue;
  Player.queue = null;

  // The row template escapes everything.
  const tplSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'favourites', 'templates', 'list.tpl'), 'utf8');
  // Compiled as src/loaders/tpl.js does in the real build.
  const listTpl = new Function('return (data = {}) => ' + tplSrc)();
  const evil = { key: 'a.b/"onmouseover="x', src: 'https://a.b/"onmouseover="x', title: '<img src=x onerror=alert(1)>',
    thumb: 'https://a.b/"onmouseover="x', board: 'mu', thread: '1', site: 'boards.4chan.org', at: 1 };
  fav.library = { version: 1, favourites: [], recent: [ evil ] };
  const html = listTpl({ tab: 'recent' });
  assert.ok(!html.includes('<img src=x'), 'title escaped');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'title shown');
  assert.ok(!html.includes('"onmouseover'), 'no attribute breakout: ' + html);
  assert.ok(html.includes('https://boards.4chan.org/mu/thread/1'), 'from link');

  // Import: bad JSON changes nothing and warns; a valid file merges.
  fav.library = { version: 1, favourites: [ catEntry ], recent: [] };
  const before = JSON.stringify(fav.library);
  const realLogError = Player.logError;
  const logged = [];
  Player.logError = (...a) => logged.push(a);
  await fav._importText('{bad');
  assert.strictEqual(JSON.stringify(fav.library), before);
  assert.strictEqual(logged.length, 1);
  assert.strictEqual(logged[0][2], 'warning');
  changes = 0;
  await fav._importText(JSON.stringify({ version: 1, favourites: [ e('n') ], recent: [ e('r') ] }));
  assert.deepStrictEqual(fav.library.favourites.map(f => f.key), [ catEntry.key, 'x.y/n.mp3' ]);
  assert.deepStrictEqual(fav.library.recent.map(f => f.key), [ 'x.y/r.mp3' ]);
  assert.strictEqual(changes, 1);
  // A file that can't be read is a warning too.
  logged.length = 0;
  const realElement = _.element;
  let input;
  _.element = () => (input = { files: [ { text: async () => { throw new Error('read failed'); } } ], addEventListener: (e, cb) => (input.cb = cb), removeEventListener() {}, click() {} });
  fav.import();
  await input.cb();
  _.element = realElement;
  assert.strictEqual(logged.length, 1, 'unreadable file warned');
  assert.strictEqual(logged[0][2], 'warning');
  Player.logError = realLogError;

  // The row star on the recent tab stars, then unstars, that entry.
  fav.library = { version: 1, favourites: [], recent: [ e('s') ] };
  fav.toggleEntry('recent', 'x.y/s.mp3');
  assert.deepStrictEqual(fav.library.favourites.map(f => f.key), [ 'x.y/s.mp3' ]);
  fav.toggleEntry('recent', 'x.y/s.mp3');
  assert.strictEqual(fav.library.favourites.length, 0);
  // Rows say whether they're starred.
  fav.library = { version: 1, favourites: [ e('s') ], recent: [ e('s'), e('t') ] };
  assert.deepStrictEqual(fav.rows('recent').map(r => r.starred), [ true, false ]);
  assert.deepStrictEqual(fav.rows('favourites').map(r => r.starred), [ true ]);
  // On the favourites tab it removes.
  fav.library = { version: 1, favourites: [ e('s') ], recent: [ e('s') ] };
  fav.toggleEntry('favourites', 'x.y/s.mp3');
  assert.strictEqual(fav.library.favourites.length, 0);
  fav.remove('recent', 'x.y/s.mp3');
  assert.strictEqual(fav.library.recent.length, 0);

  // A library that couldn't be read at all (GM.getValue rejected) is backed up too.
  delete GM.store['library-backup'];
  const realGet = GM.getValue;
  GM.getValue = async () => { throw new Error('transient'); };
  console.warn = (...a) => warnings.push(a);
  await fav.initialize();
  GM.getValue = realGet;
  GM.store.library = JSON.stringify({ version: 1, favourites: [ catEntry ], recent: [] });
  const stored = GM.store.library;
  fav.recordPlay(cat);
  await wait(600);
  console.warn = realWarn;
  assert.strictEqual(GM.store['library-backup'], stored, 'a value that failed to load is backed up');
  console.log('favourites view ok');
})().catch(e => { console.error(e); process.exit(1); });
