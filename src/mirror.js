// Pure helpers for the catbox.moe -> fatbox.moe mirror fallback. Must not touch `Player`.

// Hostname-anchored: requires // (or userinfo@) immediately before the matched
// host, and a path/port/query/fragment/end immediately after. So substrings
// in paths or query strings don't match, and `xcatbox.moe` doesn't either.
const catboxHostReplaceRE = /(\/\/(?:[^/?#]*@)?(?:[^/?#]*\.)?)catbox\.moe(?=[:/?#]|$)/i;
const fatboxHostReplaceRE = /(\/\/(?:[^/?#]*@)?(?:[^/?#]*\.)?)fatbox\.moe(?=[:/?#]|$)/i;

/** Whether `src` is hosted on catbox.moe (or a subdomain). */
function isCatbox(src) {
  return !!src && catboxHostReplaceRE.test(src);
}

/** Whether `src` is hosted on fatbox.moe (or a subdomain). */
function isFatbox(src) {
  return !!src && fatboxHostReplaceRE.test(src);
}

/** Swaps the catbox host for fatbox, leaving every other byte of the URL untouched. */
function toFatbox(src) {
  return src ? src.replace(catboxHostReplaceRE, '$1fatbox.moe') : src;
}

/** Normalizes a stored setting to 'off', 'error' or 'always'; the legacy boolean true (or its stringified form) means 'always'. */
function normalizeMode(value) {
  if (value === true || value === 'true' || value === 'always') return 'always';
  return value === 'off' ? 'off' : 'error';
}

/** The URL to use up front: the fatbox mirror only in 'always' mode. */
function rerouteSrc(src, mode) {
  return normalizeMode(mode) === 'always' ? toFatbox(src) : src;
}

/** The mirror URL to retry with after `src` failed, or null when there is none. */
function alternateSrc(src, origSrc, mode) {
  mode = normalizeMode(mode);
  if (mode === 'off' || !src) return null;
  if (isCatbox(src)) return toFatbox(src);
  // Always mode started on fatbox: fall back to the original catbox link, if it was one.
  if (isFatbox(src) && mode === 'always' && isCatbox(origSrc)) return origSrc;
  return null;
}

/** Whether an error is a deliberate abort rather than a request failure. */
function isAbort(err) {
  return !!err && (err.aborted === true || err.name === 'AbortError');
}

/**
 * Runs start(src); if it fails (not by abort) and `alt` is set, runs start(alt) once and calls
 * onSwitch(alt) when that succeeds. The returned promise's abort() cancels the current request
 * and any pending retry.
 */
function retryOnMirror(start, src, alt, onSwitch) {
  let current = null;
  let aborted = false;
  const run = url => (current = start(url));
  const promise = run(src).catch(err => {
    if (!alt || aborted || isAbort(err)) throw err;
    return run(alt).then(result => {
      if (onSwitch) onSwitch(alt);
      return result;
    });
  });
  promise.abort = () => {
    aborted = true;
    if (current && current.abort) current.abort();
  };
  return promise;
}

module.exports = { isCatbox, isFatbox, toFatbox, normalizeMode, rerouteSrc, alternateSrc, retryOnMirror };
