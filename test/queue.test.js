const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
// The real actions, before the stubs below replace Player.play.
const realPlay = Player.actions.play;
const a = { id: 'lib-1', image: 'a.jpg', src: 'a' };
const b = { id: 'lib-2', image: 'b.jpg', src: 'b' };
const c = { id: 'lib-3', image: 'c.jpg', src: 'c' };
const t1 = { id: '1:0', post: '1', image: 't1.jpg', src: 't1' };
const t2 = { id: '2:0', post: '2', image: 't2.jpg', src: 't2' };
const queue = { name: 'favourites', sounds: [ a, b, c ] };

let played;
Player.play = sound => { played = sound; Player.playing = sound; };
Player.audio = { currentTime: 0 };
Player.config.restartSeconds = 3;
Player.sounds = [ t1, t2 ];
const reset = () => { [ a, b, c ].forEach(s => { delete s.disallow; delete s.error; }); played = undefined; };
const go = (from, name, opts) => {
  played = undefined;
  Player.playing = from;
  Player.actions[name](opts);
  return played;
};

// next / previous follow the queue
Player.actions.playFromQueue(queue, a);
assert.strictEqual(Player.queue, queue);
assert.strictEqual(played, a);
assert.strictEqual(go(a, 'next'), b);
assert.strictEqual(go(b, 'previous'), a);

// repeat all wraps, none stops
Player.config.repeat = 'all';
assert.strictEqual(go(c, 'next'), a);
Player.config.repeat = 'none';
assert.strictEqual(go(c, 'next'), undefined);

// blocked and dead entries are skipped
Player.config.repeat = 'all';
b.disallow = {};
assert.strictEqual(go(a, 'next'), c);
reset();
[ a, b, c ].forEach(s => { s.error = true; });
assert.strictEqual(go(a, 'next'), undefined, 'all dead: no loop');
reset();

// a group move is a single move in a queue
assert.strictEqual(go(a, 'next', { group: true }), b);

// the real play() leaves the queue for a thread sound, not for a queue sound
Player.queue = queue;
Player.playing = null;
Player.audio = { src: '', paused: true, dataset: {}, play: () => Promise.resolve(), pause() {}, removeAttribute() {}, load() {}, addEventListener() {}, removeEventListener() {} };
Player.video = { ...Player.audio, loop: false, muted: false, getAttribute: () => null };
Player.controls._audio = Player.audio;
Player.controls.setPlayButtons = () => {};
Player.trigger = () => {};
Player.container = { classList: { add() {}, remove() {} } };
(async () => {
  await realPlay(a, { paused: true });
  assert.strictEqual(Player.queue, queue, 'a queue sound keeps the queue');
  await realPlay(t1, { paused: true });
  assert.strictEqual(Player.queue, null, 'a thread sound clears it');
  Player.queue = queue;
  await realPlay(t2.id, { paused: true });
  assert.strictEqual(Player.queue, null, 'so does a thread id');
  console.log('queue tests passed');
})().catch(e => { console.error(e); process.exit(1); });
