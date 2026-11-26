const lib = require('../../library');

// Library writes are also sent to the other open tabs, and plays and stars come in bursts.
const saveLibrary = _.debounce(() => GM.setValue('library', JSON.stringify(Player.favourites.library)), 500);

/** Parses a stored library value (a JSON string or an already-parsed object); throws on bad JSON. */
function parse(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

/** Where the page is: the board and thread id taken from the URL path, either undefined when absent. */
function pageOrigin() {
  const path = location.pathname || '';
  const board = path.split('/').filter(Boolean)[0];
  const thread = (path.match(/\/thread\/(\d+)/) || [])[1];
  return { site: location.hostname, board, thread };
}

module.exports = {
  // In-memory source of truth: { version, favourites, recent }.
  library: lib.empty(),

  /** Loads the stored library, keeps it in sync with other tabs and records plays. */
  async initialize() {
    try {
      const stored = await GM.getValue('library');
      Player.favourites.library = lib.validate(stored == null ? null : parse(stored));
    } catch (err) {
      // Keep the empty library in memory and don't write it, so the stored value survives for recovery.
      console.warn('[4chan sounds player] Ignoring an unreadable library:', err);
    }
    Player.syncTab('library', value => {
      try {
        Player.favourites.library = lib.validate(parse(value));
      } catch (err) {
        return console.warn('[4chan sounds player] Ignoring an unreadable library from another tab:', err);
      }
      Player.trigger('library-change');
    });
    Player.on('playsound', Player.favourites.recordPlay);
  },

  /** Adds a played sound to the front of the recently played list. */
  recordPlay(sound) {
    if (!sound || sound.local) return;
    // A sound built from the library keeps where it originally came from.
    const origin = sound.library || pageOrigin();
    const entry = lib.entryFromSound(sound, origin, Date.now());
    if (!entry) return;
    Player.favourites.library = lib.recordRecent(Player.favourites.library, entry);
    Player.favourites.save();
    Player.trigger('library-change');
  },

  /** Whether the sound (or its entry) is starred. */
  isFavourite(sound) {
    const entry = lib.entryFromSound(sound, {}, 0);
    return !!entry && lib.isFavourite(Player.favourites.library, entry.key);
  },

  /** Stars or unstars a sound, given as a sound object or an id (player sounds, then the queue's). */
  toggle(soundOrId) {
    const sound = typeof soundOrId === 'object'
      ? soundOrId
      : Player.sounds.find(s => s.id === soundOrId) ||
        (Player.queue && Player.queue.sounds || []).find(s => s.id === soundOrId);
    // The origin is only used when adding: built sounds carry their own, others come from the page.
    const entry = lib.entryFromSound(sound, (sound && sound.library) || pageOrigin(), Date.now());
    if (!entry) return;
    const current = Player.favourites.library;
    Player.favourites.library = lib.isFavourite(current, entry.key)
      ? lib.removeFavourite(current, entry.key)
      : lib.addFavourite(current, entry);
    Player.favourites.save();
    Player.trigger('library-change');
  },

  /** Writes the library to storage (debounced). */
  save() {
    saveLibrary();
  }
};
