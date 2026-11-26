const lib = require('../../library');

// Library writes are also sent to the other open tabs, and plays and stars come in bursts.
const saveLibrary = _.debounce(async () => {
  if (Player.favourites._loadFailed) {
    // The stored library couldn't be loaded: copy it aside before saving over it. It's read
    // again here as a failed GM.getValue gave nothing to copy. Not saving when it still fails.
    try {
      const stored = await GM.getValue('library');
      if (stored != null) {
        await GM.setValue('library-backup', typeof stored === 'string' ? stored : JSON.stringify(stored));
        console.warn('[4chan sounds player] Saving over a library that couldn\'t be loaded. It was copied to the "library-backup" storage value.');
      }
    } catch (err) {
      return console.warn('[4chan sounds player] Not saving the library: it couldn\'t be read to back it up.', err);
    }
    Player.favourites._loadFailed = false;
  }
  GM.setValue('library', JSON.stringify(Player.favourites.library));
}, 500);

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
      try {
        Player.favourites.library = lib.validate(parse(value));
      } catch (err) {
        return console.warn('[4chan sounds player] Ignoring an unreadable library from another tab:', err);
      }
      Player.trigger('library-change');
    });
    Player.on('playsound', Player.favourites.recordPlay);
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
   * Player sounds built from library entries, ids `lib-<index>`. Every field is coerced: a
   * hand-edited or imported library can hold anything, and play()/showImage use these directly.
   */
  buildSounds(entries) {
    return entries.map((entry, i) => {
      const image = safeImage(entry.image);
      const thumb = safeImage(entry.thumb);
      const sound = {
        id: `lib-${i}`,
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
        library: { board: str(entry.board), thread: str(entry.thread), post: str(entry.post), site: str(entry.site) }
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
    const sounds = Player.favourites.buildSounds(entries);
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
    const { site, board, thread, post } = origin || {};
    const ok = (value, re) => typeof value === 'string' && re.test(value);
    if (!ok(site, /^[a-z0-9-]+(\.[a-z0-9-]+)*$/i) || !ok(board, /^[a-z0-9]+$/i) || !ok(thread, /^\d+$/)) {
      return '';
    }
    return `https://${site}/${board}/thread/${thread}` + (ok(post, /^\d+$/) ? `#p${post}` : '');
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
    // The row of the sound this list is playing pauses or resumes it rather than restarting it.
    // Matched by key: the recent list reorders on every play, so indexes move.
    if (playing && entries[index] && Player.queue && Player.queue.name === tab && Player.queue.sounds.includes(playing)
      && lib.keyOf(playing._origSrc || playing.src) === entries[index].key) {
      return Player.togglePlay();
    }
    const sounds = Player.favourites.buildSounds(entries);
    const sound = sounds[index];
    // Blocked (Allowed Hosts or a filter) rows are greyed out and not played.
    if (!sound || sound.disallow) {
      return;
    }
    if (Player.config.shuffle) {
      for (let i = sounds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ sounds[i], sounds[j] ] = [ sounds[j], sounds[i] ];
      }
    }
    return Player.actions.playFromQueue({ name: tab, sounds }, sound);
  },

  /** The row star: on the recent list stars or unstars the entry, on the favourites list unstars it. */
  toggleEntry(tab, key) {
    const current = Player.favourites.library;
    const entry = current.recent.find(e => e.key === key);
    if (tab === 'recent' && entry && !lib.isFavourite(current, key)) {
      Player.favourites.library = lib.addFavourite(current, { ...entry, at: Date.now() });
    } else {
      Player.favourites.library = lib.removeFavourite(current, key);
    }
    Player.favourites.save();
    Player.trigger('library-change');
  },

  /** Removes an entry from a tab's list. */
  remove(tab, key) {
    const current = Player.favourites.library;
    Player.favourites.library = tab === 'recent' ? lib.removeRecent(current, key) : lib.removeFavourite(current, key);
    Player.favourites.save();
    Player.trigger('library-change');
  },

  /** Empties the recently played list, after asking. */
  clearHistory() {
    if (!confirm('Clear the recently played list?')) {
      return;
    }
    Player.favourites.library = lib.clearRecent(Player.favourites.library);
    Player.favourites.save();
    Player.trigger('library-change');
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

  /** Merges an exported library (JSON text) into the library; bad JSON leaves it unchanged. */
  async _importText(text) {
    let incoming;
    try {
      incoming = JSON.parse(text);
    } catch (err) {
      return Player.logError('Expected a JSON library file.', err, 'warning');
    }
    // merge validates the file, dropping anything malformed.
    Player.favourites.library = lib.merge(Player.favourites.library, incoming);
    Player.favourites.save();
    Player.trigger('library-change');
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
    const sound = typeof soundOrId === 'object' ? soundOrId : Player.findSound(soundOrId);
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
