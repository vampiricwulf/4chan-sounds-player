const assert = require('assert');
const { loadPlayer } = require('./support/env');

const Player = loadPlayer();
const hotkeys = Player.hotkeys;

// --- parseKey / stringifyKey ---
assert.deepStrictEqual(hotkeys.parseKey('a'), { key: 'a' });
assert.deepStrictEqual(hotkeys.parseKey(''), { key: '' }, 'unbound');
assert.deepStrictEqual(hotkeys.parseKey('space'), { key: ' ' }, 'named key mapped back');
assert.deepStrictEqual(hotkeys.parseKey('left'), { key: 'arrowleft' });
// The key itself can be '+', so the string isn't just split on '+'.
assert.deepStrictEqual(hotkeys.parseKey('Shift++'), { key: '+', shiftKey: true });
assert.deepStrictEqual(hotkeys.parseKey('+'), { key: '+' });
assert.deepStrictEqual(hotkeys.parseKey('Ctrl+Alt+Shift+Meta+up'),
  { key: 'arrowup', ctrlKey: true, altKey: true, shiftKey: true, metaKey: true });

assert.strictEqual(hotkeys.stringifyKey({ key: ' ' }), 'space');
assert.strictEqual(hotkeys.stringifyKey({ key: 'ArrowLeft', shiftKey: true }), 'Shift+left', 'event keys are lowercased');
assert.strictEqual(hotkeys.stringifyKey({ key: 'x', metaKey: true, ctrlKey: true, altKey: true }), 'Ctrl+Alt+Meta+x', 'modifiers in a fixed order');
assert.strictEqual(hotkeys.stringifyKey(null), '');
assert.strictEqual(hotkeys.stringifyKey({}), '');

// A key event, stringified for the settings field and parsed back, is the binding it matches.
[
  { key: ' ' },
  { key: '+', shiftKey: true },
  { key: 'ArrowRight', ctrlKey: true, metaKey: true },
  { key: 'ArrowDown', altKey: true },
  { key: 'H', shiftKey: true }
].forEach(evt => {
  const parsed = hotkeys.parseKey(hotkeys.stringifyKey(evt));
  assert.strictEqual(parsed.key, evt.key.toLowerCase(), `round trip key: ${evt.key}`);
  [ 'ctrlKey', 'altKey', 'shiftKey', 'metaKey' ].forEach(mod => assert.strictEqual(!!parsed[mod], !!evt[mod], `round trip ${mod}: ${evt.key}`));
});

// --- handle: matching a keydown against the bindings ---
hotkeys.initialize();
global.document = {
  getElementById: () => null,
  documentElement: { classList: { contains: () => false } }
};
const calls = [];
Player.togglePlay = () => calls.push('togglePlay');
Player.previous = opts => calls.push([ 'previous', opts ]);
Player.actions.volumeUp = () => calls.push('volumeUp');
Player.display.toggleFullScreen = () => calls.push('fullscreen');
Player.theme.handleSwitch = e => calls.push([ 'switch', e._binding.themeName ]);
Player.isHidden = false;
Player.sounds = [ {} ];
Player.config.hotkeys = 'open';
Player.config.hotkey_bindings = {
  playPause: { key: ' ' },
  previous: { key: 'arrowleft' },
  previousGroup: { key: 'arrowleft', shiftKey: true },
  volumeUp: { key: 'arrowup', shiftKey: true },
  toggleFullscreen: { key: 'f' },
  switchTheme: [ { key: '1', themeName: 'One' }, { key: '2', themeName: 'Two' } ],
  shuffle: { key: null },
  next: 'corrupt'
};
const target = (nodeName = 'BODY', className = '') => ({
  nodeName,
  isContentEditable: false,
  getAttribute: () => null,
  classList: { contains: c => c === className }
});
const press = (key, props = {}) => {
  calls.length = 0;
  const e = { key, target: target(), defaultPrevented: false, prevented: false, ...props };
  e.preventDefault = () => e.prevented = true;
  hotkeys.handle(e);
  return e;
};

assert.ok(press(' ').prevented, 'a match prevents the default');
assert.deepStrictEqual(calls, [ 'togglePlay' ]);
press(' ', { repeat: true });
assert.deepStrictEqual(calls, [], 'ignoreRepeat bindings skip held keys');
press('ArrowUp', { shiftKey: true, repeat: true });
assert.deepStrictEqual(calls, [ 'volumeUp' ], 'others repeat');
press('ArrowUp');
assert.deepStrictEqual(calls, [], 'modifiers must match: no Shift');
press('ArrowLeft');
assert.deepStrictEqual(calls, [ [ 'previous', { force: true } ] ]);
press('ArrowLeft', { shiftKey: true });
assert.deepStrictEqual(calls, [ [ 'previous', { force: true, group: true } ] ], 'Shift picks the group binding only');
press('ArrowLeft', { altKey: true });
assert.deepStrictEqual(calls, [], 'unbound Alt combos (browser back) pass through');
press('ArrowLeft', { ctrlKey: true });
assert.deepStrictEqual(calls, [], 'an extra Ctrl is not a match');
press('2');
assert.deepStrictEqual(calls, [ [ 'switch', 'Two' ] ], 'a binding in a list');
assert.ok(!press(' ', { defaultPrevented: true }).prevented, 'a key another handler used');
assert.deepStrictEqual(calls, []);
press(undefined);
assert.deepStrictEqual(calls, [], 'no key (autofill)');

// Typing in a field.
[ 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON' ].forEach(nodeName => {
  assert.ok(!press(' ', { target: target(nodeName) }).prevented, `not in a ${nodeName}`);
  assert.deepStrictEqual(calls, []);
});
press(' ', { target: { ...target('DIV'), isContentEditable: true } });
assert.deepStrictEqual(calls, [], 'not in a contenteditable');
press(' ', { target: { ...target('DIV'), getAttribute: n => n === 'role' ? 'button' : null } });
assert.deepStrictEqual(calls, [], 'not on a role=button');
press(' ', { target: { ...target('VIDEO'), controls: true } });
assert.deepStrictEqual(calls, [], 'not on a video with its own controls');
press(' ', { target: { ...target('VIDEO'), controls: false } });
assert.deepStrictEqual(calls, [ 'togglePlay' ], 'a video without controls');
// allowFocusedInput is only for the playlist search box.
press('f', { target: target('INPUT', 'fcsp-playlist-search') });
assert.deepStrictEqual(calls, [ 'fullscreen' ], 'allowFocusedInput in the playlist search');
press('f', { target: target('INPUT', 'fcsp-other') });
assert.deepStrictEqual(calls, [], 'allowFocusedInput elsewhere');
press(' ', { target: target('INPUT', 'fcsp-playlist-search') });
assert.deepStrictEqual(calls, [], 'other bindings in the playlist search');

// Hidden player, and 4chan X's gallery.
Player.isHidden = true;
press(' ');
assert.deepStrictEqual(calls, [], 'hidden, enabled only while open');
Player.config.hotkeys = 'always';
press(' ');
assert.deepStrictEqual(calls, [ 'togglePlay' ], 'hidden, always enabled');
Player.sounds = [];
press(' ');
assert.deepStrictEqual(calls, [], 'hidden with nothing to play');
Player.playing = { id: 'lib-0' };
press(' ');
assert.deepStrictEqual(calls, [ 'togglePlay' ], 'hidden, no thread sounds, a saved sound playing');
Player.playing = null;
Player.isHidden = false;
global.document.getElementById = id => id === 'a-gallery' ? {} : null;
press(' ');
assert.deepStrictEqual(calls, [], '4chan X gallery open');
global.document.getElementById = () => null;
global.document.documentElement.classList.contains = c => c === 'gallery-open';
press(' ');
assert.deepStrictEqual(calls, [], 'gallery-open class');

// --- setMediaMetadata: a saved sound names where it came from, not the page ---
// Newer Node has a read-only global navigator, so it's redefined rather than assigned.
Object.defineProperty(global, 'navigator', { value: { mediaSession: {} }, configurable: true, writable: true });
global.MediaMetadata = function (data) { Object.assign(this, data); };
const realAudio = Player.audio;
const realSetPosition = hotkeys.setMediaPosition;
Player.audio = { paused: false };
hotkeys.setMediaPosition = () => {};
global.document.title = 'Page title';
Player.isVideo = true;
Player.playing = { id: 's1', title: 'Thread sound', thumb: 't' };
hotkeys.setMediaMetadata();
assert.strictEqual(navigator.mediaSession.metadata.artist, '/a/ - 1', 'a thread sound names the page');
assert.strictEqual(navigator.mediaSession.metadata.album, 'Page title');
Player.playing = { id: 'lib-0', title: 'Saved', thumb: 't', library: { board: 'wsg', thread: '42', post: '43', site: '' } };
hotkeys.setMediaMetadata();
assert.strictEqual(navigator.mediaSession.metadata.artist, '/wsg/ - 42', 'a saved sound names its own board and thread');
assert.notStrictEqual(navigator.mediaSession.metadata.album, 'Page title', 'not the page it is played on');
Player.playing = { id: 'lib-1', title: 'Saved', thumb: 't', library: { board: 'wsg', thread: '', post: '', site: '' } };
hotkeys.setMediaMetadata();
assert.strictEqual(navigator.mediaSession.metadata.artist, '/wsg/ - Favourites', 'no thread saved');
Player.playing = { id: 'lib-2', title: 'Saved', thumb: 't', library: { board: '', thread: '', post: '', site: '' } };
hotkeys.setMediaMetadata();
assert.strictEqual(navigator.mediaSession.metadata.artist, 'Favourites', 'no board saved');
Player.playing = { id: 'lib-3', title: 'Saved', thumb: 't', tags: { artist: 'Tagged', album: 'Album' }, library: { board: 'wsg', thread: '42' } };
hotkeys.setMediaMetadata();
assert.strictEqual(navigator.mediaSession.metadata.artist, 'Tagged', 'tags still win');
assert.strictEqual(navigator.mediaSession.metadata.album, 'Album');
Player.playing = null;
Player.audio = realAudio;
hotkeys.setMediaPosition = realSetPosition;
Player.isVideo = false;

console.log('hotkeys: all assertions passed');
