const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
const settings = Player.settings;
const migrations = require('../src/migrations');

// Nothing here is rendered, saved or listened to.
Player.trigger = () => {};
settings.save = () => {};
settings.render = () => {};
settings.renderSetting = () => {};
Player.display.updateCSSVars = () => {};
const errors = [];
Player.logError = (message, err, type) => errors.push([ message, type ]);

// --- compareVersions ---
const cmp = settings.compareVersions;
[
  [ '3.6.4', '3.6.4', 0 ],
  [ '3.6', '3.6.0', 0, 'missing segments are 0' ],
  [ '3.6', '3.6.4', -1 ],
  [ '3.10.0', '3.9.0', 1, 'numeric, not lexical' ],
  [ '4.0.0', '3.99.99', 1 ],
  [ '3.6.4-beta', '3.6.4', -1, 'a prerelease is before its release' ],
  [ '3.6.4', '3.6.4-beta', 1 ],
  [ '3.6.4-beta', '3.6.3', 1, 'but after the release before' ],
  [ '3.6.4-rc.9', '3.6.4-rc.10', -1, 'numeric prerelease identifiers' ],
  [ '3.6.4-rc.1', '3.6.4-rc.2', -1, 'multi-part prerelease kept whole' ],
  [ '3.6.4-alpha', '3.6.4-beta', -1 ],
  [ '3.6.4-rc', '3.6.4-rc.1', -1, 'fewer identifiers first' ],
  [ '3.6.4-1', '3.6.4-rc', -1, 'numeric identifiers before text' ],
  [ '3.6.4-rc-1', '3.6.4-rc-1', 0 ],
  // Beta builds are numbered X.Y.Z.N: only the first three segments count, so a beta of
  // 3.7.3 is the same version as 3.7.3 and doesn't re-run its migrations.
  [ '3.7.3.512', '3.7.3', 0, 'a build number is ignored' ],
  [ '3.7.3.512', '3.7.3.600', 0 ],
  [ '3.7.3.512', '3.7.4', -1 ]
].forEach(([ a, b, expected, msg ]) => {
  assert.strictEqual(cmp(a, b), expected, `${a} vs ${b}${msg ? ': ' + msg : ''}`);
});

// --- _coerce: values from storage, imports and other tabs, to the setting's type ---
const coerce = settings._coerce;
assert.strictEqual(coerce('anything', undefined), 'anything', 'no default: as is');
assert.strictEqual(coerce(5, null), 5);
assert.strictEqual(coerce(true, false), true);
assert.strictEqual(coerce('true', false), true, 'boolean as a string');
assert.strictEqual(coerce('false', true), false);
assert.strictEqual(coerce(1, true), undefined);
assert.strictEqual(coerce('yes', true), undefined);
assert.strictEqual(coerce(5, 3), 5);
assert.strictEqual(coerce(0, 3), 0);
assert.strictEqual(coerce('5.5', 3), 5.5, 'number as a string');
assert.strictEqual(coerce('', 3), undefined, 'an empty string is not 0');
assert.strictEqual(coerce('  ', 3), undefined);
assert.strictEqual(coerce('abc', 3), undefined);
assert.strictEqual(coerce(Infinity, 3), undefined);
assert.strictEqual(coerce(null, 3), undefined);
assert.strictEqual(coerce('x', ''), 'x');
assert.strictEqual(coerce(5, ''), '5', 'number to string');
assert.strictEqual(coerce(null, ''), undefined);
assert.strictEqual(coerce([ 'x' ], ''), undefined);
const list = [ 'a', 5, null ];
assert.strictEqual(coerce(list, []), list, 'a list is kept as is, whatever is in it');
assert.strictEqual(coerce('a\nb', []), undefined, 'a string where a list belongs');
assert.strictEqual(coerce({}, []), undefined);
const keybind = { key: 'x', shiftKey: true };
assert.strictEqual(coerce(keybind, { key: ' ' }), keybind, 'keybind');
assert.strictEqual(coerce({ key: 5 }, { key: ' ' }), undefined, 'keybind without a string key');
assert.strictEqual(coerce({}, { key: ' ' }), undefined);
assert.strictEqual(coerce([ 'x' ], { key: ' ' }), undefined);
assert.strictEqual(coerce(null, { key: ' ' }), undefined);
assert.strictEqual(coerce('x', { key: ' ' }), undefined);
const obj = { a: 1 };
assert.strictEqual(coerce(obj, {}), obj, 'object');
assert.strictEqual(coerce([], {}), undefined);
assert.strictEqual(coerce('x', {}), undefined);
assert.strictEqual(coerce(null, {}), undefined);

console.log('settings (compareVersions, _coerce): all assertions passed');

(async () => {
  // --- migrate: which migrations run, and how their changes combine ---
  const realMigrations = migrations.slice();
  const ran = [];
  const fake = (version, result) => ({
    version,
    async run() {
      ran.push(version);
      if (result instanceof Error) {
        throw result;
      }
      return result || {};
    }
  });
  const consoleError = console.error;
  console.error = () => {};
  try {
    migrations.splice(0, migrations.length,
      fake('3.0.0'),
      fake('3.4.7', { allow: [ [ 'a' ], [ 'a', 'b' ] ] }),
      fake('3.6.3', { allow: [ [ 'a', 'b' ], [ 'a', 'b', 'c' ] ] }),
      fake('3.6.4', new Error('broken migration')),
      fake('3.7.0', { autoshow: [ true, false ] }));
    const migrate = async from => {
      ran.length = 0;
      const changes = await settings.migrate(from);
      return [ ran.slice(), changes ];
    };
    assert.deepStrictEqual(await migrate(undefined), [ [], {} ], 'a new install');
    assert.deepStrictEqual(await migrate(VERSION), [ [], {} ], 'not updated');
    const [ fromOld, changes ] = await migrate('3.4.0');
    assert.deepStrictEqual(fromOld, [ '3.4.7', '3.6.3', '3.6.4', '3.7.0' ], 'only newer migrations, and a failing one doesn\'t stop the rest');
    assert.deepStrictEqual(changes, { allow: [ [ 'a' ], [ 'a', 'b', 'c' ] ], autoshow: [ true, false ] }, 'two migrations of one setting: [ original, latest ]');
    assert.deepStrictEqual((await migrate('3.6.4-beta'))[0], [ '3.6.4', '3.7.0' ], 'a beta runs its release\'s migrations');
    assert.deepStrictEqual((await migrate('3.6.4'))[0], [ '3.7.0' ]);
    assert.deepStrictEqual((await migrate('3.7.0.512'))[0], [], 'a beta build of the latest migration\'s version');
    assert.deepStrictEqual((await migrate('3.6'))[0], [ '3.6.3', '3.6.4', '3.7.0' ], 'two-part version');

    // --- load: types checked, and an import keeps only migrations of what it contains ---
    await settings.load({}, { applyDefault: true, bypassAll: true });
    assert.strictEqual(Player.config.autoshow, true, 'defaults applied');
    const defaultAllow = settings.findDefault('allow').default;
    assert.deepStrictEqual(Player.config.allow, defaultAllow);
    assert.notStrictEqual(Player.config.allow, defaultAllow, 'a copy of the default');

    const warn = console.warn;
    console.warn = () => {};
    try {
      await settings.load({ autoshow: 'false', restartSeconds: 'abc', allow: 'evil.com', repeat: 7 }, { bypassAll: true });
    } finally {
      console.warn = warn;
    }
    assert.strictEqual(Player.config.autoshow, false, 'a string boolean is converted');
    assert.strictEqual(Player.config.restartSeconds, settings.findDefault('restartSeconds').default, 'a bad number is ignored');
    assert.deepStrictEqual(Player.config.allow, defaultAllow, 'a string where a list belongs is ignored');
    assert.strictEqual(Player.config.repeat, '7', 'a number where a string belongs');
    await settings.load({}, { applyDefault: true, bypassAll: true });

    errors.length = 0;
    await settings.load('{not json', { bypassAll: true });
    assert.strictEqual(errors.length, 1, 'corrupt JSON is reported, not thrown');
    await settings.load(null, { bypassAll: true });

    migrations.splice(0, migrations.length, {
      version: '5.0.0',
      async run() {
        const changes = { autoshow: [ Player.config.autoshow, false ], shuffle: [ Player.config.shuffle, true ] };
        Player.config.autoshow = false;
        Player.config.shuffle = true;
        return changes;
      }
    });
    const imported = await settings.load({ VERSION: '4.0.0', autoshow: true, pauseOnHide: false }, { bypassAll: true, migrateImportedOnly: true });
    assert.strictEqual(Player.config.autoshow, false, 'a migration of an imported setting is kept');
    assert.strictEqual(Player.config.shuffle, false, 'a migration of a setting the file didn\'t have is undone');
    assert.strictEqual(Player.config.pauseOnHide, false, 'imported');
    assert.ok(imported.autoshow && !imported.shuffle, 'only the kept changes are reported');
    await settings.load({}, { applyDefault: true, bypassAll: true });
    await settings.load({ VERSION: '4.0.0', autoshow: true }, { bypassAll: true });
    assert.strictEqual(Player.config.shuffle, true, 'a stored (non-import) load runs every migration');
  } finally {
    migrations.splice(0, migrations.length, ...realMigrations);
    console.error = consoleError;
  }
  await settings.load({}, { applyDefault: true, bypassAll: true });

  console.log('settings (migrate, load): all assertions passed');

  // --- theme switching ---
  const theme = Player.theme;
  const dflt = prop => settings.findDefault(prop).default;
  Player.config.savedThemes = {
    A: { headerTemplate: 'A-head', pauseOnHide: false, autoshow: false, allow: [ 'evil.com' ] },
    B: { footerTemplate: 'B-foot' }
  };
  Player.config.savedThemesOrder = [ 'A', 'B' ];
  Player.config.selectedTheme = 'Default';
  Player.config.headerTemplate = 'edited on Default';

  theme.switch('A');
  assert.strictEqual(Player.config.selectedTheme, 'A');
  assert.strictEqual(Player.config.headerTemplate, 'A-head');
  assert.strictEqual(Player.config.pauseOnHide, false, 'a setting themes may hold');
  assert.strictEqual(Player.config.autoshow, true, 'a setting themes may not hold is left alone');
  assert.deepStrictEqual(Player.config.allow, dflt('allow'), 'a theme can\'t change the allow list');

  theme.switch('B');
  assert.strictEqual(Player.config.footerTemplate, 'B-foot');
  assert.strictEqual(Player.config.headerTemplate, dflt('headerTemplate'), 'what A set and B doesn\'t is put back');
  assert.strictEqual(Player.config.pauseOnHide, true);

  theme.switch('A');
  Player.config.headerTemplate = 'edited on A';
  theme.switch('B');
  assert.strictEqual(Player.config.headerTemplate, 'edited on A', 'an edit made after selecting a theme is kept');

  theme.switch('Default');
  assert.strictEqual(Player.config.selectedTheme, 'Default');
  // By design (see theme.switch): Default always gets the default templates, so edits made
  // on Default or a theme aren't kept unless saved as a theme.
  [ 'headerTemplate', 'footerTemplate', 'rowTemplate', 'chanXTemplate', 'customCSS' ].forEach(prop => {
    assert.strictEqual(Player.config[prop], dflt(prop), `Default resets ${prop}`);
  });

  errors.length = 0;
  theme.switch('Nope');
  assert.strictEqual(Player.config.selectedTheme, 'Default', 'an unknown theme');
  assert.strictEqual(errors.length, 1);

  theme.previous();
  assert.strictEqual(Player.config.selectedTheme, 'B', 'previous wraps to the end');
  theme.next();
  assert.strictEqual(Player.config.selectedTheme, 'Default', 'next wraps to Default');
  theme.next();
  assert.strictEqual(Player.config.selectedTheme, 'A');

  console.log('settings (themes): all assertions passed');

  // --- upload hosts: the response match needs a capture group around the link ---
  const field = (value, current = {}) => {
    const values = { name: 'my host', url: 'https://x.moe/upload', data: '{"file":"$file"}', soundUrl: '', headers: '', responseMatch: value };
    const container = {
      getAttribute: () => 'my host',
      setAttribute() {},
      classList: { add() {}, remove() {} },
      querySelector: sel => ({ value: values[sel.match(/name=(\w+)/)[1]] })
    };
    const e = { currentTarget: { closest: () => container, getAttribute: () => 'responseMatch', value } };
    return settings.hosts.parse(value, { 'my host': current }, e)['my host'];
  };
  assert.strictEqual(field('"url":"([^"]+)"').responseMatch, '"url":"([^"]+)"', 'with a capture group');
  assert.strictEqual(field('(https://\\S+)').invalid, undefined, 'valid host');
  assert.ok(!('responseMatch' in field('', { responseMatch: 'old(x)' })), 'emptied: not used');
  [ 'https://\\S+', '(?:x)', '(.*)\\', '([', 'a(' ].forEach(value => {
    assert.throws(() => field(value), err => err instanceof PlayerError && /capture group/.test(err.reason), `refused: ${value}`);
  });

  console.log('settings (upload hosts): all assertions passed');

  // --- import: the risk check sees the same config that is loaded ---
  const realElement = _.element;
  const realLoad = settings.load;
  const realConfirm = global.confirm;
  const realValidateOrder = Player.theme.validateOrder;
  const loaded = [];
  const confirms = [];
  let confirmAnswer = false;
  settings.load = async config => loaded.push(config);
  Player.theme.validateOrder = () => {};
  global.confirm = message => confirms.push(message) && confirmAnswer;
  /**
   * Run settings.import with a file containing the given text, and wait for it to finish.
   */
  const importText = async text => {
    let handler;
    _.element = () => ({
      files: [ { type: 'application/json', text: async () => text } ],
      addEventListener: (type, fn) => (handler = fn),
      removeEventListener() {},
      click() {}
    });
    loaded.length = confirms.length = errors.length = 0;
    await settings.import();
    await handler();
  };
  try {
    const risky = JSON.stringify({ rowTemplate: 'evil' });
    await importText(JSON.stringify(risky));
    assert.strictEqual(confirms.length, 1, 'a double-encoded config still asks before applying risky settings');
    assert.strictEqual(loaded.length, 0, 'and isn\'t applied when declined');
    confirmAnswer = true;
    await importText(JSON.stringify(risky));
    assert.deepStrictEqual(loaded, [ { rowTemplate: 'evil' } ], 'accepted: the parsed object is loaded');
    for (const text of [ '[1,2]', '5', 'null', '"not json"', '{bad', JSON.stringify(JSON.stringify(risky)) ]) {
      await importText(text);
      assert.strictEqual(loaded.length, 0, `not a config object: ${text}`);
      assert.strictEqual(confirms.length, 0);
      assert.strictEqual(errors.length, 1, `one warning: ${text}`);
      assert.strictEqual(errors[0][1], 'warning');
    }
    await importText(JSON.stringify({ shuffle: true }));
    assert.deepStrictEqual(loaded, [ { shuffle: true } ], 'a harmless config loads without asking');
    assert.strictEqual(confirms.length, 0);
  } finally {
    _.element = realElement;
    settings.load = realLoad;
    global.confirm = realConfirm;
    Player.theme.validateOrder = realValidateOrder;
  }

  console.log('settings (import): all assertions passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
