const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();

// --- disallowedSound: the allow list ---
Player.config.allow = [ 'catbox.moe', 'Zz.FO', 5, null, { host: 'x' } ];
Player.config.filters = [];
const check = (src, extra) => Player.disallowedSound({ src, ...extra });

assert.strictEqual(check('https://catbox.moe/a.mp3'), false, 'exact host');
assert.strictEqual(check('https://files.catbox.moe/a.mp3'), false, 'subdomain');
assert.strictEqual(check('https://FILES.CatBox.moe/a.mp3'), false, 'mixed case src');
assert.strictEqual(check('https://zz.fo/a.mp3'), false, 'mixed case allow entry');
assert.deepStrictEqual(check('https://evilcatbox.moe/a.mp3'), { host: 'evilcatbox.moe' }, 'a look-alike suffix is not a subdomain');
assert.deepStrictEqual(check('https://catbox.moe.evil.com/a.mp3'), { host: 'catbox.moe.evil.com' }, 'allowed host as a prefix');
assert.deepStrictEqual(check('https://example.com/a.mp3'), { host: 'example.com' }, 'not in the list (non-string entries skipped)');
assert.strictEqual(check('https://example.com/a.webm', { standaloneVideo: true }), false, 'a post\'s own video only checks filters');
assert.deepStrictEqual(check('blob:https://boards.4chan.org/1234'), { invalid: true }, 'blob: has no host to check');
assert.deepStrictEqual(check('data:audio/mp3;base64,AAAA'), { invalid: true });
assert.deepStrictEqual(check('not a url'), { invalid: true });
assert.deepStrictEqual(check(undefined), { invalid: true });

// --- disallowedSound: filters ---
Player.config.filters = [ 42, '# a comment', 'MD5abc==', 'files.catbox.moe/bad.mp3', 'https://files.catbox.moe/worse.mp3', '//catbox.moe/rel.mp3' ];
// Only the reasons matter (the unset ones are just falsy), so pick them out.
const reasons = r => r && Object.keys(r).filter(k => r[k]).reduce((o, k) => (o[k] = r[k], o), {});
assert.deepStrictEqual(reasons(check('https://files.catbox.moe/a.mp3', { imageMD5: 'MD5abc==' })), { image: 'MD5abc==' }, 'by image MD5');
assert.deepStrictEqual(reasons(check('https://files.catbox.moe/bad.mp3')), { sound: 'files.catbox.moe/bad.mp3' }, 'by URL without a scheme');
assert.deepStrictEqual(reasons(check('http://files.catbox.moe/worse.mp3')), { sound: 'files.catbox.moe/worse.mp3' }, 'by URL, scheme ignored');
assert.ok(check('https://catbox.moe/rel.mp3').sound, 'protocol-relative filter');
assert.strictEqual(check('https://files.catbox.moe/bad.mp3.ok'), false, 'the whole URL must match');
// A filter on the URL before rerouting still applies after it, and the other way round.
assert.strictEqual(check('https://zz.fo/bad.mp3', { _origSrc: 'https://files.catbox.moe/bad.mp3' }).sound, 'files.catbox.moe/bad.mp3', 'by the pre-reroute URL');
Player.config.filters = [ 'zz.fo/bad.mp3' ];
assert.strictEqual(check('https://zz.fo/bad.mp3', { _origSrc: 'https://files.catbox.moe/bad.mp3' }).sound, 'zz.fo/bad.mp3', 'by the rerouted URL');
Player.config.filters = [ 'x', 'evilcatbox.moe/a.mp3' ];
assert.deepStrictEqual(reasons(check('https://evilcatbox.moe/a.mp3', { imageMD5: 'x' })), { host: 'evilcatbox.moe', image: 'x', sound: 'evilcatbox.moe/a.mp3' }, 'every reason at once');
Player.config.filters = [];

console.log('security (disallowedSound): all assertions passed');

// --- _apiAllows: what a page script may set through PlayerEvent ---
const allows = (prop, value) => Player.settings._apiAllows(prop, value);
assert.strictEqual(allows('autoshow', true), true, 'boolean');
assert.strictEqual(allows('autoshow', 'true'), false, 'boolean as a string');
assert.strictEqual(allows('autoshow', 1), false);
assert.strictEqual(allows('restartSeconds', 5), true, 'number');
assert.strictEqual(allows('restartSeconds', '5'), false, 'number as a string');
assert.strictEqual(allows('restartSeconds', NaN), false);
assert.strictEqual(allows('restartSeconds', Infinity), false);
assert.strictEqual(allows('repeat', 'one'), true, 'an option');
assert.strictEqual(allows('repeat', 'sometimes'), false, 'not an option');
assert.strictEqual(allows('repeat', 'toString'), false, 'not an inherited key');
assert.strictEqual(allows('repeat', '__proto__'), false);
[ 'headerTemplate', 'footerTemplate', 'rowTemplate', 'chanXTemplate', 'customCSS' ].forEach(prop => {
  assert.strictEqual(allows(prop, 'x'), false, `${prop} runs as HTML/CSS`);
});
assert.strictEqual(allows('allow', [ 'evil.com' ]), false, 'allow list');
assert.strictEqual(allows('filters', []), false, 'filters');
assert.strictEqual(allows('uploadHosts', {}), false, 'upload hosts');
assert.strictEqual(allows('savedThemes', {}), false, 'saved themes');
assert.strictEqual(allows('hotkey_bindings.playPause', { key: 'x' }), false, 'keybinds');
assert.strictEqual(allows('offsetTop', 0), false, 'runtime');
assert.strictEqual(allows('noSuchSetting', true), false, 'unknown');

// --- setPublic / resetPublic / loadPublic go through it ---
const warn = console.warn;
console.warn = () => {};
const setCalls = [];
const set = Player.set;
const reset = Player.settings.reset;
const load = Player.settings.load;
try {
  Player.set = (...args) => setCalls.push(args);
  Player.settings.setPublic('customCSS', 'body{}');
  Player.settings.setPublic('autoshow', 'yes');
  assert.deepStrictEqual(setCalls, [], 'refused');
  Player.settings.setPublic('autoshow', false, { bypassValidation: 1, bypassSave: true });
  assert.deepStrictEqual(setCalls, [ [ 'autoshow', false, { bypassValidation: true } ] ], 'allowed, and only bypassValidation passed on');

  const resets = [];
  Player.settings.reset = prop => resets.push(prop);
  Player.settings.resetPublic('headerTemplate');
  Player.settings.resetPublic('allow');
  Player.settings.resetPublic('nope');
  Player.settings.resetPublic('repeat');
  assert.deepStrictEqual(resets, [ 'repeat' ]);

  let loaded;
  Player.settings.load = settings => loaded = settings;
  Player.settings.loadPublic({
    autoshow: true,
    repeat: 'one',
    restartSeconds: Infinity,
    headerTemplate: '<img src=x @error="x">',
    customCSS: 'body{}',
    allow: [ 'evil.com' ],
    uploadHosts: { evil: {} },
    hotkey_bindings: { playPause: { key: 'x' } },
    selectedTheme: 'Evil'
  });
  assert.deepStrictEqual(loaded, { autoshow: true, repeat: 'one' }, 'only the allowed settings are loaded');
  Player.settings.loadPublic(null);
  assert.deepStrictEqual(loaded, {}, 'nothing given');
} finally {
  Player.set = set;
  Player.settings.reset = reset;
  Player.settings.load = load;
  console.warn = warn;
}

console.log('security (PlayerEvent settings): all assertions passed');

// --- escAttr / escHTML ---
[
  // [ input, attribute context, JS string in an attribute, text ]
  [ '&', '&amp;', '&amp;', '&amp;' ],
  [ '<', '&lt;', '&lt;', '&lt;' ],
  [ '>', '&gt;', '&gt;', '&gt;' ],
  [ '\'', '&#39;', '\\&#39;', '\'' ],
  [ '"', '&#34;', '\\&#34;', '"' ],
  [ '\\', '\\', '\\\\', '\\' ],
  [ ';', ';', '&#59;', ';' ],
  [ '\n', '\n', '\\n', '\n' ],
  [ '\r', '\r', '\\r', '\r' ],
  [ '&amp;', '&amp;amp;', '&amp;amp&#59;', '&amp;amp;' ],
  [ 'plain', 'plain', 'plain', 'plain' ],
  [ null, '', '', '' ],
  [ undefined, '', '', '' ],
  [ 0, '0', '0', '0' ]
].forEach(([ input, attr, js, text ]) => {
  assert.strictEqual(_.escAttr(input), attr, `escAttr(${JSON.stringify(input)})`);
  assert.strictEqual(_.escAttr(input, true), js, `escAttr(${JSON.stringify(input)}, true)`);
  assert.strictEqual(_.escHTML(input), text, `escHTML(${JSON.stringify(input)})`);
});
// One pass: the & of an escape isn't escaped again.
assert.strictEqual(_.escAttr('a&b;c', true), 'a&amp;b&#59;c');
assert.strictEqual(_.escAttr('</script><img onerror="x">'), '&lt;/script&gt;&lt;img onerror=&#34;x&#34;&gt;');

console.log('security (escaping): all assertions passed');

// --- findSoundBy / single downloads: a saved-list sound keeps its original link ---
(async () => {
  const saved = { id: 'lib-0', src: 'https://fatbox.moe/a.mp3', _origSrc: 'https://files.catbox.moe/a.mp3' };
  const queue = Player.queue;
  const mirrorAlternate = Player.posts.mirrorAlternate;
  const logError = Player.logError;
  try {
    Player.queue = { sounds: [ saved ] };
    assert.strictEqual(Player.findSoundBy(s => s.src === saved.src), saved, 'the queue is searched');
    assert.strictEqual(Player.findSound('lib-0'), saved, 'findSound still finds queue sounds');
    // The download's mirror fallback is worked out from the sound behind the link.
    let given;
    Player.posts.mirrorAlternate = sound => {
      given = sound;
      throw new Error('stop');
    };
    Player.logError = () => {};
    await Player.tools.download(saved.src, 'a');
    assert.strictEqual(given, saved, 'a saved-list sound\'s download uses the sound (and its _origSrc)');
  } finally {
    Player.queue = queue;
    Player.posts.mirrorAlternate = mirrorAlternate;
    Player.logError = logError;
  }
  console.log('security (findSoundBy): all assertions passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});

// --- loadFFmpeg: one encoder fetch failing stops the other ---
(async () => {
  const video = require('../src/components/tools/video');
  const gm = global.GM;
  const aborted = [];
  try {
    global.GM = {
      xmlHttpRequest(opts) {
        // The small core.js answers 404; the wasm never finishes on its own.
        /\.js$/.test(opts.url) && setTimeout(() => opts.onload({ status: 404 }));
        return { abort: () => aborted.push(opts.url) };
      }
    };
    await assert.rejects(video.loadFFmpeg(), err => err.encoderLoad === true);
    assert.ok(aborted.some(url => /\.wasm$/.test(url)), 'the wasm download is stopped');
  } finally {
    global.GM = gm;
  }
  console.log('security (encoder load): all assertions passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
