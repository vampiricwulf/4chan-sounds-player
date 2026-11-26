const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
const cat = 'https://files.catbox.moe/a.mp3';
const fat = 'https://files.fatbox.moe/a.mp3';

let plays, errors;
// Fresh state per case: a fake audio element, recorders for the collaborators.
const setup = (mode, props = {}) => {
  plays = [];
  errors = [];
  Player.config.fatboxRerouter = mode;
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

// the mirror failing too runs the normal dead path
fail();
assert.ok(p.error);
assert.strictEqual(Player._failStreak, 1);
assert.strictEqual(plays.length, 1);
assert.strictEqual(errors.length, 1);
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

console.log('mirror-player tests passed');
