const lib = require('../../library');
const { postIdPrefix } = require('../../selectors');

// The save running now, if any. Saves run one at a time: two overlapping ones would read the same
// stored library, and the later write would drop the changes the earlier one saved.
let saving = Promise.resolve();

// Library writes are also sent to the other open tabs, and plays and stars come in bursts.
const saveLibrary = _.debounce(() => {
  saving = saving.then(writeLibrary).catch(err => console.warn('[4chan sounds player] Could not save the library:', err));
  return saving;
}, 500);

/** Applies this tab's pending changes to the stored library and writes it. */
async function writeLibrary() {
  const fav = Player.favourites;
  // The stored library is read again and this tab's changes since the last save applied to it:
  // another tab may have saved meanwhile (unseen without a change listener), and writing the
  // whole in-memory library would undo its changes.
  let stored;
  try {
    stored = await GM.getValue('library');
  } catch (err) {
    // A library that couldn't be loaded isn't saved over before it's backed up.
    if (fav._loadFailed) {
      return console.warn('[4chan sounds player] Not saving the library: it couldn\'t be read to back it up.', err);
    }
  }
  let base = null;
  try {
    base = stored == null ? null : lib.validate(parse(stored));
  } catch (err) { /* unreadable: backed up below and saved over */ }
  // Copy an unreadable stored library aside before saving over it. Also one this tab failed to
  // load but now reads, unless there's a backup already (it's built on below, so nothing is lost).
  if (stored != null && (!base || fav._loadFailed)) {
    try {
      if (!base || !await GM.getValue('library-backup')) {
        await GM.setValue('library-backup', typeof stored === 'string' ? stored : JSON.stringify(stored));
        console.warn('[4chan sounds player] Saving over a library that couldn\'t be loaded. It was copied to the "library-backup" storage value.');
      }
    } catch (err) {
      return console.warn('[4chan sounds player] Not saving the library: it couldn\'t be read to back it up.', err);
    }
  }
  fav._loadFailed = false;
  // Taken after the reads, so changes made while they waited are in this save. Without a
  // readable stored library, the in-memory one (which has them all) is written as it is.
  const ops = fav._pending.splice(0);
  const library = base ? ops.reduce((l, op) => op(l), base) : fav.library;
  const changed = JSON.stringify(library) !== JSON.stringify(fav.library);
  fav.library = library;
  // Another tab's changes came in with it.
  changed && Player.trigger('library-change');
  // Kept until written, so a library from another tab meanwhile keeps them (see initialize).
  fav._inflight = ops;
  try {
    // Waited for, so the next save reads this one's library.
    await GM.setValue('library', JSON.stringify(library));
  } catch (err) {
    // Not saved: they're saved with the next change.
    fav._pending.unshift(...fav._inflight);
    throw err;
  } finally {
    fav._inflight = [];
  }
}

/** Parses a stored library value (a JSON string or an already-parsed object); throws on bad JSON. */
function parse(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

/** Where the page is: the board and thread id taken from the URL path, either undefined when absent. */
function pageOrigin() {
  const path = location.pathname || '';
  const board = path.split('/').filter(Boolean)[0];
  const thread = (path.match(/\/thread\/(\d+)/) || [])[1];
  // The post anchor prefix differs per site (none on FoolFuuka archives), so it's kept for links.
  return { site: location.hostname, board, thread, postPrefix: postIdPrefix };
}

/** A stored value as a string: entries can be hand-edited or imported, so anything else becomes ''. */
function str(value) {
  return typeof value === 'string' ? value : '';
}

/** A stored image link, only when it's http(s) or protocol-relative (it's used as a src and a link). */
function safeImage(value) {
  return /^(https?:)?\/\//i.test(str(value)) ? value : '';
}

/** The placeholder shown when there's no image, or it failed to load. */
function placeholder() {
  return `data:image/svg+xml;base64,${btoa(Icons.fcSounds)}`;
}

module.exports = {
  template: require('./templates/favourites.tpl'),
  listTemplate: require('./templates/list.tpl'),

  // In-memory source of truth: { version, favourites, recent }.
  library: lib.empty(),
  // The list shown in the view (for this session only).
  tab: 'favourites',
  // This tab's changes not saved yet, as functions of the library (applied again on saving).
  _pending: [],
  // The changes being written now.
  _inflight: [],
  // The sound started last, until it plays and is recorded.
  _unrecorded: null,

  /** Loads the stored library, keeps it in sync with other tabs and records plays. */
  async initialize() {
    try {
      const stored = await GM.getValue('library');
      Player.favourites.library = lib.validate(stored == null ? null : parse(stored));
    } catch (err) {
      // Start with an empty library. The first save copies the stored value to "library-backup".
      Player.favourites._loadFailed = true;
      console.warn('[4chan sounds player] Ignoring an unreadable library:', err);
    }
    Player.syncTab('library', value => {
      const fav = Player.favourites;
      let library;
      try {
        library = lib.validate(parse(value));
      } catch (err) {
        return console.warn('[4chan sounds player] Ignoring an unreadable library from another tab:', err);
      }
      // Changes being written may land before this library, which lacks them: they're saved
      // again, onto it (applying one twice changes nothing).
      const rewrite = fav._inflight.length > 0;
      fav._pending.unshift(...fav._inflight.splice(0));
      // This tab's unsaved changes stay (and are saved onto the stored library later).
      fav.library = fav._pending.reduce((l, op) => op(l), library);
      rewrite && fav.save();
      // The stored library is readable again, so there's nothing left to back up.
      Player.favourites._loadFailed = false;
      Player.trigger('library-change');
    });
    // A sound is recorded once it plays: not one only landed on paused, or that fails to load.
    Player.on('playsound', sound => (Player.favourites._unrecorded = sound));
    Player.on('rendered', () => [ Player.controls._audio || Player.audio, Player.$(`.${ns}-video`) ]
      .forEach(media => media && media.addEventListener('playing', Player.favourites._recordOnPlaying)));
    // Keep the view current while it's shown: the lists, the playing row and dead sounds.
    Player.on([ 'library-change', 'config:viewStyle', 'playsound', 'stop', 'dead-change' ], Player.favourites.render);
  },

  /** Re-renders the view, only while it's the one shown. */
  render() {
    if (Player.container && Player.config.viewStyle === 'favourites') {
      _.elementHTML(Player.$(`.${ns}-favourites`), Player.favourites.template());
    }
  },

  /** Opens the Favourites view, or goes back to the player if it's open. */
  toggleView() {
    if (Player.config.viewStyle === 'favourites') {
      Player.playlist.restore();
    } else {
      Player.display.setViewStyle('favourites');
    }
  },

  /** Shows the favourites or the recently played list. */
  setTab(tab) {
    Player.favourites.tab = tab === 'recent' ? 'recent' : 'favourites';
    Player.favourites.render();
  },

  /** The entries of a tab's list. */
  entries(tab) {
    return Player.favourites.library[tab === 'recent' ? 'recent' : 'favourites'];
  },

  /**
   * Player sounds built from a tab's library entries, ids `lib-<tab>-<index>` (unique across the
   * lists). Every field is coerced: a hand-edited or imported library can hold anything, and
   * play()/showImage use these directly.
   */
  buildSounds(entries, tab) {
    return entries.map((entry, i) => {
      const image = safeImage(entry.image);
      const thumb = safeImage(entry.thumb);
      const sound = {
        id: `lib-${tab}-${i}`,
        src: Player.posts.rerouteSrc(entry.src),
        _origSrc: entry.src,
        title: str(entry.title),
        name: str(entry.name),
        image,
        // As for thread sounds: a video can't be shown as an image, so its thumbnail is.
        imageOrThumb: image && !/(webm|mp4)$/i.test(image) ? image : thumb,
        thumb,
        filename: str(entry.filename),
        imageMD5: str(entry.imageMD5),
        standaloneVideo: entry.standaloneVideo === true,
        library: { board: str(entry.board), thread: str(entry.thread), post: str(entry.post), site: str(entry.site),
          // '' is a prefix (FoolFuuka's), so only a missing one is left out (fromLink falls back then).
          ...typeof entry.postPrefix === 'string' && { postPrefix: entry.postPrefix } }
      };
      // Always check the host: a standalone video skips it because its link comes from the
      // site's own media host, which a saved or imported entry can't promise. A standalone
      // video plays its image, not src, so it's blocked unless the image is that same link.
      sound.disallow = sound.standaloneVideo && lib.keyOf(image) !== lib.keyOf(entry.src)
        ? { host: true }
        : Player.disallowedSound({ ...sound, standaloneVideo: false });
      return sound;
    });
  },

  /**
   * The rows of a tab: each entry with its built sound, whether it's playing or starred, and dead when the
   * same link failed in the list being played.
   */
  rows(tab) {
    const entries = Player.favourites.entries(tab);
    const sounds = Player.favourites.buildSounds(entries, tab);
    const keyOf = sound => sound && lib.keyOf(sound._origSrc || sound.src);
    const dead = new Set((Player.queue && Player.queue.sounds || []).filter(s => s.error).map(keyOf));
    const playingKey = keyOf(Player.playing);
    // One lookup for the whole list, not a scan of the favourites per row.
    const starred = new Set(Player.favourites.library.favourites.map(e => e.key));
    return entries.map((entry, i) => {
      dead.has(entry.key) && (sounds[i].error = true);
      return { entry, sound: sounds[i], playing: entry.key === playingKey, starred: starred.has(entry.key) };
    });
  },

  /** The link to the post a sound came from, or '' unless the origin is plain and well-formed. */
  fromLink(origin) {
    const { site, board, thread, post, postPrefix } = origin || {};
    const ok = (value, re) => typeof value === 'string' && re.test(value);
    if (!ok(site, /^[a-z0-9-]+(\.[a-z0-9-]+)*$/i) || !ok(board, /^[a-z0-9]+$/i) || !ok(thread, /^\d+$/)) {
      return '';
    }
    // Entries saved before the prefix was kept are 4chan's (or warosu's) 'p'.
    const prefix = ok(postPrefix, /^[a-z]*$/i) ? postPrefix : 'p';
    return `https://${site}/${board}/thread/${thread}` + (ok(post, /^\d+$/) ? `#${prefix}${post}` : '');
  },

  /** The image shown for a row: its thumbnail or image when there's a safe one, else the placeholder. */
  rowImage(entry) {
    return safeImage(entry.thumb) || safeImage(entry.image) || placeholder();
  },

  /** A row thumbnail failed to load: show the placeholder instead (once, so it can't loop). */
  thumbError(e) {
    const img = e.currentTarget;
    img.getAttribute('src') !== placeholder() && (img.src = placeholder());
  },

  /**
   * Plays an entry of a tab, so next and previous follow that list. The queue is a snapshot,
   * so plays reordering the recent list don't move the sounds being played.
   */
  playEntry(tab, index) {
    const entries = Player.favourites.entries(tab);
    const playing = Player.playing;
    const sounds = Player.favourites.buildSounds(entries, tab);
    // The row of the playing sound (shown as playing) pauses or resumes it rather than restarting
    // it, whichever list or the thread it was started from. Matched by key: the recent list
    // reorders on every play, so indexes move.
    if (playing && entries[index] && lib.keyOf(playing._origSrc || playing.src) === entries[index].key) {
      // Started elsewhere: this list becomes the queue, with the playing sound at its row, so
      // next and previous follow the list the row is in.
      if (!(Player.queue && Player.queue.name === tab && Player.queue.sounds.includes(playing))) {
        // The playing sound keeps its id, built for an earlier snapshot of this list (the recent
        // list reorders): a sound now built with it takes the id of the one it replaces.
        const clash = sounds.find(s => s.id === playing.id);
        clash && (clash.id = sounds[index].id);
        sounds[index] = playing;
        const queue = Player.favourites._queue(tab, sounds, playing);
        // One that failed to load is retried, from this list.
        if (Player.audio.error) {
          return Player.actions.playFromQueue(queue, playing);
        }
        Player.queue = queue;
      }
      return Player.togglePlay();
    }
    const sound = sounds[index];
    // Blocked (Allowed Hosts or a filter) rows are greyed out and not played.
    if (!sound || sound.disallow) {
      return;
    }
    return Player.actions.playFromQueue(Player.favourites._queue(tab, sounds, sound), sound);
  },

  /**
   * The queue for a list's sounds played from `first`. With Shuffle on they're shuffled with
   * `first` leading, so Repeat None still plays them all. The list order is kept to unshuffle.
   */
  _queue(name, sounds, first) {
    return { name, sounds: Player.config.shuffle ? Player.playlist._shuffled(sounds, first) : sounds.slice(), ordered: sounds };
  },

  /** The row star: on the recent list stars or unstars the entry, on the favourites list unstars it. */
  toggleEntry(tab, key) {
    const current = Player.favourites.library;
    const entry = current.recent.find(e => e.key === key);
    if (tab === 'recent' && entry && !lib.isFavourite(current, key)) {
      const added = { ...entry, at: Date.now() };
      Player.favourites._change(l => lib.addFavourite(l, added));
    } else {
      Player.favourites._change(l => lib.removeFavourite(l, key));
    }
  },

  /** Removes an entry from a tab's list. */
  remove(tab, key) {
    Player.favourites._change(l => tab === 'recent' ? lib.removeRecent(l, key) : lib.removeFavourite(l, key));
  },

  /** Empties the recently played list, after asking. */
  clearHistory() {
    if (!confirm('Clear the recently played list?')) {
      return;
    }
    Player.favourites._change(lib.clearRecent);
  },

  /** Downloads the library as a JSON file. */
  export() {
    const blob = new Blob([ JSON.stringify(Player.favourites.library, null, 2) ], { type: 'application/json' });
    const a = _.element(`<a href="${URL.createObjectURL(blob)}" download="4chan-sounds-library.json" rel="noopener" target="_blank"></a>`);
    a.click();
    URL.revokeObjectURL(a.href);
  },

  /** Asks for a library file and merges it into the library. */
  import() {
    const fileInput = _.element('<input type="file" accept=".json,application/json">');
    const _import = async () => {
      fileInput.removeEventListener('change', _import);
      let text;
      try {
        text = fileInput.files[0] && await fileInput.files[0].text();
      } catch (err) {
        return Player.logError('Could not read the library file.', err, 'warning');
      }
      text !== undefined && await Player.favourites._importText(text);
    };
    fileInput.addEventListener('change', _import);
    fileInput.click();
  },

  /**
   * Merges an exported library (JSON text) into the library and says how much it added; bad JSON,
   * or a file that isn't a library export, leaves it unchanged.
   */
  async _importText(text) {
    let incoming;
    try {
      incoming = JSON.parse(text);
    } catch (err) {
      return Player.logError('Expected a JSON library file.', err, 'warning');
    }
    // An export has a favourites or recent list. Other JSON (a settings export, {}) would merge as nothing.
    if (!incoming || typeof incoming !== 'object' || (!Array.isArray(incoming.favourites) && !Array.isArray(incoming.recent))) {
      return Player.alert('No sounds found in this file (is it a library export?).', 'warning');
    }
    // merge validates the file, dropping anything malformed. A file with only malformed entries has no sounds.
    const valid = lib.validate(incoming);
    if (!valid.favourites.length && !valid.recent.length) {
      return Player.alert('No sounds found in this file (is it a library export?).', 'warning');
    }
    const before = Player.favourites.library;
    const merged = lib.merge(before, incoming);
    // Counted by key: the recent list is capped, so its length alone can hide what was added.
    const isNew = list => {
      const had = new Set(before[list].map(e => e.key));
      return e => !had.has(e.key);
    };
    const favourites = merged.favourites.filter(isNew('favourites')).length;
    const recent = merged.recent.filter(isNew('recent')).length;
    // New recent entries cut by the cap: the file's come after the library's.
    const full = valid.recent.filter(isNew('recent')).length - recent;
    const fullNote = full ? `${full} recently played not added: the list is full.` : '';
    if (!favourites && !recent) {
      return Player.alert(full
        ? `Nothing imported: ${fullNote}`
        : 'Nothing imported: every sound in this file is already in the library.');
    }
    Player.favourites._change(l => lib.merge(l, incoming));
    Player.alert(`Imported ${favourites} favourite${favourites === 1 ? '' : 's'} and ${recent} recently played.${fullNote && ' ' + fullNote}`);
  },

  /** Adds a played sound to the front of the recently played list. */
  recordPlay(sound) {
    if (!sound || sound.local) return;
    // A sound built from the library keeps where it originally came from.
    const origin = sound.library || pageOrigin();
    const entry = lib.entryFromSound(sound, origin, Date.now());
    if (!entry) return;
    Player.favourites._change(l => lib.recordRecent(l, entry));
  },

  /** The playing sound's element started playing: records the sound, the first time since it was started. */
  _recordOnPlaying(e) {
    const sound = Player.favourites._unrecorded;
    // Only the element playing the sound: a sound webm's video plays alongside its audio.
    if (sound && sound === Player.playing && e.currentTarget === Player.audio) {
      Player.favourites._unrecorded = null;
      Player.favourites.recordPlay(sound);
    }
  },

  /** Whether the sound (or its entry) is starred. */
  isFavourite(sound) {
    const entry = lib.entryFromSound(sound, {}, 0);
    return !!entry && lib.isFavourite(Player.favourites.library, entry.key);
  },

  /** Stars or unstars a sound, given as a sound object or an id (player sounds, then the queue's). */
  toggle(soundOrId) {
    const sound = typeof soundOrId === 'object' ? soundOrId : Player.findSound(soundOrId);
    // The origin is only used when adding: built sounds carry their own, others come from the page.
    const entry = lib.entryFromSound(sound, (sound && sound.library) || pageOrigin(), Date.now());
    if (!entry) return;
    // Saved as the add or remove decided here: a toggle applied again on saving could undo it.
    Player.favourites._change(lib.isFavourite(Player.favourites.library, entry.key)
      ? l => lib.removeFavourite(l, entry.key)
      : l => lib.addFavourite(l, entry));
  },

  /** Changes the library (op: library => library) and saves the change, applied again to the stored library then. */
  _change(op) {
    Player.favourites.library = op(Player.favourites.library);
    Player.favourites._pending.push(op);
    Player.favourites.save();
    Player.trigger('library-change');
  },

  /** Writes the library to storage (debounced). */
  save() {
    saveLibrary();
  }
};
