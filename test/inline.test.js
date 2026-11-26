const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
const inline = Player.inline;
// The earlier cases are about the next-sound logic; the mirror retry has its own cases at the end.
Player.config.fatboxRerouter = 'off';
Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
Player.config.filters = [];

// A media element: counts src assignments (each one reloads the file, and leaves it paused) and plays.
const media = (props = {}) => {
  let src = props.src || '';
  const el = {
    srcSets: 0,
    plays: 0,
    pauses: 0,
    paused: true,
    currentTime: 42,
    readyState: 4,
    error: null,
    dataset: { id: 'a1' },
    listeners: [],
    get src() {
      return src;
    },
    set src(value) {
      el.srcSets++;
      el.paused = true;
      src = value;
    },
    play() {
      el.plays++;
      el.paused = false;
      return Promise.resolve();
    },
    pause() {
      el.pauses++;
      el.paused = true;
    },
    addEventListener(evt) {
      el.listeners.push(evt);
    }
  };
  Object.entries(props).forEach(([ k, v ]) => k !== 'src' && (el[k] = v));
  return el;
};
const button = () => {
  const classes = new Set();
  return { classes, classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
};
const setup = (count, index, repeat, props) => {
  Player.config.expandedRepeat = repeat;
  const sounds = Array.from({ length: count }, (_, i) => ({ src: `https://files.catbox.moe/${i}.mp3`, _origSrc: `https://files.catbox.moe/${i}.mp3` }));
  const audio = media({ src: sounds[index].src, ...props });
  const prev = button();
  const next = button();
  audio._inlinePlayer = {
    sounds,
    index,
    failed: 0,
    master: audio,
    isVideo: false,
    controls: { querySelector: sel => /previous/.test(sel) ? prev : next }
  };
  inline.audio = { a1: audio };
  return { audio, data: audio._inlinePlayer, prev, next };
};

// --- one sound looping: rewound, not reloaded ---
[ [ 'all', 1 ], [ 'one', 0 ] ].forEach(([ repeat, dir ]) => {
  const { audio, data } = setup(1, 0, repeat);
  inline._movePlaying('a1', dir);
  assert.strictEqual(audio.srcSets, 0, `repeat ${repeat}: src not set again`);
  assert.strictEqual(audio.currentTime, 0, `repeat ${repeat}: rewound`);
  assert.strictEqual(audio.plays, 1, `repeat ${repeat}: played`);
  assert.strictEqual(data.index, 0);
});
{
  // Repeat one with several sounds ('ended' moves by 0).
  const { audio, data } = setup(3, 1, 'one');
  inline._movePlaying('a1', 0);
  assert.deepStrictEqual([ audio.srcSets, audio.currentTime, audio.plays, data.index ], [ 0, 0, 1, 1 ], 'repeat one: same sound rewound');
}
{
  const { audio } = setup(1, 0, 'none');
  inline._movePlaying('a1', 1);
  assert.deepStrictEqual([ audio.srcSets, audio.plays, audio.currentTime ], [ 0, 0, 42 ], 'repeat none: stops after the only sound');
}
{
  // After a failed load, setting it again is the retry.
  const { audio } = setup(1, 0, 'all', { error: { code: 4 } });
  inline._movePlaying('a1', 1);
  assert.strictEqual(audio.srcSets, 1, 'a failed sound is loaded again');
}
{
  let cancelled = 0;
  const { audio } = setup(1, 0, 'all', { _pendingReroute: () => cancelled++ });
  inline._movePlaying('a1', 1);
  assert.deepStrictEqual([ audio.srcSets, cancelled ], [ 1, 1 ], 'a pending rerouter swap is cancelled and the sound set again');
}
{
  // A sound webm with the sound leading: the video is lined up too.
  const video = media();
  const { audio } = setup(1, 0, 'all', { _linked: video });
  audio._inlinePlayer.isVideo = true;
  audio._inlinePlayer.video = video;
  inline._movePlaying('a1', 1);
  assert.deepStrictEqual([ audio.srcSets, audio.currentTime, video.currentTime, video.srcSets ], [ 0, 0, 0, 0 ], 'sound webm rewound together');
  assert.ok(video._syncSeekAt !== undefined);
}

// --- several sounds: next / previous ---
const moveFrom = (count, index, repeat, dir) => {
  const { audio, data, prev, next } = setup(count, index, repeat);
  inline._movePlaying('a1', dir);
  return { index: data.index, src: audio.srcSets ? audio.src : null, prev: prev.classes.has('disabled'), next: next.classes.has('disabled'), plays: audio.plays };
};
assert.deepStrictEqual(moveFrom(3, 0, 'all', 1), { index: 1, src: 'https://files.catbox.moe/1.mp3', prev: false, next: false, plays: 1 });
assert.deepStrictEqual(moveFrom(3, 2, 'all', 1), { index: 0, src: 'https://files.catbox.moe/0.mp3', prev: false, next: false, plays: 1 }, 'repeat all wraps forward');
assert.deepStrictEqual(moveFrom(3, 0, 'all', -1), { index: 2, src: 'https://files.catbox.moe/2.mp3', prev: false, next: false, plays: 1 }, 'and back');
assert.deepStrictEqual(moveFrom(3, 2, 'none', 1), { index: 2, src: null, prev: false, next: false, plays: 0 }, 'repeat none stops at the last');
assert.deepStrictEqual(moveFrom(3, 0, 'none', -1), { index: 0, src: null, prev: false, next: false, plays: 0 }, 'and at the first');
assert.deepStrictEqual(moveFrom(3, 0, 'none', 1), { index: 1, src: 'https://files.catbox.moe/1.mp3', prev: false, next: false, plays: 1 });
assert.deepStrictEqual(moveFrom(3, 1, 'none', 1), { index: 2, src: 'https://files.catbox.moe/2.mp3', prev: false, next: true, plays: 1 }, 'next disabled on the last');
assert.deepStrictEqual(moveFrom(3, 1, 'none', -1), { index: 0, src: 'https://files.catbox.moe/0.mp3', prev: true, next: false, plays: 1 }, 'previous disabled on the first');
assert.deepStrictEqual(moveFrom(2, 0, 'all', 1).next, false, 'never disabled with repeat all');

{
  // A sound webm waits for both to load before playing.
  const video = media({ readyState: 1 });
  const { audio } = setup(2, 0, 'all');
  Object.assign(audio._inlinePlayer, { isVideo: true, video });
  inline._movePlaying('a1', 1);
  assert.deepStrictEqual([ audio.plays, audio.pauses, video.pauses ], [ 0, 1, 1 ], 'paused while loading');
  assert.deepStrictEqual([ audio.listeners, video.listeners ], [ [ 'canplaythrough' ], [ 'canplaythrough' ] ]);
  assert.ok(video._linked === audio && audio._linked === video, 'linked again');
}

inline.audio = {};
inline._movePlaying('missing', 1);

// --- previous restarts a sound a few seconds in ---
{
  const { audio, data } = setup(3, 1, 'all');
  audio.currentTime = 10;
  inline.previous('a1');
  assert.deepStrictEqual([ data.index, audio.currentTime, audio.srcSets ], [ 1, 0, 0 ], 'restarted');
  inline.previous('a1');
  assert.strictEqual(data.index, 0, 'then the previous sound');
}

// --- _tryNextAfterError: try each of the post's sounds once ---
{
  const { audio, data } = setup(3, 0, 'all');
  const tries = [];
  for (let i = 0; i < 4; i++) {
    tries.push(inline._tryNextAfterError(audio));
  }
  assert.deepStrictEqual(tries, [ true, true, false, false ], 'gives up after every sound failed');
  assert.strictEqual(data.index, 2);
}
{
  const { audio } = setup(1, 0, 'all');
  assert.strictEqual(inline._tryNextAfterError(audio), false, 'a single sound');
}
{
  const { audio, data } = setup(3, 1, 'none');
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.strictEqual(data.index, 2);
  assert.strictEqual(inline._tryNextAfterError(audio), false, 'repeat none: nothing after the last');
  assert.strictEqual(data.index, 2);
}
{
  const { audio, data } = setup(3, 2, 'all');
  assert.strictEqual(inline._tryNextAfterError(audio), true, 'repeat all: wraps');
  assert.strictEqual(data.index, 0);
}
assert.strictEqual(inline._tryNextAfterError(media()), false, 'no inline player');

// --- _tryNextAfterError: retry a catbox sound on the fatbox mirror first ---
{
  Player.config.fatboxRerouter = 'error';
  const cat = 'https://files.catbox.moe/0.mp3';
  const fat = 'https://files.fatbox.moe/0.mp3';
  const { audio, data } = setup(1, 0, 'all', { paused: false });
  let cancelled = 0;
  audio._pendingReroute = () => cancelled++;
  assert.strictEqual(inline._tryNextAfterError(audio), true, 'first error retries on the mirror');
  assert.deepStrictEqual([ audio.src, data.sounds[0].src, data.sounds[0]._mirrorTried, audio.plays, cancelled, data.failed ], [ fat, fat, true, 1, 1, 0 ], 'playing: plays on');
  assert.strictEqual(inline._tryNextAfterError(audio), false, 'a second error on a single sound gives up');
  // Both failed: the sound is back on its own link for the next try (expanding it again);
  // the element isn't reloaded, which would only fail into a new retry.
  assert.deepStrictEqual([ audio.src, data.sounds[0].src, data.sounds[0]._mirrorTried, audio.srcSets ], [ fat, cat, undefined, 1 ]);
}
{
  // Not playing (Expand All Images' autoplay: false, or a video waiting for both to load):
  // the mirror is loaded but not started.
  const { audio, data } = setup(1, 0, 'all');
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.deepStrictEqual([ audio.src, data.sounds[0].src, audio.plays ], [ 'https://files.fatbox.moe/0.mp3', 'https://files.fatbox.moe/0.mp3', 0 ], 'paused: not started');
}
{
  // The mirror isn't in Allowed Hosts: no retry.
  Player.config.allow = [ 'catbox.moe' ];
  const { audio, data } = setup(1, 0, 'all', { paused: false });
  assert.strictEqual(inline._tryNextAfterError(audio), false);
  assert.deepStrictEqual([ audio.srcSets, data.sounds[0].src, data.sounds[0]._mirrorTried ], [ 0, 'https://files.catbox.moe/0.mp3', undefined ], 'blocked mirror: no retry');
  Player.config.allow = [ 'catbox.moe', 'fatbox.moe' ];
}
{
  const { audio, data } = setup(3, 0, 'all');
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.strictEqual(data.index, 0, 'mirror retry stays on the sound');
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.strictEqual(data.index, 1, 'the next error moves on');
}
{
  // Master Source: Video, already playing: the swap leaves the audio paused and playing the
  // video again does nothing, so the audio is brought in line with the video once it can play.
  const video = media({ paused: false });
  const { audio, data } = setup(1, 0, 'all');
  Object.assign(data, { master: video, video, isVideo: true });
  audio._linked = video;
  video._linked = audio;
  const handlers = {};
  audio.addEventListener = (evt, fn, opts) => (handlers[evt] = [ fn, opts ]);
  const synced = [];
  const realSync = Player.controls.sync;
  Player.controls.sync = from => synced.push(from);
  try {
    assert.strictEqual(inline._tryNextAfterError(audio), true);
    assert.strictEqual(audio.src, 'https://files.fatbox.moe/0.mp3');
    assert.ok(handlers.canplay && handlers.canplay[1].once, 'waits for the mirror once');
    handlers.canplay[0]();
    assert.deepStrictEqual(synced, [ video ], 'video master: the audio is synced to it');
  } finally {
    Player.controls.sync = realSync;
  }
}
{
  // A filtered sound that Expanded Allow Filtered plays inline still gets its mirror retry.
  Player.config.filters = [ 'https://files.catbox.moe/0.mp3' ];
  const { audio, data } = setup(1, 0, 'all', { paused: false });
  data.sounds[0].disallow = { sound: 'files.catbox.moe/0.mp3' };
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.strictEqual(audio.src, 'https://files.fatbox.moe/0.mp3', 'filtered: retried on the mirror');
  Player.config.filters = [];
}
{
  Player.config.fatboxRerouter = 'off';
  const { audio, data } = setup(3, 0, 'all');
  assert.strictEqual(inline._tryNextAfterError(audio), true);
  assert.deepStrictEqual([ data.index, data.sounds[0].src, data.sounds[0]._mirrorTried ], [ 1, 'https://files.catbox.moe/0.mp3', undefined ], 'off: straight to the next sound');
}

console.log('inline: all assertions passed');
