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

// the next sound preloaded follows the queue, and skips a blocked one
Player.queue = queue;
Player.playing = a;
assert.strictEqual(Player.playlist._nextToPreload(), b);
b.disallow = {};
assert.strictEqual(Player.playlist._nextToPreload(), null, 'blocked next not preloaded');
reset();
Player.queue = null;
Player.playing = t1;
assert.strictEqual(Player.playlist._nextToPreload(), t2, 'thread order without a queue');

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
  // resuming with no argument keeps the queue while a queue sound is current
  Player.queue = queue;
  await realPlay(a, { paused: true });
  await realPlay(undefined, { paused: true });
  assert.strictEqual(Player.queue, queue, 'resuming a queue sound keeps the queue');
  // stop() leaves the queue, so a later no-argument play starts the thread
  Player.actions.stop();
  assert.strictEqual(Player.queue, null, 'stop clears the queue');
  Player.queue = queue;
  Player.playing = null;
  await realPlay(undefined, { paused: true });
  assert.strictEqual(Player.playing, t1, 'no argument starts the first thread sound');
  assert.strictEqual(Player.queue, null, 'and leaves the queue');
  // a thread sound in the queue (a saved list adopted around it) keeps it, passed in or retried after an error
  const adopted = { name: 'recent', sounds: [ a, t1, c ] };
  Player.queue = adopted;
  await realPlay(t1, { paused: true });
  assert.strictEqual(Player.queue, adopted, 'a thread sound in the queue keeps it');
  Player.audio.error = {};
  await realPlay(undefined, { paused: true });
  assert.strictEqual(Player.queue, adopted, 'retrying it after an error keeps it too');
  delete Player.audio.error;
  Player.queue = null;

  // shuffle toggled while a saved list plays reorders the queue, playing sound first, and back
  const listQueue = { name: 'favourites', sounds: [ a, b, c ] };
  Player.queue = listQueue;
  Player.playing = b;
  Player.config.shuffle = true;
  for (let n = 0; n < 10; n++) {
    Player.playlist._handleShuffle();
    assert.strictEqual(listQueue.sounds[0], b, 'the playing sound leads the shuffled queue');
    assert.deepStrictEqual(listQueue.sounds.map(s => s.id).sort(), [ a, b, c ].map(s => s.id));
  }
  Player.config.shuffle = false;
  Player.playlist._handleShuffle();
  assert.deepStrictEqual(listQueue.sounds, [ a, b, c ], 'unshuffling restores the list order');
  Player.queue = null;
  console.log('queue tests passed');
})().catch(e => { console.error(e); process.exit(1); });
