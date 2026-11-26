const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
// The real Player.actions.play, before setup() replaces Player.actions.
const realPlay = Player.actions.play;
const cat = 'https://files.catbox.moe/a.mp3';
const fat = 'https://files.fatbox.moe/a.mp3';

let plays, errors;
// Fresh state per case: a fake audio element, recorders for the collaborators.
const setup = (mode, props = {}) => {
  plays = [];
  errors = [];
  Player.config.fatboxRerouter = mode;
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
  Player.config.filters = [];
  Player.audio = { src: cat, paused: false, dataset: { id: 'main' } };
  Player.actions = {};
  Player.play = (sound, opts) => plays.push([ sound, opts ]);
  Player.logError = (msg) => errors.push(msg);
  Player.playlist = { refreshRow() {} };
  Player.trigger = () => {};
  Player.setPlayButtons = () => {};
  Player.controls.setPlayButtons = () => {};
  Player.controls.stopPollingForLoading = () => {};
  Player._failStreak = 0;
  const playing = { id: 'p1', title: 't', src: cat, _origSrc: cat, ...props };
  Player.playing = playing;
  return playing;
};
const fail = (extra = {}) => Player.controls.handleAudioError({ target: Player.audio, ...extra });

// error mode: first failure retries on the mirror
let p = setup('error');
fail();
assert.strictEqual(p.src, fat);
assert.strictEqual(Player.audio.src, fat);
assert.strictEqual(p._mirrorTried, true);
assert.strictEqual(p.error, undefined);
assert.strictEqual(Player._failStreak, 0);
assert.strictEqual(plays.length, 1);
assert.strictEqual(plays[0][0], p);
assert.strictEqual(plays[0][1].paused, false);
assert.strictEqual(errors.length, 0);

// the mirror failing too runs the normal dead path, and puts the sound back on its own link
// (the element keeps the mirror: reloading it would fail into a fresh retry, without end)
fail();
assert.ok(p.error);
assert.strictEqual(Player._failStreak, 1);
assert.strictEqual(plays.length, 1);
assert.strictEqual(errors.length, 1);
assert.strictEqual(p.src, cat, 'both failed: back on the original link');
assert.strictEqual(p._mirrorTried, undefined);
assert.strictEqual(Player.audio.src, fat, 'the element is not reloaded');
clearTimeout(Player._errorAdvanceTO);

// clicking it again reloads the original link (not the mirror the element still holds)...
Player.audio.error = { code: 4 };
realPlay(p, { paused: true });
assert.strictEqual(Player.audio.src, cat, 'the retry loads the original link');
// ...so its failure starts a new cycle with one mirror retry
fail();
assert.strictEqual(p.src, fat);
assert.strictEqual(plays.length, 2);

// a mirror host that isn't in Allowed Hosts gets no retry
p = setup('error');
Player.config.allow = [ 'catbox.moe' ];
fail();
assert.strictEqual(p.src, cat);
assert.strictEqual(plays.length, 0);
assert.ok(p.error);
clearTimeout(Player._errorAdvanceTO);

// nor one that's filtered
p = setup('error');
Player.config.filters = [ fat ];
fail();
assert.strictEqual(plays.length, 0);
assert.ok(p.error);
clearTimeout(Player._errorAdvanceTO);

// Always mode: a failed fatbox load retries catbox, unless catbox was removed from Allowed Hosts
p = setup('always', { src: fat });
fail();
assert.strictEqual(p.src, cat);
p = setup('always', { src: fat });
Player.config.allow = [ 'fatbox.moe' ];
fail();
assert.strictEqual(p.src, fat);
assert.strictEqual(plays.length, 0);
clearTimeout(Player._errorAdvanceTO);

// off mode: straight to dead, src untouched
p = setup('off');
fail();
assert.strictEqual(p.src, cat);
assert.ok(p.error);
assert.strictEqual(plays.length, 0);
clearTimeout(Player._errorAdvanceTO);

// standalone video: no retry
p = setup('error', { standaloneVideo: true });
fail();
assert.strictEqual(p.src, cat);
assert.ok(p.error);
clearTimeout(Player._errorAdvanceTO);

// stale error: nothing changes
p = setup('error');
const realStale = Player.controls._isStale;
Player.controls._isStale = () => true;
fail();
Player.controls._isStale = realStale;
assert.strictEqual(p.src, cat);
assert.strictEqual(plays.length, 0);
assert.strictEqual(p._mirrorTried, undefined);

// paused state is preserved
p = setup('error');
Player.audio.paused = true;
fail();
assert.strictEqual(plays[0][1].paused, true);

// warning text mentions the rerouter only when it is off
const warn = mode => {
  setup(mode, { src: 'https://example.com/a.mp3', _origSrc: 'https://example.com/a.mp3' });
  Player._failStreak = 2;
  fail();
  clearTimeout(Player._errorAdvanceTO);
  return errors.filter(m => /Several sounds/.test(m))[0];
};
assert.ok(!/Fatbox Rerouter/.test(warn('error')));
assert.ok(/Fatbox Rerouter/.test(warn('off')));

// --- the shared helper the downloads use too ---
setup('error');
const alt = Player.posts.mirrorAlternate;
assert.strictEqual(alt({ src: cat, _origSrc: cat }), fat);
assert.strictEqual(alt({ src: cat, _origSrc: cat, _mirrorTried: true }), null, 'already tried');
assert.strictEqual(alt({ src: cat }), fat, 'a bare URL (an image, a link with no sound)');
Player.config.allow = [ 'catbox.moe' ];
assert.strictEqual(alt({ src: cat, _origSrc: cat }), null, 'not an allowed host');
Player.config.fatboxRerouter = 'always';
Player.config.allow = [ 'fatbox.moe' ];
assert.strictEqual(alt({ src: fat, _origSrc: cat }), null, 'always: catbox not allowed');
// A download found the sound only on the mirror: it plays from there too, unless its link changed meanwhile.
const s1 = { src: cat, _origSrc: cat };
Player.posts.keepMirror(s1, cat, fat);
assert.deepStrictEqual([ s1.src, s1._mirrorTried ], [ fat, true ]);
const s2 = { src: fat, _origSrc: cat };
Player.posts.keepMirror(s2, cat, fat);
assert.strictEqual(s2._mirrorTried, undefined, 'link changed mid-download');

// Host only (an inline sound Expanded Allow Filtered plays though it's filtered): a filter
// on the sound's image or own link doesn't block the retry, a host left out of Allowed Hosts still does.
Player.config.fatboxRerouter = 'error';
Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
Player.config.filters = [ 'md5', cat ];
const filtered = { src: cat, _origSrc: cat, imageMD5: 'md5' };
assert.strictEqual(alt(filtered), null, 'filtered: no retry by default');
assert.strictEqual(alt(filtered, { hostOnly: true }), fat, 'host only: the filters are ignored');
Player.config.allow = [ 'catbox.moe' ];
assert.strictEqual(alt(filtered, { hostOnly: true }), null, 'host only: the host is still checked');
Player.config.filters = [];

// useMirror switches a sound to its mirror and refreshes its row; resetMirror puts it back.
const refreshed = [];
Player.playlist.refreshRow = s => refreshed.push(s);
const s3 = { src: cat, _origSrc: cat };
Player.posts.useMirror(s3, fat);
assert.deepStrictEqual([ s3.src, s3._mirrorTried, refreshed.length ], [ fat, true, 1 ]);
assert.strictEqual(Player.posts.resetMirror(s3), true);
assert.deepStrictEqual([ s3.src, s3._mirrorTried ], [ cat, undefined ], 'reset: back on its own link');
assert.strictEqual(Player.posts.resetMirror(s3), false, 'nothing to reset');
const s4 = { src: fat, _mirrorTried: true };
assert.strictEqual(Player.posts.resetMirror(s4), true);
assert.deepStrictEqual([ s4.src, s4._mirrorTried ], [ fat, undefined ], 'no stored original: the link stays');

console.log('mirror-player tests passed');
