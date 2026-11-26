const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();

// --- compareIds ---
const sorted = ids => ids.slice().sort(Player.compareIds);
assert.deepStrictEqual(sorted([ '20:0', '3:1', '3:0', '100:0' ]), [ '3:0', '3:1', '20:0', '100:0' ], 'posts by number, then sound');
assert.deepStrictEqual(sorted([ '5:10', '5:2', '5:9' ]), [ '5:2', '5:9', '5:10' ], 'sound index numeric');
assert.deepStrictEqual(sorted([ 'local10:0', '7:0', 'local2:0', 'local2:1', '1:0' ]), [ '1:0', '7:0', 'local2:0', 'local2:1', 'local10:0' ], 'local files after posts, in the order added');
assert.strictEqual(Player.compareIds('3:0', '3:0'), 0);
assert.ok(Player.compareIds('local1:0', '999:0') > 0);
assert.ok(Player.compareIds('999:0', 'local1:0') < 0);

// --- playlist.add: where a new sound goes ---
Player.container = null;
Player.config.shuffle = false;
const ids = () => Player.sounds.map(s => s.id);
const add = id => Player.playlist.add({ id, post: id.split(':')[0] });
Player.sounds = [];
[ '2:0', '5:0', '9:0' ].forEach(add);
assert.deepStrictEqual(ids(), [ '2:0', '5:0', '9:0' ], 'in thread order: appended');
add('5:1');
assert.deepStrictEqual(ids(), [ '2:0', '5:0', '5:1', '9:0' ], 'a sound one after another of the same post');
add('1:0');
assert.deepStrictEqual(ids(), [ '1:0', '2:0', '5:0', '5:1', '9:0' ], 'before everything');
add('local1:0');
add('6:0');
assert.deepStrictEqual(ids(), [ '1:0', '2:0', '5:0', '5:1', '6:0', '9:0', 'local1:0' ], 'local files stay last');
add('5:0');
assert.strictEqual(ids().length, 7, 'a duplicate is not added');
Player.config.shuffle = true;
const random = Math.random;
try {
  Math.random = () => 0.999999;
  add('3:0');
  assert.strictEqual(ids()[ids().length - 1], '3:0', 'shuffle can pick the last slot');
  Math.random = () => 0;
  add('4:0');
  assert.strictEqual(ids()[0], '4:0', 'and the first');
} finally {
  Math.random = random;
  Player.config.shuffle = false;
}

console.log('playback-order (compareIds, add): all assertions passed');

// --- _movePlaying: which sound next / previous plays ---
let played;
Player.play = (sound, opts) => played = [ sound && sound.id, opts ];
const s = (id, props) => ({ id, post: id.split(':')[0], ...props });
const move = (playing, dir, opts, repeat = 'all') => {
  played = undefined;
  Player.config.repeat = repeat;
  Player.playing = playing === null ? null : Player.sounds.find(x => x.id === playing);
  Player.actions._movePlaying(dir, opts);
  return played && played[0];
};

Player.sounds = [];
assert.strictEqual(move(null, 1), undefined, 'empty playlist');

Player.sounds = [ s('1:0'), s('1:1'), s('2:0'), s('3:0'), s('3:1'), s('3:2') ];
assert.strictEqual(move(null, 1), '1:0', 'nothing playing: the first');
assert.strictEqual(move('2:0', 1), '3:0');
assert.strictEqual(move('2:0', -1), '1:1');
// Repeat all wraps; repeat none stops at the ends.
assert.strictEqual(move('3:2', 1, {}, 'all'), '1:0');
assert.strictEqual(move('1:0', -1, {}, 'all'), '3:2');
assert.strictEqual(move('3:2', 1, {}, 'none'), undefined);
assert.strictEqual(move('1:0', -1, {}, 'none'), undefined);
assert.strictEqual(move('2:0', 1, {}, 'none'), '3:0');
// Repeat one replays the same sound, unless forced (the buttons and hotkeys).
assert.strictEqual(move('2:0', 1, {}, 'one'), '2:0');
assert.strictEqual(move('2:0', 1, { force: true }, 'one'), '3:0');
assert.strictEqual(move('3:2', 1, { force: true }, 'one'), undefined, 'forced with repeat one doesn\'t wrap');
assert.deepStrictEqual((move('2:0', 1, { paused: true }), played), [ '3:0', { paused: true } ], 'paused passed on');

// Groups: a post's sounds together.
assert.strictEqual(move('1:0', 1, { group: true }), '2:0', 'next post');
assert.strictEqual(move('3:1', -1, { group: true }), '2:0', 'previous post');
assert.strictEqual(move('2:0', -1, { group: true }), '1:0', 'back lands on the first of the previous post');
assert.strictEqual(move('3:2', 1, { group: true }), '1:0', 'wraps to the first post');
assert.strictEqual(move('1:1', -1, { group: true }), '3:0', 'wraps back to the first of the last post');
assert.strictEqual(move('3:0', 1, { group: true }, 'none'), undefined, 'no post after the last');

// Dead sounds and ones being removed are skipped.
Player.sounds = [ s('1:0'), s('2:0', { error: true }), s('3:0', { _removing: true }), s('4:0'), s('5:0', { error: true }) ];
assert.strictEqual(move('1:0', 1), '4:0');
assert.strictEqual(move('4:0', -1), '1:0');
assert.strictEqual(move('4:0', 1), '1:0', 'skips a dead last sound and wraps');
assert.strictEqual(move('4:0', 1, {}, 'none'), undefined, 'only dead sounds after it');
Player.sounds = [ s('6:0'), s('6:1', { error: true }), s('6:2') ];
assert.strictEqual(move('6:2', -1, { group: true }), '6:2', 'a single post: the search comes back round to the playing sound');
Player.sounds = [ s('1:0', { error: true }), s('1:1'), s('2:0') ];
assert.strictEqual(move('2:0', -1, { group: true }), '1:1', 'back to a post\'s first sound that loads');
// Everything else dead: don't replay the dead current (an endless error loop).
Player.sounds = [ s('1:0', { error: true }), s('2:0', { error: true }) ];
assert.strictEqual(move('1:0', 1), undefined);
assert.strictEqual(move('1:0', 1, {}, 'one'), undefined, 'repeat one on a dead sound');

console.log('playback-order (_movePlaying): all assertions passed');
