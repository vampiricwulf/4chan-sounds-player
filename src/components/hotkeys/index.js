const settingsConfig = require('config');

let keyConfigs;

module.exports = {
  _keyMap: {
    ' ': 'space',
    arrowleft: 'left',
    arrowright: 'right',
    arrowup: 'up',
    arrowdown: 'down'
  },

  initialize() {
    Player.on('rendered', Player.hotkeys.apply);
    Player.on('config:hotkeys', Player.hotkeys.apply);

    keyConfigs = settingsConfig.reduce((c, s) => {
      s.property === 'hotkey_bindings' && s.settings.forEach(s => c[s.property.slice(16)] = s);
      return c;
    }, {});

    // Setup up hardware media keys, and follow the setting (it only applied after a reload).
    if ('mediaSession' in navigator) {
      Player.hotkeys._setMediaKeys(Player.config.hardwareMediaKeys);
      Player.on('config:hardwareMediaKeys', Player.hotkeys._setMediaKeys);
    }
  },

  /**
	 * Register the media session handlers (media keys, lock screen controls), or clear them.
	 */
  _setMediaKeys(enabled) {
    if (!('mediaSession' in navigator)) {
      return;
    }
    {
      const actions = [
        [ 'play', () => Player.play() ],
        [ 'pause', () => Player.pause() ],
        [ 'stop', () => Player.pause() ],
        // force, like the player's buttons: with repeat 'one' these did nothing.
        [ 'previoustrack', () => Player.previous({ force: true }) ],
        [ 'nexttrack', () => Player.next({ force: true }) ],
        [ 'seekbackward', evt => Player.audio.currentTime -= evt.seekOffset || 10 ],
        [ 'seekforward', evt => Player.audio.currentTime += evt.seekOffset || 10 ],
        // `seekto` carries an ABSOLUTE time per spec — assignment, not +=.
        [ 'seekto', evt => Player.audio.currentTime = evt.seekTime ]
      ];
      for (let [ type, handler ] of actions) {
        try {
          navigator.mediaSession.setActionHandler(type, enabled ? handler : null);
        } catch (err) {
          // not enabled...
        }
      }
      if (!enabled || Player.hotkeys._mediaListening) {
        return;
      }
      Player.hotkeys._mediaListening = true;

      // Keep the media metadata updated. Standalone videos play through the video
      // element, so listen on both and only act for whichever is currently playing.
      const paused = () => navigator.mediaSession.playbackState = 'paused';
      const listen = media => [
        [ 'pause', paused ],
        [ 'ended', paused ],
        [ 'play', Player.hotkeys.setMediaMetadata ],
        [ 'ratechange', Player.hotkeys.setMediaPosition ],
        [ 'seeked', Player.hotkeys.setMediaPosition ]
      ].forEach(([ evt, fn ]) => media.addEventListener(evt, e => Player.config.hardwareMediaKeys && e.currentTarget === Player.audio && fn()));
      listen(Player.controls._audio || Player.audio);
      // The video element exists once the player has rendered.
      Player.video ? listen(Player.video) : Player.on('rendered', () => Player.video && listen(Player.video));
      Player.on('tags-loaded', sound => Player.config.hardwareMediaKeys && sound === Player.playing && Player.hotkeys.setMediaMetadata());
    }
  },

  async setMediaMetadata() {
    const sound = Player.playing;
    // The deferred img.onload below re-invokes this; playback may have stopped in the
    // meantime (Player.playing === null), so bail rather than deref a null sound.
    if (!sound) {
      return;
    }
    const tags = sound.tags || {};
    // From the element rather than assumed: the deferred img.onload below re-invokes this, and
    // the user may have paused while the full image loaded (the OS widget flipped to playing).
    navigator.mediaSession.playbackState = Player.audio.paused ? 'paused' : 'playing';
    // A saved sound (Favourites/Recently played) carries where it was posted: the page's
    // Board/Thread and title belong to wherever it happens to be played from.
    const saved = sound.library;
    const fallbackArtist = saved
      ? (saved.board ? `/${saved.board}/ - ${saved.thread || 'Favourites'}` : 'Favourites')
      : `/${Board}/ - ${Thread || '4chan Sounds Player'}`;
    const metadata = {
      title: tags.title || sound.name || sound.title,
      artist: tags.artist || fallbackArtist,
      album: tags.album || (saved ? '4chan Sounds Player' : document.title),
      artwork: [
        {
          src: Player.playing.thumb,
          sizes: '125x125'
        }
      ]
    };

    // If it's not a video add the full image to artwork.
    // If we have the dimensions already add the artwork, otherwise load them then reset the metadata.
    if (!Player.isVideo) {
      if (sound._fullDimension) {
        metadata.artwork.push({
          src: Player.playing.image,
          sizes: sound._fullDimension
        });
      } else if (sound._fullDimension !== false) {
        const img = new Image();
        img.onload = function () {
          sound._fullDimension = img.width + 'x' + img.height;
          // Only refresh the metadata for the sound it was loaded for.
          sound === Player.playing && Player.hotkeys.setMediaMetadata();
        };
        // Don't fetch a failed image again on every play: the thumbnail does without it.
        img.onerror = function () {
          sound._fullDimension = false;
        };
        img.src = Player.playing.image;
      }
    }

    navigator.mediaSession.metadata = new MediaMetadata(metadata);
    Player.hotkeys.setMediaPosition();
  },

  setMediaPosition() {
    const { duration, playbackRate, currentTime } = Player.audio;
    // setPositionState throws unless 0 <= position <= a finite duration and the rate is
    // non-zero, e.g. before metadata has loaded.
    if (!isFinite(duration) || !(duration > 0) || !playbackRate) {
      return;
    }
    try {
      navigator.mediaSession.setPositionState({ duration, playbackRate, position: Math.min(currentTime, duration) });
    } catch (err) {
      // Not supported in this browser.
    }
  },

  addHandler: () => {
    Player.hotkeys.removeHandler();
    document.body.addEventListener('keydown', Player.hotkeys.handle);
  },
  removeHandler: () => {
    document.body.removeEventListener('keydown', Player.hotkeys.handle);
  },

  /**
	 * Apply the selecting hotkeys option
	 */
  apply() {
    const type = Player.config.hotkeys;
    Player.hotkeys.removeHandler();
    Player.off('show', Player.hotkeys.addHandler);
    Player.off('hide', Player.hotkeys.removeHandler);

    if (type === 'always') {
      // If hotkeys are always enabled then just set the handler.
      Player.hotkeys.addHandler();
    } else if (type === 'open') {
      // If hotkeys are only enabled with the player open toggle the handler as the player opens/closes.
      // If the player is already open set the handler now.
      if (!Player.isHidden) {
        Player.hotkeys.addHandler();
      }
      Player.on('show', Player.hotkeys.addHandler);
      Player.on('hide', Player.hotkeys.removeHandler);
    }
  },

  /**
	 * Handle a keydown even on the body
	 */
  handle(e) {
    // Ignore events on inputs so you can still type.
    // A saved-list sound can be playing on a page without thread sounds.
    if (Player.isHidden && (Player.config.hotkeys !== 'always' || (!Player.sounds.length && !Player.playing))) {
      return;
    }
    // Leave keys another handler already used (e.g. Space on a script's button-like
    // control), and synthetic events without a key (browser autofill).
    if (e.defaultPrevented || !e.key) {
      return;
    }
    // 4chan X/XT/neXT's gallery binds the arrow keys while it's open. This listener is on
    // body, so it runs before theirs and they can't stop it skipping tracks.
    if (document.getElementById('a-gallery') || document.documentElement.classList.contains('gallery-open')) {
      return;
    }
    const target = e.target;
    const inputFocused = [ 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON' ].includes(target.nodeName)
      || target.isContentEditable
      || (target.getAttribute && target.getAttribute('role') === 'button')
      // A video or audio with its own controls (an expanded webm) uses Space and the arrows.
      || ((target.nodeName === 'VIDEO' || target.nodeName === 'AUDIO') && target.controls);
    const k = e.key.toLowerCase();
    const bindings = Player.config.hotkey_bindings || {};

    // Look for a matching hotkey binding
    Object.entries(bindings).forEach(function checkBinding([ name, keyDef ]) {
      if (Array.isArray(keyDef)) {
        return keyDef.find(_def => checkBinding([ name, _def ]));
      }
      if (!keyDef || typeof keyDef.key !== 'string') {
        return;
      }
      const bindingConfig = k === keyDef.key
				&& (!!keyDef.shiftKey === !!e.shiftKey) && (!!keyDef.ctrlKey === !!e.ctrlKey) && (!!keyDef.metaKey === !!e.metaKey)
				// Unbound Alt combos (Alt+Left/Right is browser back/forward) pass through.
				&& (!!keyDef.altKey === !!e.altKey)
				// ignoreRepeat is part of the setting's config, not the stored binding.
				&& (!(keyConfigs[name] && keyConfigs[name].ignoreRepeat) || !e.repeat)
				&& keyConfigs[name];

      // allowFocusedInput is for the playlist search box only. Anywhere else (a reply, the
      // settings or tools fields) a printable binding would be swallowed while typing.
      if (bindingConfig && (!inputFocused || (bindingConfig.allowFocusedInput && target.classList.contains(`${ns}-playlist-search`)))) {
        e.preventDefault();
        e._binding = keyDef;
        Player.getHandler(bindingConfig.keyHandler)(e);
      }
    });
  },

  /**
	 * Turn a hotkey definition or key event into an input string.
	 */
  stringifyKey(key) {
    let k = String((key && key.key) || '').toLowerCase();
    key = key || {};
    Player.hotkeys._keyMap[k] && (k = Player.hotkeys._keyMap[k]);
    return (key.ctrlKey ? 'Ctrl+' : '') + (key.altKey ? 'Alt+' : '') + (key.shiftKey ? 'Shift+' : '') + (key.metaKey ? 'Meta+' : '') + k;
  },

  /**
	 * Turn an input string into a hotkey definition object.
	 */
  parseKey(str) {
    // Modifiers are a known prefix; everything after them is the key, which can itself be
    // '+' ("Shift++"), so don't just split on '+'.
    const [ , modifiers, rest ] = String(str).match(/^((?:(?:Ctrl|Alt|Shift|Meta)\+)*)([\s\S]*)$/);
    const keys = modifiers.split('+').filter(Boolean);
    let key = rest;
    Object.keys(Player.hotkeys._keyMap).find(k => Player.hotkeys._keyMap[k] === key && (key = k));
    const newValue = { key };
    keys.forEach(key => newValue[key.toLowerCase() + 'Key'] = true);
    return newValue;
  }
};
