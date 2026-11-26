const assert = require('assert');
const { loadPlayer } = require('./support/env');

// --- _.get / _.set ---
assert.strictEqual(_.get({ a: { b: 1 } }, 'a.b'), 1);
assert.strictEqual(_.get({ a: { b: 1 } }, 'a.c', 'd'), 'd', 'missing: the default');
assert.strictEqual(_.get({ a: 5 }, 'a.b', 'd'), 'd', 'a primitive parent: the default, no throw');
assert.strictEqual(_.get({ a: null }, 'a.b', 'd'), 'd', 'a null parent');
assert.strictEqual(_.get({ a: { b: undefined } }, 'a.b', 'd'), undefined, 'present but undefined is not missing');
assert.strictEqual(_.get({ a: { b: 0 } }, 'a.b', 'd'), 0, 'falsy values are kept');
const root = { x: 1 };
assert.strictEqual(_.get(root, ''), root, 'empty path: the object');
assert.strictEqual(_.get(root, null, 'd'), 'd', 'non-string path');
assert.deepStrictEqual(_.set({}, 'a.b.c', 1), { a: { b: { c: 1 } } }, 'creates the parents');
assert.deepStrictEqual(_.set({ a: { keep: 1 } }, 'a.b', 2), { a: { keep: 1, b: 2 } });

// --- _.isEqual ---
assert.ok(_.isEqual({ a: [ 1, { b: 2 } ] }, { a: [ 1, { b: 2 } ] }), 'deep');
assert.ok(!_.isEqual({ a: [ 1, { b: 2 } ] }, { a: [ 1, { b: 3 } ] }));
assert.ok(!_.isEqual([], {}), 'an array is not an object');
assert.ok(!_.isEqual({}, []));
assert.ok(!_.isEqual([ 1, 2 ], [ 1 ]));
assert.ok(!_.isEqual({ a: 1 }, { a: 1, b: 2 }));
assert.ok(!_.isEqual({ a: undefined }, { b: undefined }), 'same key count, different keys');
assert.ok(!_.isEqual(1, '1'));
assert.ok(_.isEqual(1, '1', false), 'loose');
assert.ok(!_.isEqual(null, undefined));
assert.ok(!_.isEqual(null, {}));

// --- _.clone ---
const original = { a: [ 1, { b: 2 } ] };
const copy = _.clone(original);
copy.a[1].b = 3;
assert.strictEqual(original.a[1].b, 2, 'a deep copy');
assert.strictEqual(_.clone('x'), 'x');
assert.strictEqual(_.clone(null), null);

// --- _.toDuration ---
assert.strictEqual(_.toDuration(0), '0:00');
assert.strictEqual(_.toDuration(5.9), '0:05', 'floored');
assert.strictEqual(_.toDuration(65), '1:05');
assert.strictEqual(_.toDuration(600), '10:00');
assert.strictEqual(_.toDuration(3661), '1:01:01', 'minutes padded with hours');
assert.strictEqual(_.toDuration(Infinity), '0:00', 'a live stream');
assert.strictEqual(_.toDuration(NaN), '0:00', 'no metadata yet');

// --- _.timeAgo (Date.now pinned) ---
const realNow = Date.now;
const now = 1700000000;
Date.now = () => now * 1000;
try {
  const day = 24 * 60 * 60;
  assert.strictEqual(_.timeAgo(now), '0 seconds ago');
  assert.strictEqual(_.timeAgo(now + 100), '0 seconds ago', 'in the future');
  assert.strictEqual(_.timeAgo(now - 1), '1 second ago');
  assert.strictEqual(_.timeAgo(now - 120), '2 minutes ago');
  assert.strictEqual(_.timeAgo(now - 3600), '1 hour ago');
  assert.strictEqual(_.timeAgo(now - 3 * day), '3 days ago');
  assert.strictEqual(_.timeAgo(now - 7 * day), '1 week ago');
  assert.strictEqual(_.timeAgo(now - 10 * day), '1 week ago', '7-13 days are a week, not the leftover days');
  assert.strictEqual(_.timeAgo(now - 15 * day), '2 weeks ago');
} finally {
  Date.now = realNow;
}

// --- _.cssLength ---
assert.strictEqual(_.cssLength('250'), '250px');
assert.strictEqual(_.cssLength(250), '250px');
assert.strictEqual(_.cssLength(' 12.5 '), '12.5px');
assert.strictEqual(_.cssLength('50%'), '50%');
assert.strictEqual(_.cssLength('calc(100vh - 10px)'), 'calc(100vh - 10px)');
assert.strictEqual(_.cssLength(''), '');

console.log('helpers (_): all assertions passed');

// --- position.move / resize: the player is kept inside the window ---
const Player = loadPlayer();
global.document = { documentElement: { clientWidth: 1000, clientHeight: 800 } };
Player.container = {
  style: {},
  offsetLeft: 100,
  offsetTop: 50,
  getBoundingClientRect: () => ({ width: 200, height: 100 })
};
Player.position.getHeaderOffset = () => ({ top: 20, bottom: 10 });
Player.position.scheduleFit = () => {};
Player.controls.preventWrapping = () => {};
Player.playlist.setImageHeight = () => {};
Player.config.limitPostWidths = false;
Player.config.viewStyle = 'playlist';
const at = () => [ Player.container.style.left, Player.container.style.top ];

Player.position.move(300, 200);
assert.deepStrictEqual(at(), [ '300px', '200px' ], 'inside the window');
Player.position.move(-50, -50);
assert.deepStrictEqual(at(), [ '0px', '20px' ], 'not above the header or past the left');
Player.position.move(5000, 5000);
assert.deepStrictEqual(at(), [ '800px', '690px' ], 'not past the right or the bottom (less its offset)');
Player.position.move(5000, 5000, true);
assert.deepStrictEqual(at(), [ '5000px', '5000px' ], 'allowOffscreen');
Player.position.move(-50, -50, true);
assert.deepStrictEqual(at(), [ '0px', '20px' ], 'allowOffscreen still keeps the top-left');

const size = () => [ Player.container.style.width, Player.container.style.height ];
Player.position.resize(300, 200);
assert.deepStrictEqual(size(), [ '300px', '200px' ]);
Player.position.resize(5000, 5000);
assert.deepStrictEqual(size(), [ '900px', '740px' ], 'ends at the window edge from where it is');
Player.position.resize(5000, 5000, true);
assert.deepStrictEqual(size(), [ '1000px', '770px' ], 'allowOffscreen: no larger than the window');
Player.config.viewStyle = 'fullscreen';
Player.position.resize(10, 10);
assert.deepStrictEqual(size(), [ '1000px', '770px' ], 'not in fullscreen');

console.log('helpers (position): all assertions passed');
