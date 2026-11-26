module.exports = {
  atRoot: ['togglePlay', 'play', 'pause', 'next', 'previous', 'stop', 'toggleMute', 'volumeUp', 'volumeDown'],
  public: ['togglePlay', 'play', 'pause', 'next', 'previous', 'stop', 'toggleMute', 'volumeUp', 'volumeDown'],

  initialize() {
    // Keep this reference to switch Player.audio to standalone videos and back.
    Player.controls._audio = Player.audio;
    Player.on('rendered', () => Player.$(`.${ns}-video`).addEventListener('error', Player.actions._handleVideoError));
  },

  /**
	 * Switching being playing and paused.
	 */
  togglePlay() {
    // A play waiting for a sound webm to load counts as playing, so this cancels it. A sound
    // that failed to load isn't playing, though the element doesn't say paused: play retries it.
    if ((Player.audio.paused || Player.audio.error) && !Player.actions._pendingPlay) {
      Player.play();
    } else {
      Player.pause();
    }
  },

  /**
	 * Start playback.
	 */
  async play(sound, { paused } = {}) {
    try {
      // Handle id instead of sound object.
      if (typeof sound === 'string') {
        sound = Player.sounds.find(s => s.id === sound);
        // An id that no longer resolves (removed or filtered) shouldn't play another sound.
        if (!sound) {
          return;
        }
      }
      // The play button (or a key) on a sound that failed to load: retry it, as clicking its
      // row does. play() on the errored element would only reject.
      if (!sound && Player.playing && Player.audio.error) {
        sound = Player.playing;
      }
      // If nothing is currently selected to play start playing the first sound.
      if (!sound && !Player.playing && Player.sounds.length) {
        sound = Player.sounds[0];
      }
      // Playing a sound from the thread playlist (including the fallbacks above) leaves any
      // saved-list queue; a queue's own sounds keep it (a thread sound too, when a list was
      // adopted around it), as does resuming.
      if (sound && Player.queue && Player.sounds.includes(sound) && !Player.queue.sounds.includes(sound)) {
        Player.queue = null;
      }

      // Whether this starts the sound from the beginning (a new sound, or a reload), rather
      // than resuming it where it is.
      let fromStart = false;

      // Retrying the selected sound after it failed to load: play() on an errored element
      // only rejects, so reload it, and cancel the pending auto-advance. From sound.src: after
      // a failed mirror retry the element still has the mirror, and the sound its own link.
      if (sound && sound === Player.playing && Player.audio.error) {
        clearTimeout(Player._errorAdvanceTO);
        sound.standaloneVideo ? Player.audio.load() : (Player.audio.src = sound.src);
        fromStart = true;
      }

      // If a new sound is being played update the display.
      if (sound && sound !== Player.playing) {
        fromStart = true;
        if (Player.playing) {
          Player.playing.playing = false;
        }
        // Remove play on load listeners for the previous sound.
        Player.video.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
        Player.audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
        // Dropping a pending play: put the buttons back to paused (play events set them
        // again if the new sound plays).
        Player.actions._pendingPlay && Player.controls.setPlayButtons(Player.audio, true);
        Player.actions._pendingPlay = false;
        // Remove audio events from the video, and add them back for standalone video.
        const audioEvents = Player.controls.audioEvents;
        for (let evt in audioEvents) {
          let handlers = Array.isArray(audioEvents[evt]) ? audioEvents[evt] : [audioEvents[evt]];
          handlers.forEach(handler => {
            const handlerFunction = Player.getHandler(handler);
            Player.video.removeEventListener(evt, handlerFunction);
            sound.standaloneVideo && Player.video.addEventListener(evt, handlerFunction);
          });
        }
        sound.playing = true;
        Player.playing = sound;
        const previousMedia = Player.audio;
        // Cancel any pending rerouter swap on the outgoing element so its onLoad/
        // onError listeners can't fire against the new src and revert it.
        previousMedia._pendingReroute && previousMedia._pendingReroute();
        Player.isVideo = sound.image.match(/\.(webm|mp4)$/i) || sound.type === 'video/webm' || sound.type === 'video/mp4';
        Player.isStandalone = sound.standaloneVideo;
        Player.video.loop = !Player.isStandalone;
        // A sound webm's own audio track played over the sound, and the volume controls
        // (which only change Player.audio) didn't reach it. Standalone videos are the sound.
        Player.video.muted = !Player.isStandalone;
        // Standalone videos play through the video element, everything else through the
        // audio element. Pick the element before setting src: setting it on the outgoing
        // element left the audio element with the previous sound after a standalone video.
        Player.audio = sound.standaloneVideo ? Player.video : Player.controls._audio;
        if (Player.audio !== previousMedia) {
          // Silence and unload the outgoing element: left loading, its late events (an
          // error, a duration) were handled as the new sound's. Keep the user's volume and
          // playback rate.
          previousMedia.pause();
          previousMedia.removeAttribute('src');
          previousMedia.load();
          Player.audio.volume = previousMedia.volume;
          Player.audio.defaultPlaybackRate = previousMedia.defaultPlaybackRate;
        }
        // A sound without a video doesn't use the video element: unload it rather than
        // leave the previous post's video looping (and decoding) out of sight.
        if (!Player.isVideo && Player.video !== previousMedia && Player.video.getAttribute('src')) {
          Player.video.pause();
          Player.video.removeAttribute('src');
          Player.video.load();
        }
        // A standalone video's source is the post's video, which playlist.showImage sets
        // on 'playsound'.
        sound.standaloneVideo || (Player.audio.src = sound.src);
        Player.audio._linked = Player.isVideo && !Player.isStandalone && Player.video;
        Player.video._linked = Player.isVideo && !Player.isStandalone && Player.audio;
        Player.container.classList[Player.isVideo ? 'add' : 'remove']('playing-video');
        Player.container.classList[Player.isVideo || sound.image.endsWith('gif') ? 'add' : 'remove']('playing-animated');
        await Player.trigger('playsound', sound);
      }

      if (!paused) {
        // If there's a video and sound wait for both to load before playing.
        if (!Player.isStandalone && Player.isVideo && (Player.video.readyState < 3 || Player.audio.readyState < 3)) {
          Player.video.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
          Player.audio.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
          // Remember the play is pending so pause() can cancel it, and show it as playing.
          // Also whether playOnceLoaded may rewind while it waits (still so when a play from
          // the start is already pending).
          Player.actions._pendingFromStart = fromStart || (Player.actions._pendingPlay && Player.actions._pendingFromStart);
          Player.actions._pendingPlay = true;
          Player.controls.setPlayButtons(Player.audio, false);
        } else {
          // play() returns a promise that rejects asynchronously (so the try/catch
          // can't catch it): AbortError when a newer load/pause supersedes this call
          // — common during the rapid re-renders a shuffle/fullscreen toggle triggers —
          // or NotAllowedError when autoplay is blocked. Real media failures surface via
          // the element's 'error' event (handleAudioError), so swallow these.
          Player.audio.play().catch(() => { /* superseded play / autoplay blocked */ });
        }
      }
    } catch (err) {
      Player.logError('There was an error playing the sound. Please check the console for details.', err);
    }
  },

  /**
	 * Play a sound from a saved list (favourites or recent), so next and previous follow that list.
	 */
  playFromQueue(queue, sound, opts) {
    Player.queue = queue;
    return Player.play(sound, opts);
  },

  /**
	 * Handler to only start playback once the video and audio are both loaded.
	 */
  playOnceLoaded(e) {
    // Unlinked meanwhile (its partner failed to load): nothing to wait for.
    if (!e.currentTarget._linked) {
      e.currentTarget.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      return;
    }
    if (e.currentTarget.readyState > 3 && e.currentTarget._linked.readyState > 3) {
      (e.currentTarget === Player.audio || e.currentTarget === Player.video) && (Player.actions._pendingPlay = false);
      e.currentTarget.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      e.currentTarget._linked.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      e.currentTarget._inlinePlayer && e.currentTarget._inlinePlayer.pendingControls && e.currentTarget._inlinePlayer.pendingControls();
      // As in play(): these reject benignly when superseded by a newer load/pause or
      // when autoplay is blocked; the 'error' event handles real failures.
      e.currentTarget._linked.play().catch(() => {});
      e.currentTarget.play().catch(() => {});
    } else {
      !e.currentTarget.paused && e.currentTarget.pause();
      !e.currentTarget._linked.paused && e.currentTarget._linked.pause();
      // Rewind only a sound starting from the beginning: resuming the main player after a
      // seek (both elements buffering again) went back to the start. Inline players rewind
      // as before.
      const main = e.currentTarget === Player.audio || e.currentTarget === Player.video;
      if (!main || Player.actions._pendingFromStart) {
        e.currentTarget.currentTime !== 0 && (e.currentTarget.currentTime = 0);
        e.currentTarget._linked.currentTime !== 0 && (e.currentTarget._linked.currentTime = 0);
      }
    }
  },

  /**
	 * Pause playback.
	 */
  pause() {
    // Pausing during the wait before skipping a sound that failed: land on the next one paused.
    Player._errorAdvanceWasPlaying = false;
    // Cancel a play still waiting for a sound webm's audio and video to load; otherwise it
    // would start anyway once they had.
    if (Player.actions._pendingPlay) {
      Player.actions._pendingPlay = false;
      Player.video.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      Player.audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      Player.controls.setPlayButtons(Player.audio, true);
    }
    Player.audio && Player.audio.pause();
  },

  /**
	 * The post's video failed to load for a sound webm (deleted, or an archive without the
	 * media). Play the sound without it instead of waiting for the video forever.
	 * A standalone video's errors go to controls.handleAudioError instead.
	 */
  _handleVideoError(e) {
    if (!Player.playing || Player.isStandalone || !Player.isVideo || e.currentTarget !== Player.video) {
      return;
    }
    Player.video.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
    Player.audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
    Player.audio._linked = Player.video._linked = false;
    Player.isVideo = false;
    Player.container.classList.remove('playing-video');
    // document, not Player.$: the picture-in-picture thumbnail moves the image to <body>.
    document.querySelector(`.${ns}-image-link`).classList.remove(`${ns}-show-video`);
    if (Player.actions._pendingPlay) {
      Player.actions._pendingPlay = false;
      Player.audio.play().catch(() => {});
    }
  },

  /**
	 * Stop playback.
	 */
  stop() {
    // Cancel an auto-advance after a failed sound, which would otherwise start playing
    // again (from the first sound) after the player was closed.
    clearTimeout(Player._errorAdvanceTO);
    Player.pause();
    // Cancel any pending rerouter swap so its listeners don't fire after the stop.
    Player.audio._pendingReroute && Player.audio._pendingReroute();
    Player.audio.pause();
    // removeAttribute + load() unsets the source per the HTML5 load algorithm
    // without producing an error event. Even if a browser fires one anyway, the
    // Player.playing = null below short-circuits handleAudioError before the
    // queued error task can run (Player.playing is set synchronously here while
    // the error event is queued as a microtask).
    Player.audio.removeAttribute('src');
    Player.audio.load();
    // Clear the row's playing flag too; the next play() can't, with nothing playing.
    Player.playing && (Player.playing.playing = false);
    Player.playing = null;
    // Nothing is playing, so there is no saved list to follow either.
    Player.queue = null;
    Player.isVideo = false;
    Player.isStandalone = false;
    // Unloading drops the queued pause event, which is what updates the buttons.
    Player.controls.setPlayButtons(Player.audio, true);
    Player.trigger('stop');
  },

  /**
	 * Play the next sound.
	 */
  next(opts) {
    Player.actions._movePlaying(1, opts);
  },

  /**
	 * Play the previous sound.
	 */
  previous(opts) {
    // Over three seconds into a sound restarts it instead.
    const restartSeconds = typeof Player.config.restartSeconds == 'number' && Player.config.restartSeconds;
    if (restartSeconds && Player.audio.currentTime > restartSeconds) {
      Player.audio.currentTime = 0;
    } else {
      Player.actions._movePlaying(-1, opts);
    }
  },

  /**
	 * Play the sound after or before the playing one, in the active queue if there is one (a saved
	 * list playback started from) and otherwise in the thread playlist.
	 */
  _movePlaying(direction, { force, group, paused } = {}) {
    const list = Player.queue ? Player.queue.sounds : Player.sounds;
    // Saved-list sounds have no post, so there are no groups to skip through.
    group = group && !Player.queue;
    // If there's no sound fall out.
    if (!list.length) {
      return;
    }
    // If there's no sound currently playing or it's not in the list then just play the first sound.
    const currentIndex = list.indexOf(Player.playing);
    if (currentIndex === -1) {
      return Player.play(list[0]);
    }
    // Get the next index, either repeating the same, wrapping round to repeat all or just moving the index.
    let nextSound;
    if (!force && Player.config.repeat === 'one') {
      nextSound = list[currentIndex];
    } else {
      let newIndex = currentIndex;
      // Advance to the next index (wrapping when repeat-all). Keep skipping while either:
      //  - it's a group move and the candidate is still in the same group, or
      //  - the candidate is a known-dead sound (failed to load) — so traversal lands on a
      //    playable one. The `newIndex !== currentIndex` guard bounds it to one full pass;
      //    if everything is dead/same-group we fall back to the (dead) current and the
      //    play guard below refuses to replay it (no infinite 3s error loop).
      do {
        newIndex = Player.config.repeat === 'all'
          ? ((newIndex + direction) + list.length) % list.length
          : newIndex + direction;
        nextSound = list[newIndex];
      } while (
        nextSound && newIndex !== currentIndex
        // Also skip sounds being removed along with the playing one (playlist.removeAll).
        && ((group && (!nextSound.post || nextSound.post === Player.playing.post)) || nextSound.error || nextSound._removing || nextSound.disallow)
      );
      // A group move back lands on the first sound of the previous post, as one forward
      // lands on the first of the next. (It landed on the previous post's last sound.)
      if (group && direction < 0 && nextSound && nextSound.post && newIndex !== currentIndex) {
        let first = newIndex;
        for (let i = newIndex - 1; i >= 0 && list[i].post === nextSound.post; i--) {
          !list[i].error && (first = i);
        }
        nextSound = list[first];
      }
    }
    // Don't auto-play a dead sound: when the skip loop wrapped back to a dead current
    // (every other sound is dead too) stop rather than looping on the error. Manual
    // selection (handleSelect) bypasses this and still retries a dead link.
    nextSound && !nextSound.error && !nextSound._removing && !nextSound.disallow && Player.play(nextSound, { paused });
  },

  /**
	 * Raise the volume by 5%.
	 */
  volumeUp() {
    Player.audio.volume = Math.min(Player.audio.volume + 0.05, 1);
  },

  /**
	 * Lower the volume by 5%.
	 */
  volumeDown() {
    Player.audio.volume = Math.max(Player.audio.volume - 0.05, 0);
  },

  /**
	 * Mute the audio, or reset it to the last volume prior to muting.
	 */
  toggleMute() {
    Player.audio.volume = (Player._lastVolume || 0.5) * !Player.audio.volume;
  }
};
