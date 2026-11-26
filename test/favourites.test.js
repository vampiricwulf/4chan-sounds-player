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
  assert.strictEqual(r.postPrefix, 'p', 'the site\'s post anchor prefix is kept');
  fav.recordPlay({ local: true, src: 'blob:x', id: 'l1' });
  assert.strictEqual(fav.library.recent.length, 1, 'local sound not recorded');

  // A built sound keeps its own origin.
  fav.recordPlay({ id: 'lib-1', src: 'https://x.y/b.mp3', library: { board: 'a', thread: '9', post: '8', site: 'archive.example' } });
  assert.deepStrictEqual(
    [ fav.library.recent[0].board, fav.library.recent[0].thread, fav.library.recent[0].post, fav.library.recent[0].site ],
    [ 'a', '9', '8', 'archive.example' ]
  );

  // A started sound is recorded on its first 'playing', once, and only from the element playing it.
  const media = {};
  Player.audio = media;
  const later = { id: 's9', src: 'https://x.y/later.mp3', title: 'L' };
  await Player.trigger('playsound', later);
  assert.notStrictEqual(fav.library.recent[0].key, 'x.y/later.mp3', 'not recorded before it plays');
  Player.playing = later;
  fav._recordOnPlaying({ currentTarget: {} });
  assert.notStrictEqual(fav.library.recent[0].key, 'x.y/later.mp3', 'another element playing');
  fav._recordOnPlaying({ currentTarget: media });
  assert.strictEqual(fav.library.recent[0].key, 'x.y/later.mp3', 'recorded once it plays');
  fav.recordPlay(cat);
  fav._recordOnPlaying({ currentTarget: media });
  assert.strictEqual(fav.library.recent[0].key, lib.keyOf(cat.src), 'a resume isn\'t another play');
  // A sound left before it played (or that failed) isn't recorded.
  await Player.trigger('playsound', { id: 's8', src: 'https://x.y/dead.mp3' });
  Player.playing = later;
  fav._recordOnPlaying({ currentTarget: media });
  assert.ok(!fav.library.recent.some(e => e.key === 'x.y/dead.mp3'), 'dead sound not recorded');
  Player.playing = null;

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
  // A good library from another tab means the unreadable one is no longer this tab's to back up.
  fav._loadFailed = true;
  syncCb('library', null, JSON.stringify({ version: 1, favourites: [], recent: [] }), true);
  assert.strictEqual(fav._loadFailed, false, 'a synced library clears the failed load');
  // Saves apply this tab's changes to the stored library, so another tab's (unseen) changes stay.
  const ent = n => ({ key: `x.y/${n}.mp3`, src: `https://x.y/${n}.mp3`, title: n });
  syncCb('library', null, JSON.stringify({ version: 1, favourites: [ ent('keep'), ent('gone') ], recent: [] }), true);
  GM.store.library = JSON.stringify({ version: 1, favourites: [ ent('other'), ent('keep'), ent('gone') ], recent: [ ent('heard') ] });
  fav.toggle({ id: 'n1', src: 'https://x.y/new.mp3', title: 'new' });
  fav.remove('favourites', 'x.y/gone.mp3');
  // A change from another tab before the save keeps this tab's unsaved ones.
  syncCb('library', null, GM.store.library, true);
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title), [ 'new', 'other', 'keep' ], 'pending changes survive a sync');
  // And one this tab never heard of (no change listener) isn't overwritten by the save.
  GM.store.library = JSON.stringify({ version: 1, favourites: [ ent('unseen'), ent('other'), ent('keep'), ent('gone') ], recent: [ ent('heard') ] });
  await wait(600);
  assert.deepStrictEqual(JSON.parse(GM.store.library).favourites.map(f => f.title), [ 'new', 'unseen', 'other', 'keep' ]);
  assert.deepStrictEqual(JSON.parse(GM.store.library).recent.map(f => f.title), [ 'heard' ]);
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title), [ 'new', 'unseen', 'other', 'keep' ], 'and the library shows them');
  console.log('favourites ok');

  // --- the view ---
  Player.config.fatboxRerouter = 'always';
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
  Player.config.filters = [];
  const catEntry = { key: 'files.catbox.moe/a.mp3', src: 'https://files.catbox.moe/a.mp3', title: 'Cat', image: 'https://i.4cdn.org/mu/1.png',
    thumb: 'https://i.4cdn.org/mu/1s.jpg', board: 'mu', thread: '123', post: '456', site: 'boards.4chan.org', at: 1 };

  // Built sounds: rerouted src, original kept, no post, origin under `library`.
  let built = fav.buildSounds([ catEntry ], 'favourites')[0];
  assert.strictEqual(built.id, 'lib-favourites-0', 'ids are per list');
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
  // An archive's own anchor prefix (FoolFuuka has none); an odd one falls back to #p.
  assert.strictEqual(fav.fromLink({ ...catEntry, site: 'desuarchive.org', postPrefix: '' }), 'https://desuarchive.org/mu/thread/123#456');
  assert.strictEqual(fav.fromLink({ ...catEntry, postPrefix: '"x' }), 'https://boards.4chan.org/mu/thread/123#p456');
  assert.strictEqual(fav.buildSounds([ { ...catEntry, postPrefix: '' } ])[0].library.postPrefix, '', 'built sounds keep the prefix');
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
  // Shuffle reorders a copy and starts it with the clicked entry, so Repeat None plays them all.
  Player.config.shuffle = true;
  for (let n = 0; n < 20; n++) {
    fav.playEntry('recent', 2);
    assert.strictEqual(queued.sound.title, 'c');
    assert.strictEqual(queued.queue.sounds[0], queued.sound, 'the clicked sound is first');
    assert.deepStrictEqual(queued.queue.sounds.map(s => s.title).sort(), [ 'a', 'b', 'c' ]);
    assert.deepStrictEqual(queued.queue.ordered.map(s => s.title), fav.library.recent.map(r => r.title), 'the list order is kept');
  }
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
  // From another list (or the thread) it pauses/resumes too, and that list becomes the queue around it.
  Player.queue = { ...Player.queue, name: 'favourites' };
  const cIndex = fav.library.recent.findIndex(r => r.title === 'c');
  fav.playEntry('recent', cIndex);
  assert.strictEqual(toggled, 2, 'the same sound from another list toggles play');
  assert.strictEqual(queued, undefined, 'and does not restart it');
  assert.strictEqual(Player.queue.name, 'recent');
  assert.strictEqual(Player.queue.sounds[cIndex], Player.playing, 'the playing sound sits at the clicked row');
  Player.queue = null;
  Player.playing = { id: '1:0', src: 'https://x.y/a.mp3', post: '1' };
  fav.playEntry('recent', fav.library.recent.findIndex(r => r.title === 'a'));
  assert.strictEqual(toggled, 3, 'a thread sound toggles play');
  assert.ok(Player.queue.sounds.includes(Player.playing), 'and next follows the list from it');
  // An adopted queue has no other sound with the playing sound's id (the footer finds sounds by id).
  Player.queue = null;
  Player.playing = null;
  fav.library = { version: 1, favourites: [ e('x'), e('b') ], recent: [ e('a'), e('c'), e('b') ] };
  fav.playEntry('favourites', 1);
  Player.playing = queued.sound;
  fav.playEntry('recent', 2);
  assert.strictEqual(Player.findSound(Player.playing.id), Player.playing, 'adopted from another list');
  // Played from recent, moved to its top by the play, adopted by favourites, then back by recent.
  Player.queue = null;
  Player.playing = null;
  fav.playEntry('recent', 2);
  Player.playing = queued.sound;
  fav.library = { ...fav.library, recent: [ e('b'), e('a'), e('c') ] };
  fav.playEntry('favourites', 1);
  fav.playEntry('recent', 0);
  assert.strictEqual(Player.queue.name, 'recent');
  assert.strictEqual(Player.findSound(Player.playing.id), Player.playing, 'adopted back after the list reordered');
  assert.strictEqual(new Set(Player.queue.sounds.map(s => s.id)).size, Player.queue.sounds.length, 'queue ids are unique');
  // A dead thread sound's row retries it in the list: a play() of it alone would leave the list for the thread.
  const deadSound = { id: '5:0', src: 'https://x.y/a.mp3', post: '5' };
  Player.queue = null;
  Player.playing = deadSound;
  Player.audio.error = {};
  queued = undefined;
  const toggledBefore = toggled;
  fav.playEntry('recent', 1);
  assert.strictEqual(queued && queued.sound, deadSound, 'retried from the list');
  assert.strictEqual(queued.queue.name, 'recent');
  assert.strictEqual(toggled, toggledBefore, 'not toggled');
  delete Player.audio.error;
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
  const realAlert = Player.alert;
  const alerts = [];
  Player.alert = (...a) => alerts.push(a);
  changes = 0;
  await fav._importText(JSON.stringify({ version: 1, favourites: [ e('n') ], recent: [ e('r') ] }));
  assert.deepStrictEqual(fav.library.favourites.map(f => f.key), [ catEntry.key, 'x.y/n.mp3' ]);
  assert.deepStrictEqual(fav.library.recent.map(f => f.key), [ 'x.y/r.mp3' ]);
  assert.strictEqual(changes, 1);
  assert.strictEqual(alerts.pop()[0], 'Imported 1 favourite and 1 recently played.');
  // A file that isn't a library export, or adds nothing new, says so.
  for (const other of [ '{}', 'null', '[1]', JSON.stringify({ volume: 1 }) ]) {
    await fav._importText(other);
    assert.ok(/No sounds found/.test(alerts.pop()[0]), 'not a library: ' + other);
  }
  await fav._importText(JSON.stringify({ favourites: [ e('n') ] }));
  assert.ok(/already in the library/.test(alerts.pop()[0]), 'nothing new');
  // Only malformed entries: no sounds, not "already in the library".
  await fav._importText(JSON.stringify({ favourites: [ { title: 'x' } ], recent: [ { src: 'javascript:x' } ] }));
  assert.ok(/No sounds found/.test(alerts.pop()[0]), 'only invalid entries');
  // A full recently played list: the new ones it couldn't take are reported, not called duplicates.
  const fullRecent = Array.from({ length: lib.RECENT_CAP }, (x, n) => e('full' + n));
  fav.library = { version: 1, favourites: [], recent: fullRecent };
  await fav._importText(JSON.stringify({ recent: [ e('late1'), e('late2'), fullRecent[0] ] }));
  assert.strictEqual(alerts.pop()[0], 'Nothing imported: 2 recently played not added: the list is full.');
  await fav._importText(JSON.stringify({ favourites: [ e('f1') ], recent: [ e('late1') ] }));
  assert.strictEqual(alerts.pop()[0], 'Imported 1 favourite and 0 recently played. 1 recently played not added: the list is full.');
  Player.alert = realAlert;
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

  // Saves run one at a time: a save started while a slow one reads storage keeps its changes.
  fav.library = { version: 1, favourites: [], recent: [] };
  GM.store.library = JSON.stringify(fav.library);
  GM.getValue = async k => { await wait(700); return GM.store[k]; };
  fav.toggle({ id: 'o1', src: 'https://x.y/one.mp3', title: 'one' });
  await wait(600);
  fav.toggle({ id: 'o2', src: 'https://x.y/two.mp3', title: 'two' });
  await wait(2200);
  GM.getValue = realGet;
  assert.deepStrictEqual(JSON.parse(GM.store.library).favourites.map(f => f.title).sort(), [ 'one', 'two' ], 'both saves kept');
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title).sort(), [ 'one', 'two' ]);

  // A write that fails keeps this tab's changes, saved with the next one.
  const realSet = GM.setValue;
  GM.setValue = async (k, v) => {
    if (k === 'library') throw new Error('quota');
    return realSet(k, v);
  };
  console.warn = () => {};
  fav.toggle({ id: 'f1', src: 'https://x.y/fail.mp3', title: 'fail' });
  await wait(600);
  GM.setValue = realSet;
  console.warn = realWarn;
  fav.toggle({ id: 'f2', src: 'https://x.y/after.mp3', title: 'after' });
  await wait(600);
  assert.deepStrictEqual(JSON.parse(GM.store.library).favourites.map(f => f.title).sort(), [ 'after', 'fail', 'one', 'two' ], 'a failed write is retried');
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title).sort(), [ 'after', 'fail', 'one', 'two' ]);

  // A change from another tab during a write keeps the changes being written, and saves them onto it.
  let release;
  GM.setValue = (k, v) => new Promise(r => (release = r)).then(() => realSet(k, v));
  fav.toggle({ id: 'm1', src: 'https://x.y/mid.mp3', title: 'mid' });
  await wait(600);
  const theirs = JSON.stringify({ version: 1, favourites: [ ent('theirs') ], recent: [] });
  syncCb('library', null, theirs, true);
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title), [ 'mid', 'theirs' ], 'the change being written stays');
  GM.setValue = realSet;
  release();
  await wait(0);
  // The other tab's write landed after this one's.
  GM.store.library = theirs;
  await wait(600);
  assert.deepStrictEqual(JSON.parse(GM.store.library).favourites.map(f => f.title), [ 'mid', 'theirs' ], 'saved onto the other tab\'s library');
  assert.deepStrictEqual(fav.library.favourites.map(f => f.title), [ 'mid', 'theirs' ]);
  console.log('favourites view ok');
})().catch(e => { console.error(e); process.exit(1); });
