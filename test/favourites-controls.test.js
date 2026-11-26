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
  console.log('favourites controls: all assertions passed');
})();
