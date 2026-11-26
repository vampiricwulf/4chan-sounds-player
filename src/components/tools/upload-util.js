// Pure helpers for creating and saving sound files: reading an upload host's response,
// choosing what to link, checking sound URLs and making file names safe to save.
// No DOM / GM / Player / ns usage, so this file is require-able and unit-testable under
// plain Node (see test/upload-util.test.js).
const _ = require('../../_');

// File types that run or render as code when opened.
const RISKY_EXTENSIONS = /\.(exe|com|bat|cmd|scr|pif|cpl|msi|msp|hta|html?|xhtml|mht|svg|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|lnk|url|reg|jar|sh|app|dmg|pkg|deb|rpm|apk)$/i;

// A file name that can't be saved as something that runs: posts choose both the name and
// the link, so either can carry the extension. Windows drops trailing dots and spaces
// ("invoice.exe." saves as invoice.exe), so those go first; a risky extension gets .bin.
function safeFileName(name) {
  name = String(name || '').replace(/[. ]+$/, '') || 'download';
  return RISKY_EXTENSIONS.test(name) ? `${name}.bin` : name;
}

// The link (or file id) in an upload host's response, as a string, or null when there
// isn't one. A host that answers 200 with an error body has no link at the expected place.
// (A number is fine, e.g. a file id used with the file URL format.)
function uploadResponseValue(response, host, responseRE) {
  response = response || {};
  const value = host.responsePath
    ? _.get(response.response, host.responsePath)
    : responseRE
      ? (String(response.responseText || '').match(responseRE) || [])[1]
      : response.responseText;
  return value == null || typeof value === 'object' || !String(value).trim() ? null : String(value);
}

// The sound URL for a response value, put into the host's file URL format if it has one.
// A function replacement, so '$&' and the like in the response aren't patterns.
function uploadedSoundURL(host, value) {
  return (host.soundUrl ? host.soundUrl.replace('%s', () => String(value)) : String(value)).trim();
}

// What to link an uploaded URL to, or null to show it as text only. Only http(s)
// addresses are linked (a hostile host could answer with a javascript: URL); scheme-less
// ones, like the file URL formats produce, get https.
function uploadedHref(url) {
  return /^https?:\/\//i.test(url) ? url
    : /^[a-z][a-z0-9+.-]*:/i.test(url) ? null
      : 'https://' + url.replace(/^\/\//, '');
}

// A sound URL given to Create with its protocol stripped, or null if it isn't a valid URL.
// Scheme-less URLs (files.catbox.moe/x.mp3) are the format sound filenames use, so accept
// them. Browsers accept a lot as a URL ("not a url at all" included): require a host with
// a dot and no spaces (spaces in the path are fine).
function bareSoundURL(url) {
  const bare = String(url).replace(/^(https?:)?\/\//, '');
  const host = bare.split(/[/?#]/)[0];
  try {
    return /\s/.test(host) || !host.includes('.') || !new URL('https://' + bare).hostname ? null : bare;
  } catch (err) {
    return null;
  }
}

module.exports = {
  RISKY_EXTENSIONS,
  safeFileName,
  uploadResponseValue,
  uploadedSoundURL,
  uploadedHref,
  bareSoundURL
};
