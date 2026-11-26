const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
const migrations = require('../src/migrations');

// Nothing here is rendered, saved or measured.
Player.settings.save = () => {};
Player.settings.render = () => {};
Player.settings.renderSetting = () => {};
Player.display.updateCSSVars = () => {};

// --- the setting: three modes, default "On error" ---
const def = Player.settings.findDefault('fatboxRerouter');
assert.strictEqual(def.default, 'error');
assert.deepStrictEqual(Object.keys(def.options), [ 'off', 'error', 'always' ]);

// --- migration: the old on/off switch becomes Always/On error ---
const mig = migrations.find(m => m.name === 'fatbox-rerouter-modes');
assert.ok(mig, 'migration exists');
assert.strictEqual(mig.version, '3.8.0');

(async () => {
  // Loading a stored `true` against the new string default is rejected as the wrong type
  // (and logs a warning); that is why the raw settings are passed to the migration.
  const warn = console.warn;
  console.warn = () => {};
  try {
    // `_coerce` leaves the default behind, so the migration sees 'error' in the config.
    for (const old of [ true, 'true' ]) {
      Player.config.fatboxRerouter = 'error';
      assert.deepStrictEqual(await mig.run({ fatboxRerouter: old }), { fatboxRerouter: [ 'error', 'always' ] });
      assert.strictEqual(Player.config.fatboxRerouter, 'always');
    }
    for (const old of [ false, 'off', undefined ]) {
      Player.config.fatboxRerouter = 'error';
      assert.deepStrictEqual(await mig.run(old === undefined ? {} : { fatboxRerouter: old }), {});
      assert.strictEqual(Player.config.fatboxRerouter, 'error');
    }

    // Through load(): stored settings from before 3.8.0, and an import of them.
    Player.config.fatboxRerouter = 'error';
    await Player.settings.load({ VERSION: '3.7.3', fatboxRerouter: true });
    assert.strictEqual(Player.config.fatboxRerouter, 'always');

    Player.config.fatboxRerouter = 'error';
    await Player.settings.load({ VERSION: '3.7.3', fatboxRerouter: true }, { migrateImportedOnly: true });
    assert.strictEqual(Player.config.fatboxRerouter, 'always');
  } finally {
    console.warn = warn;
  }

  // --- changing the setting clears the "mirror already tried" mark and restores the link ---
  const cat = 'https://files.catbox.moe/a.mp3';
  const fat = 'https://files.fatbox.moe/a.mp3';
  const sound = { src: fat, _origSrc: cat, _mirrorTried: true };
  // Register the component's listeners (as init does).
  Player.posts.initialize();
  Player.sounds.length = 0;
  Player.sounds.push(sound);
  Player.playlist.applyFilters = () => {};
  Player.playlist.render = () => {};
  Player.config.fatboxRerouter = 'always';
  Player.set('fatboxRerouter', 'off');
  assert.strictEqual(sound.src, cat);
  assert.strictEqual(sound._mirrorTried, undefined);

  // --- Off -> On error: dead catbox sounds get their retry (their link doesn't change) ---
  const other = { src: 'https://example.com/b.mp3', _origSrc: 'https://example.com/b.mp3', error: {} };
  Object.assign(sound, { src: cat, error: {} });
  Player.sounds.push(other);
  let deadChanges = 0;
  Player.on('dead-change', () => deadChanges++);
  Player.set('fatboxRerouter', 'error');
  assert.strictEqual(sound.src, cat);
  assert.strictEqual(sound.error, undefined, 'dead catbox sound cleared');
  assert.ok(other.error, 'a non-catbox sound stays dead');
  assert.strictEqual(deadChanges, 1);

  console.log('mirror-setting tests passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
