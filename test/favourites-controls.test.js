const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadPlayer } = require('./support/env');

global.location = { hostname: 'boards.4chan.org', pathname: '/mu/thread/123' };
const Player = loadPlayer();
const migrations = require('../src/migrations');
global.Icons = new Proxy({}, { get: (t, k) => `[icon:${String(k)}]` });

const starred = { id: 's1', src: 'https://files.catbox.moe/a.mp3', title: 'T', image: 'i', thumb: 't', post: '1' };
const plain = { id: 's2', src: 'https://files.catbox.moe/b.mp3', title: 'U', image: 'i', thumb: 't', post: '2' };
const local = { id: 'l1', src: 'blob:x', title: 'L', local: true };
Player.favourites.library = { version: 1, favourites: [], recent: [] };
Player.sounds = [ starred, plain, local ];
const realTrigger = Player.trigger;
Player.trigger = () => {};
Player.favourites.save = () => {};
Player.favourites.toggle(starred);

// --- the footer button ---
const render = sound => Player.userTemplate.build({ template: 'favourite-button', sound });
const on = render(starred);
assert(on.includes('[icon:starFill]'), 'a favourite shows the filled star');
assert(on.includes('Remove from favourites'));
assert(on.includes('favourites.toggle("s1")'));
const off = render(plain);
assert(off.includes('[icon:star]') && !off.includes('starFill'), 'not a favourite: outline star');
assert(off.includes('Add to favourites'));
assert.strictEqual(render(local), '', 'local sounds get no star');
assert.strictEqual(render(undefined), '', 'nothing playing, nothing to star');

// --- the Favourites view button ---
const viewButton = () => Player.userTemplate.build({ template: 'favourites-button' });
Player.config.viewStyle = 'playlist';
assert(viewButton().includes('favourites.toggleView'), 'favourites-button toggles the view');
assert(viewButton().includes('muted'), 'muted while the view is closed');
assert(viewButton().includes('title="Favourites"'));
Player.config.viewStyle = 'favourites';
assert(!viewButton().includes('muted'), 'not muted while the view is open');
// The favourite- prefix doesn't swallow it, and favourite-button still works next to it.
assert(!Player.userTemplate.build({ template: 'favourites-button favourite-button', sound: plain }).includes('favourites-button'));
Player.config.viewStyle = 'playlist';

// --- footer buttons on a saved sound (lib-N, only in the queue) ---
const saved = { id: 'lib-0', src: 'https://i.4cdn.org/wsg/1.webm', image: 'https://i.4cdn.org/wsg/1.webm', standaloneVideo: true, title: 'V' };
Player.queue = { name: 'favourites', sounds: [ saved ] };
assert.strictEqual(Player.findSound('lib-0'), saved, 'findSound looks in the queue');
assert.strictEqual(Player.findSound('s2'), plain, 'findSound looks in the thread first');
assert.strictEqual(Player.findSound('nope'), undefined);
const realDownload = Player.tools.download;
const downloads = [];
Player.tools.download = (...a) => downloads.push(a);
Player.tools.downloadVideo('lib-0');
assert.deepStrictEqual(downloads, [ [ saved.image, undefined ] ], 'the footer Video button resolves a saved sound');
Player.tools.download = realDownload;
Player.queue = null;
// No image, no image or video download buttons.
const realEncoder = Player.tools._encoderAvailable;
Player.tools._encoderAvailable = () => true;
const noImage = { id: 'lib-1', src: 'https://files.catbox.moe/c.mp3', image: '', title: 'N' };
const dl = sound => Player.userTemplate.build({ template: 'dl-image-button dl-sound-button dl-video-button', sound });
assert(!dl(noImage).includes('tools.download("",'), 'no image download without an image');
assert(!dl(noImage).includes('downloadVideo'), 'no video download without an image');
assert(dl(noImage).includes('tools.download("https://files.catbox.moe/c.mp3"'), 'the sound download stays');
assert(dl(plain).includes('downloadVideo') && dl(plain).includes('tools.download("i",'), 'with an image both show');
Player.tools._encoderAvailable = realEncoder;

// --- the row menu ---
// The .tpl loader wraps the file as an arrow function over `data`.
const menuSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/playlist/templates/item_menu.tpl'), 'utf8');
const menu = new Function('Player', '_', 'ns', `return (data = {}) => ${menuSrc}`)(
  { ...Player, playlist: { tagsDialogTemplate: () => '' }, tools: { _encoderAvailable: () => false }, favourites: Player.favourites },
  global._, 'fcsp');
assert(menu({ sound: plain, postIdPrefix: 'pc' }).includes('favourites.toggle("s2")'));
assert(menu({ sound: plain, postIdPrefix: 'pc' }).includes('>Favourite<'));
assert(menu({ sound: starred, postIdPrefix: 'pc' }).includes('>Unfavourite<'));
assert(!menu({ sound: local, postIdPrefix: 'pc' }).includes('favourites.toggle'), 'no star entry for a local sound');

// --- the hotkey ---
assert.strictEqual(Player.settings.findDefault('hotkey_bindings.favourite').default.key, '');

// --- every maintained template with a star re-renders when the library changes ---
(async () => {
  Player.trigger = realTrigger;
  Player.userTemplate.initialize();
  let renders = 0;
  Player.config.headerTemplate = 'sound-count favourite-button';
  Player.userTemplate.maintain({ render: () => renders++ }, 'headerTemplate');
  await Player.trigger('library-change');
  assert.strictEqual(renders, 1, 'a header with a star follows library-change');
  Player.trigger = () => {};
})().catch(e => { console.error(e); process.exit(1); });

// --- the footer migration ---
const migration = migrations.find(m => m.name === 'add-favourite-button-to-footer');
assert.strictEqual(migration.version, '3.8.0');
const footer = 'sound-count\n<div class="fcsp-col"></div>\np:{\n\tpost-link\n}\n';
Player.config.footerTemplate = footer;
(async () => {
  const [ before, after ] = (await migration.run({})).footerTemplate;
  assert.strictEqual(before, footer);
  assert.strictEqual(after, 'sound-count\n<div class="fcsp-col"></div>\nfavourite-button\np:{\n\tpost-link\n}\n');
  assert.strictEqual(Player.config.footerTemplate, after);
  assert.deepStrictEqual(await migration.run({}), {}, 'idempotent');
  assert.strictEqual(Player.config.footerTemplate.split('favourite-button').length, 2);
  Player.config.footerTemplate = 'sound-count p:{ post-link }';
  assert.deepStrictEqual(await migration.run({}), {}, 'no col div: left alone');

  // The real defaults before this release: the previous default (3.7.x), and the 3.6.x one
  // after the 3.7.0 migration added the video button. Each gets the star exactly once.
  const col = '<div class="fcsp-col"></div>\n';
  const tail = 'p:{\n\t\tpost-link\n\t\tOpen [ image-link sound-link ]\n\t\tDownload [ dl-image-button dl-sound-button dl-video-button ]\n}\n';
  const head37 = 'playing-button:"sound-index /&nbsp;" sound-count sounds d:{ (+ dead-count dead)} r:{ restore-link:"&nbsp;(removed-count removed)"}\n';
  Player.config.footerTemplate = head37 + col + tail;
  await migration.run({});
  await migration.run({});
  assert.strictEqual(Player.config.footerTemplate, head37 + col + 'favourite-button\n' + tail, '3.7.x default');
  const head36 = 'playing-button:"sound-index /&nbsp;" sound-count sounds d:{ (+ dead-count dead)}\n';
  Player.config.footerTemplate = head36 + col + 'p:{\n\t\tpost-link\n\t\tOpen [ image-link sound-link ]\n\t\tDownload [ dl-image-button dl-sound-button ]\n}\n';
  await migrations.find(m => m.name === 'add-download-video-to-footer').run({});
  await migration.run({});
  await migration.run({});
  assert.strictEqual(Player.config.footerTemplate, head36 + col + 'favourite-button\n' + tail, '3.6.x default after the 3.7.0 migration');
  console.log('favourites controls: all assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
