const assert = require('assert');
const u = require('../src/components/tools/upload-util');

// uploadResponseValue: text responses
const text = responseText => ({ responseText });
assert.strictEqual(u.uploadResponseValue(text('https://files.catbox.moe/a.mp3\n'), {}), 'https://files.catbox.moe/a.mp3\n', 'plain text as is');
assert.strictEqual(u.uploadResponseValue(text(''), {}), null, 'empty body');
assert.strictEqual(u.uploadResponseValue(text('   '), {}), null, 'whitespace body');
assert.strictEqual(u.uploadResponseValue(text(null), {}), null, 'null body');
assert.strictEqual(u.uploadResponseValue(null, {}), null, 'no response');
const re = /"url":"([^"]+)"/;
assert.strictEqual(u.uploadResponseValue(text('{"url":"https://x.moe/a.mp3"}'), {}, re), 'https://x.moe/a.mp3', 'response match capture');
assert.strictEqual(u.uploadResponseValue(text('<h1>Error</h1>'), {}, re), null, 'a 200 error body has no match');
assert.strictEqual(u.uploadResponseValue(text(null), {}, re), null, 'null body with a response match');

// uploadResponseValue: JSON responses
const json = response => ({ response });
const pathHost = { responsePath: 'files.0.url' };
assert.strictEqual(u.uploadResponseValue(json({ files: [ { url: 'https://x.moe/a.mp3' } ] }), pathHost), 'https://x.moe/a.mp3');
assert.strictEqual(u.uploadResponseValue(json({ success: false, error: 'nope' }), pathHost), null, 'a 200 error body');
assert.strictEqual(u.uploadResponseValue(json(null), pathHost), null, 'null JSON');
assert.strictEqual(u.uploadResponseValue(json({ files: [ { url: { nested: 1 } } ] }), pathHost), null, 'an object is not a link');
assert.strictEqual(u.uploadResponseValue(json({ id: 123 }), { responsePath: 'id' }), '123', 'a number id is fine');

// uploadedSoundURL
assert.strictEqual(u.uploadedSoundURL({}, ' https://x.moe/a.mp3\n'), 'https://x.moe/a.mp3', 'trimmed');
assert.strictEqual(u.uploadedSoundURL({ soundUrl: 'https://x.moe/%s' }, 'abc.mp3'), 'https://x.moe/abc.mp3', 'file URL format');
assert.strictEqual(u.uploadedSoundURL({ soundUrl: 'x.moe/%s' }, '$&$`.mp3'), 'x.moe/$&$`.mp3', 'replacement patterns are literal');
assert.strictEqual(u.uploadedSoundURL({ soundUrl: 'x.moe/%s' }, 7), 'x.moe/7', 'number id');

// uploadedHref
assert.strictEqual(u.uploadedHref('https://x.moe/a.mp3'), 'https://x.moe/a.mp3');
assert.strictEqual(u.uploadedHref('HTTP://x.moe/a.mp3'), 'HTTP://x.moe/a.mp3', 'scheme case-insensitive');
assert.strictEqual(u.uploadedHref('x.moe/a.mp3'), 'https://x.moe/a.mp3', 'scheme-less gets https');
assert.strictEqual(u.uploadedHref('//x.moe/a.mp3'), 'https://x.moe/a.mp3', 'protocol-relative gets https');
assert.strictEqual(u.uploadedHref('javascript:alert(1)'), null, 'no javascript: link');
assert.strictEqual(u.uploadedHref('JavaScript:alert(1)'), null, 'no javascript: link, any case');
assert.strictEqual(u.uploadedHref('data:text/html,<script>'), null, 'no data: link');

// bareSoundURL
assert.strictEqual(u.bareSoundURL('https://files.catbox.moe/a.mp3'), 'files.catbox.moe/a.mp3');
assert.strictEqual(u.bareSoundURL('//files.catbox.moe/a.mp3'), 'files.catbox.moe/a.mp3');
assert.strictEqual(u.bareSoundURL('files.catbox.moe/a b.mp3'), 'files.catbox.moe/a b.mp3', 'spaces in the path are fine');
assert.strictEqual(u.bareSoundURL('not a url at all'), null, 'spaces in the host');
assert.strictEqual(u.bareSoundURL('localhost/a.mp3'), null, 'no dot in the host');
assert.strictEqual(u.bareSoundURL('javascript:alert(1)'), null, 'not a host');
assert.strictEqual(u.bareSoundURL('exa%mple.com/a.mp3'), null, 'an invalid host');

// safeFileName
assert.strictEqual(u.safeFileName('c.mp3'), 'c.mp3');
assert.strictEqual(u.safeFileName('a.exe.'), 'a.exe.bin', 'trailing dot dropped before the check');
assert.strictEqual(u.safeFileName('a.exe . '), 'a.exe.bin', 'trailing dots and spaces');
assert.strictEqual(u.safeFileName('b.svg'), 'b.svg.bin');
assert.strictEqual(u.safeFileName('B.HTML'), 'B.HTML.bin', 'case-insensitive');
assert.strictEqual(u.safeFileName('setup.exe.mp3'), 'setup.exe.mp3', 'only the last extension counts');
assert.strictEqual(u.safeFileName(''), 'download');
assert.strictEqual(u.safeFileName('...'), 'download');
assert.strictEqual(u.safeFileName(null), 'download');

console.log('upload-util: all assertions passed');
