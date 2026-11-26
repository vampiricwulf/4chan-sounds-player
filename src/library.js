// Pure data helpers for Favourites and Recently played. Must not touch `Player` or `GM`.

/** Maximum number of entries kept in the recently played list. */
const RECENT_CAP = 200;

/** Normalizes a sound link to a comparison key: lower-case with the protocol stripped. */
function keyOf(src) {
  return String(src).toLowerCase().replace(/^(https?:)?\/\//, '');
}

/** Builds a library entry from a sound and where it came from, or null for local/src-less sounds. */
function entryFromSound(sound, origin, now) {
  if (!sound || sound.local) return null;
  // Store the original link (not a mirror rewrite) so entries survive mirror changes.
  const src = sound._origSrc || sound.src;
  if (!src) return null;
  origin = origin || {};
  const entry = {
    key: keyOf(src),
    src,
    title: sound.title,
    name: sound.name,
    image: sound.image,
    thumb: sound.thumb,
    filename: sound.filename,
    imageMD5: sound.imageMD5,
    standaloneVideo: sound.standaloneVideo,
    board: origin.board,
    thread: origin.thread,
    post: sound.post || origin.post,
    site: origin.site,
    // The site's post anchor prefix ('p' on 4chan, none on FoolFuuka archives) for the "from" link.
    postPrefix: origin.postPrefix,
    at: now
  };
  // Drop undefined fields so stored JSON stays compact.
  Object.keys(entry).forEach(k => entry[k] === undefined && delete entry[k]);
  return entry;
}

/** A new, empty library. */
function empty() {
  return { version: 1, favourites: [], recent: [] };
}

/** Whether a stored entry is well-formed and has a safe (http/https/protocol-relative) src. */
function validEntry(e) {
  return !!e && typeof e === 'object' && typeof e.src === 'string' && /^(https?:)?\/\//i.test(e.src);
}

/**
 * Keeps only valid entries, deduped by key (first wins). The key is always worked out from src
 * (a stored one can be stale or hand-edited), and a protocol-relative src gets https.
 */
function cleanList(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter(validEntry).map(e => {
    const src = e.src.replace(/^\/\//, 'https://');
    return { ...e, src, key: keyOf(src) };
  }).filter(e => {
    if (seen.has(e.key)) return false;
    seen.add(e.key);
    return true;
  });
}

/** Coerces untrusted stored data into a valid library; never throws. */
function validate(raw) {
  if (!raw || typeof raw !== 'object') return empty();
  return {
    version: 1,
    favourites: cleanList(raw.favourites),
    recent: cleanList(raw.recent).slice(0, RECENT_CAP)
  };
}

/** Whether `key` is in the favourites. */
function isFavourite(lib, key) {
  return lib.favourites.some(e => e.key === key);
}

/** Returns a library with `entry` prepended to favourites (no-op if already present). */
function addFavourite(lib, entry) {
  if (isFavourite(lib, entry.key)) return lib;
  return { ...lib, favourites: [ entry, ...lib.favourites ] };
}

/** Returns a library without the favourite `key`. */
function removeFavourite(lib, key) {
  return { ...lib, favourites: lib.favourites.filter(e => e.key !== key) };
}

/** Returns a library without the recent entry `key`. */
function removeRecent(lib, key) {
  return { ...lib, recent: lib.recent.filter(e => e.key !== key) };
}

/** Returns a library with an empty recent list. */
function clearRecent(lib) {
  return { ...lib, recent: [] };
}

/** Returns a library with `entry` moved/added to the front of recent, capped at RECENT_CAP. */
function recordRecent(lib, entry) {
  return { ...lib, recent: [ entry, ...lib.recent.filter(e => e.key !== entry.key) ].slice(0, RECENT_CAP) };
}

/** Appends entries from `incoming` whose key isn't already present; existing entries stay in place. */
function merge(lib, incoming) {
  const inc = validate(incoming);
  const add = (mine, theirs) => {
    const have = new Set(mine.map(e => e.key));
    return mine.concat(theirs.filter(e => !have.has(e.key)));
  };
  return {
    ...lib,
    favourites: add(lib.favourites, inc.favourites),
    recent: add(lib.recent, inc.recent).slice(0, RECENT_CAP)
  };
}

module.exports = { RECENT_CAP, keyOf, entryFromSound, empty, validate, isFavourite, addFavourite, removeFavourite, removeRecent, clearRecent, recordRecent, merge };
