const selectors = require('../../selectors');
const controlsTemplate = require('../controls/templates/controls.tpl');

module.exports = {
  idx: 0,

  audio: { },
  expandedNodes: [ ],

  // Similar but not exactly the audio events in the controls component.
  mediaEvents: {
    // The master may be the post's video (expandedLoopMaster), which has no inline audio
    // id of its own, so resolve the linked audio element first.
    ended: evt => Player.inline._movePlaying((evt.currentTarget._inlineAudio || evt.currentTarget).dataset.id, +(Player.config.expandedRepeat !== 'one')),
    pause: 'controls.handleMediaEvent',
    play: 'controls.handleMediaEvent',
    playing: 'controls.handleMediaEvent',
    seeked: 'controls.handleMediaEvent',
    waiting: 'controls.handleMediaEvent',
    timeupdate: 'controls.updateDuration',
    loadedmetadata: 'controls.updateDuration',
    durationchange: 'controls.updateDuration',
    volumechange: 'controls.updateVolume'
  },

  initialize() {
    if (!is4chan) {
      return;
    }

    Player.inline.observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        mutation.addedNodes.forEach(node => {
          Player.inline.handleAddedNode(node);
          // Expanded media inside a block of new content (4chan X's thread updater with
          // Expand All Images), and copies of our controls in quote copies.
          node.querySelectorAll && Player.inline._handleAddedTree(node);
        });
        mutation.removedNodes.forEach(Player.inline.handleRemovedNode);
      });
    });

    // Expanded media already on the page when its post's sounds are read: 4chan X's Expand
    // All Images expands new replies as they're added, before the player has read them.
    Player.on('add', sound => sound.post && Player.inline._queueExpandedCheck(sound.post));

    Player.on('config:playExpandedImages', Player.inline._handleConfChange);
    Player.on('config:playHoveredImages', Player.inline._handleConfChange);
    Player.inline._handleConfChange();
  },

  /**
	 * Swap the src of any currently-playing inline audio element when sound.src has been
	 * mutated (e.g. by the rerouter toggle). Called from the posts handler after sound.src
	 * is re-derived so that comparing to currentSound.src reflects the new URL.
	 *
	 * For sound-webms (audio+video sync pair) the linked video is paused before the swap
	 * and re-seeked on metadata load so audio and video stay in sync across the reroute.
	 */
  _reloadActiveAudio() {
    // audio.src reads back the URL as the browser normalized it (percent-encoded), while
    // sound.src can hold raw spaces or unicode: compare them in the same form, or an
    // unchanged sound was reloaded.
    const norm = s => {
      try {
        return new URL(s, location.href).href;
      } catch (e) {
        return s;
      }
    };
    Object.values(Player.inline.audio).forEach(audio => {
      const data = audio._inlinePlayer;
      if (!data) return;
      const currentSound = data.sounds[data.index];
      if (!currentSound || !audio.src || norm(audio.src) === norm(currentSound.src)) return;
      // If the current sound is now disallowed for ANY reason (host, sound URL
      // matches a user filter, image MD5 filter), don't swap to the disallowed URL.
      // Skip only on `.invalid` since that's a synthetic flag set by getSounds for
      // sounds that fail decoding, not a user-driven block.
      if (currentSound.disallow && !currentSound.disallow.invalid) return;
      _.swapAudioSrc(audio, currentSound.src, {
        master: data.master || audio,
        getVideo: () => data.isVideo ? data.video : null,
      });
    });
  },

  /**
	 * Start/stop observing for hover images when a dependent conf is changed.
	 */
  _handleConfChange() {
    if (Player.config.playExpandedImages || Player.config.playHoveredImages) {
      Player.inline.start();
    } else {
      Player.inline.stop();
    }
  },

  /**
	 * Check if an added node is an expanded/hover sound image and play the audio.
	 *
	 * @param {Element} node Added node.
	 * @param {Object} [opts] autoplay: false to get it ready without starting it.
	 */
  handleAddedNode(node, opts) {
    try {
      if (node.nodeName !== 'IMG' && node.nodeName !== 'VIDEO') {
        return;
      }
      // A hover preview first: 4chan X reuses the expanded element for it, still classed as one.
      const inHover = node.matches(selectors.hoverImage);
      const isExpandedImage = !inHover && Player.config.playExpandedImages && node.matches(selectors.expandedImage);
      const isHoverImage = inHover && Player.config.playHoveredImages;

      // Moved with its player. Still what it was (4chan X re-threading moves posts): keep it.
      // Something else now (4chan X reuses an expanded video for the hover preview): stop the
      // old player, which was left playing beside a new one.
      if (node._inlineAudio) {
        if ((isExpandedImage || isHoverImage) && node._inlinePlayer.expanded === isExpandedImage) {
          return;
        }
        Player.inline._removeForNode(node);
      }

      if (isExpandedImage || isHoverImage) {
        const isVideo = node.nodeName === 'VIDEO';
        let id;
        try {
          // 4chan X images have the id set. Handy.
          // Otherwise get the parent post, looking up the image link for native hover images, and the id from it.
          id = isChanX
            ? node.dataset.fileID.split('.')[1]
            : (isExpandedImage ? node : document.querySelector(`a[href$="${node.src.replace(/^https?:/, '')}"]`))
              .closest(selectors.posts).id.slice(selectors.postIdPrefix.length);
        } catch (err) {
          return;
        }
        // Check for sounds added to the player.
        let sounds = id && Player.sounds.filter(s => s.post === id && !s.standaloneVideo) || [];
        if (Player.config.expandedAllowFiltered) {
          sounds = sounds.concat(Player.filteredSounds.filter(s => s.post === id && !s.disallow.host));
        }
        if (!sounds.length) {
          return;
        }
        // 4chan XT/neXT's "sound posts" (on by default) put their own autoplaying <audio>
        // right after an expanded [sound=] image, so the sound played twice. It's added in
        // the same task as the image, before it can start: silence and remove it, and give
        // a video back the controls it would have had.
        const otherAudio = isChanX && isExpandedImage && node.nextElementSibling;
        if (otherAudio && otherAudio.nodeName === 'AUDIO') {
          otherAudio.autoplay = false;
          otherAudio.pause();
          otherAudio.removeAttribute('src');
          otherAudio.load();
          otherAudio.remove();
          if (isVideo) {
            const controls = otherAudio.controls;
            node.controls = controls;
            // XT/neXT still think the post has its audio, and turn the video's controls off
            // again once its metadata loads. Without the player's own controls (Expanded
            // Controls off) that left no way to pause or seek, so put them back after them.
            !Player.config.expandedControls && node.addEventListener('loadedmetadata', () => setTimeout(() => {
              node._inlineAudio && (node.controls = controls);
            }), { once: true });
          }
        }
        // Create a new audio element.
        const audio = new Audio(sounds[0].src);
        const aId = audio.dataset.id = Player.inline.idx++;
        const master = isVideo && Player.config.expandedLoopMaster === 'video' ? node : audio;
        Player.inline.audio[aId] = audio;

        // Remember this node is playing audio.
        Player.inline.expandedNodes.push(node);

        // Add some data and cross link the nodes.
        node.classList.add(`${ns}-has-inline-audio`);
        node._inlineAudio = audio;
        audio._inlinePlayer = node._inlinePlayer = {
          master,
          video: node,
          isVideo,
          audio,
          sounds,
          index: 0,
          expanded: isExpandedImage
        };
        // A sound that fails to load moves on to the post's next one, once round.
        audio._inlinePlayer.failed = 0;
        audio.addEventListener('playing', () => audio._inlinePlayer && (audio._inlinePlayer.failed = 0));
        !isVideo && audio.addEventListener('error', () => Player.inline._tryNextAfterError(audio));
        // One expanded image's sound at a time: 4chan X's Expand All Images expanded every
        // post at once, and every sound played over the others.
        // (Only if it's still playing when the event arrives: two started together would
        // otherwise each pause the other.)
        isExpandedImage && audio.addEventListener('play', () => !audio.paused && Player.inline._pauseOtherExpanded(audio));
        // Hiding the post (4chan X's [–]) leaves the expanded media in place but not shown:
        // stop the sound there, as there's nothing left to stop it with. Only for a hidden
        // post: an image is also not shown while it loads, or while 4chan X shows the post
        // inline somewhere else (Forward Hiding), and the sound carries on then.
        if (isExpandedImage) {
          node._inlinePlayer.hiddenCheck = () => {
            if (document.visibilityState === 'visible' && !node.getClientRects().length && Player.inline._inHiddenPost(node)) {
              const master = node._inlinePlayer.master || audio;
              !master.paused && master.pause();
            }
          };
          audio.addEventListener('timeupdate', node._inlinePlayer.hiddenCheck);
        }
        // Link video & audio so they sync.
        if (isVideo) {
          node._linked = audio;
          audio._linked = node;
          // 4chan X (and forks) pause an expanded video without sound of its own while it's
          // off-screen or the tab is hidden, then resume it from where it stopped. When the
          // audio leads, re-sync the video whenever something starts it.
          if (master === audio) {
            // Without the player's controls, the video's own controls are the only ones:
            // pressing play, pause or seeking on them acts on the sound. (Only for the user's
            // own presses: 4chan X pausing it off-screen shouldn't stop the sound.)
            const ownControls = isExpandedImage && !Player.config.expandedControls;
            // A press on the video itself in the last moment: not the sync's own pauses, a
            // loop wrapping round, or 4chan X pausing it (which a click anywhere else
            // shortly before used to count as).
            // Held down (scrubbing the seek bar) counts the whole time, and a second after.
            node._inlinePlayer.lastPress = 0;
            node._inlinePlayer.pressing = false;
            // Whichever of the pair ends it, the other goes too: one left behind made a later
            // unrelated release (a touch scroll starting) count as a press on the video.
            // A cancelled one wasn't a press: the browser took it over for a scroll or zoom (a
            // swipe starting on the video), and 4chan X pausing it as it left the screen
            // stopped the sound.
            const endPress = node._inlinePlayer.endPress = e => {
              window.removeEventListener('pointerup', endPress, true);
              window.removeEventListener('pointercancel', endPress, true);
              clearTimeout(node._inlinePlayer.pressTimeout);
              node._inlinePlayer.lastPress = e && e.type === 'pointercancel' ? 0 : performance.now();
              node._inlinePlayer.pressing = false;
            };
            node._inlinePlayer.markPress = e => {
              if (e.type === 'pointercancel') {
                return endPress(e);
              }
              node._inlinePlayer.lastPress = performance.now();
              // Held with the main button: the release can happen anywhere (dragged off the
              // video), or never reach the page (a context menu), so end it from the window,
              // or after a while at the latest.
              node._inlinePlayer.pressing = e.type === 'pointerdown' && e.button === 0;
              if (node._inlinePlayer.pressing) {
                window.addEventListener('pointerup', endPress, { capture: true, once: true });
                window.addEventListener('pointercancel', endPress, { capture: true, once: true });
                clearTimeout(node._inlinePlayer.pressTimeout);
                node._inlinePlayer.pressTimeout = setTimeout(endPress, 10000);
              }
            };
            if (ownControls) {
              [ 'pointerdown', 'pointerup', 'pointercancel', 'keydown', 'contextmenu' ].forEach(type => node.addEventListener(type, node._inlinePlayer.markPress));
            }
            // Chrome's built-in controls send the page no pointer events at all, so a change
            // to a video that's on show in a visible tab counts as the user's too (4chan X
            // pauses videos when they leave the screen or the tab is hidden), except the ones
            // the sync itself makes. On show: its controls along the bottom are, clear of a
            // fixed header (4chan X counts a video under its header as gone, and pauses it).
            const onShow = () => {
              if (document.visibilityState !== 'visible') {
                return false;
              }
              const rect = node.getBoundingClientRect();
              const { top, bottom } = Player.position.getHeaderOffset();
              return rect.width > 0 && rect.bottom > top + 20 && rect.bottom - 40 < window.innerHeight - bottom;
            };
            const byUser = () => ownControls && (node._inlinePlayer.pressing
              || performance.now() - node._inlinePlayer.lastPress < 1000
              || (onShow() && performance.now() - (node._syncPauseAt || 0) > 300));
            // 4chan X plays a video again by itself after pausing it (back on screen, the tab
            // shown again): that's not the user starting it.
            node._inlinePlayer.resync = () => {
              const autoResume = node._inlinePlayer.autoPaused;
              node._inlinePlayer.autoPaused = false;
              audio.paused && !autoResume && byUser()
                ? audio.play().catch(() => {})
                : Player.controls.sync(audio);
            };
            node.addEventListener('play', node._inlinePlayer.resync);
            if (ownControls) {
              node._inlinePlayer.forwardPause = () => {
                if (byUser()) {
                  !audio.paused && audio.pause();
                } else if (performance.now() - (node._syncPauseAt || 0) > 300) {
                  node._inlinePlayer.autoPaused = true;
                }
              };
              // A seek the user started is forwarded however long it takes to finish. Where it
              // started from, read now: by 'seeked' a loop wrapping round has already reported
              // its new time.
              node._inlinePlayer.noteSeek = () => {
                node._inlinePlayer.seekFrom = node._inlinePlayer.lastTime;
                byUser() && (node._inlinePlayer.userSeek = true);
              };
              // Where the video was, to tell its loop wrapping round from a seek.
              node._inlinePlayer.trackTime = () => node._inlinePlayer.lastTime = node.currentTime;
              node.addEventListener('timeupdate', node._inlinePlayer.trackTime);
              node._inlinePlayer.forwardSeek = () => {
                const userSeek = node._inlinePlayer.userSeek || byUser();
                node._inlinePlayer.userSeek = false;
                const wrapped = node.loop && node.currentTime < 0.5 && node._inlinePlayer.seekFrom > node.duration - 1;
                // Not the seeks the sync makes, or the loop.
                if (!userSeek || wrapped || performance.now() - (node._syncSeekAt || 0) < 1000) {
                  return;
                }
                node._userSeekAt = performance.now();
                // The video loops under a longer sound: keep the sound in the same loop.
                const d = node.duration;
                audio.currentTime = d > 0 && isFinite(d) && audio.duration > d
                  ? Math.floor(audio.currentTime / d) * d + node.currentTime
                  : node.currentTime;
              };
              node.addEventListener('pause', node._inlinePlayer.forwardPause);
              node.addEventListener('seeking', node._inlinePlayer.noteSeek);
              node.addEventListener('seeked', node._inlinePlayer.forwardSeek);
            }
          }
        }

        // Start from the beginning taking the volume from the main player. (The src was set
        // when it was created; setting it again restarted the download.)
        audio.volume = Player.audio.volume;
        audio.currentTime = 0;

        // Add the sync handlers to which source is master.
        Player.inline.updateSyncListeners(master, 'add');

        // A dead [sound=] link: the video would wait for the audio forever, frozen and with
        // its controls taken away. Let it play on its own with its own controls instead.
        if (isVideo) {
          node._inlinePlayer.audioError = () => {
            // Another of the post's sounds is tried first (below).
            if (node._inlineAudio !== audio || Player.inline._tryNextAfterError(audio)) {
              return;
            }
            node.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
            audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
            node.controlsObserver && node.controlsObserver.disconnect();
            node._linked = audio._linked = null;
            node.controls = true;
            node.play().catch(() => {});
          };
          audio.addEventListener('error', node._inlinePlayer.audioError);
        }

        // Show the player controls for expanded images/videos.
        const showPlayerControls = isExpandedImage && Player.config.expandedControls;

        if (isVideo && showPlayerControls) {
          // Remove the default controls, and remove them again when 4chan X tries to add them.
          // (What they were is kept to give them back if the player lets go of the video. 4chan X
          // can add them after the video is in the page, so one it added counts as well.)
          const data = node._inlinePlayer;
          data.origControls = node.controls;
          node.controls = false;
          node.controlsObserver = new MutationObserver(records => {
            if (records.some(r => r.attributeName === 'controls') && node.hasAttribute('controls')) {
              data.origControls = true;
            }
            node.controls = false;
          });
          node.controlsObserver.observe(node, { attributes: true });
          // Play/pause the audio instead when the video is clicked.
          node._inlinePlayer.clickToggle = () => Player.inline.playPause(aId);
          node.addEventListener('click', node._inlinePlayer.clickToggle);
        }

        if (opts && opts.autoplay === false) {
          // Found already expanded in a new reply (Expand All Images): ready, but not started.
          // It could be anywhere on the page, and would take over from what's playing.
          showPlayerControls && addControls();
        } else if (isVideo && (node.readyState < 3 || audio.readyState < 3)) {
          // For videos wait for both to load before playing.
          audio.pause();
          node.pause();
          // Set the add controls function so playOnceLoaded can run it when it's ready.
          node._inlinePlayer.pendingControls = showPlayerControls && addControls;
          node.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
          audio.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
        } else {
          showPlayerControls && addControls();
          // play() rejects benignly when superseded by a newer load/pause or when
          // autoplay is blocked; real failures surface via the 'error' event.
          audio.play().catch(() => {});
        }

        function addControls() {
          delete node._inlinePlayer.pendingControls;
          node.parentNode.classList.add(`${ns}-has-controls`);
          // Create the controls and store the bars on the audio node for reference. Avoid checking the DOM.
          const controls = audio._inlinePlayer.controls = _.element(controlsTemplate({
            audio,
            multiple: sounds.length > 1,
            audioId: aId,
            inline: true,
            actions: {
              previous: `inline.previous("${aId}")`,
              playPause: `inline.playPause("${aId}")`,
              next: `inline.next("${aId}")`,
              seek: `controls.handleSeek($event, "${aId}")`,
              mute: `inline.mute("${aId}")`,
              volume: `controls.handleVolume($event, "${aId}")`
            }
          }), node.parentNode);
          // On native 4chan the expanded media sits in the post's whole file block: keep the
          // controls over the media itself (they spanned the block, wider than a small video).
          if (!isChanX && typeof ResizeObserver === 'function') {
            const fit = () => {
              if (!node.isConnected || node.offsetParent !== node.parentNode) {
                return;
              }
              controls.style.left = node.offsetLeft + 'px';
              controls.style.right = 'auto';
              controls.style.width = node.offsetWidth + 'px';
              controls.style.bottom = Math.max(0, node.parentNode.clientHeight - node.offsetTop - node.offsetHeight) + 'px';
            };
            node._inlinePlayer.controlsFit = new ResizeObserver(fit);
            node._inlinePlayer.controlsFit.observe(node);
            fit();
          }
          // Don't want to close the expanded image or open the image when the controls are clicked.
          controls.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
          });
          // 4chan neXT handles a click on the expanded media's link before it gets here (on its
          // way down), so that didn't stop it and every click on these closed the media. Like
          // 4chan X it leaves alone clicks on a video's own controls, which it knows by their
          // `controls` property: mark these the same way. (The icons are all there from the
          // start, only shown or hidden, so marking them now covers whatever gets clicked.)
          [ controls, ...controls.querySelectorAll('*') ].forEach(el => {
            el.controls = true;
          });
          audio.volumeBar = controls.querySelector(`.${ns}-volume-bar .${ns}-current-bar`);
          audio.currentTimeBar = controls.querySelector(`.${ns}-seek-bar .${ns}-current-bar`);
          Player.controls.updateProgressBarPosition(audio.volumeBar, audio.volume, 1);
        }
      }
    } catch (err) {
      Player.logError('Failed to play sound.', err);
    }
  },

  /**
	 * Pause every other expanded image's sound (by pausing what leads it, so the sync doesn't
	 * start it again), including one still waiting for its video to load.
	 */
  _pauseOtherExpanded(playing) {
    Object.values(Player.inline.audio).forEach(audio => {
      const data = audio._inlinePlayer;
      if (audio === playing || !data || !data.expanded) {
        return;
      }
      audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      data.video && data.video.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      // A video still loading gets its controls when it's ready to play; it won't now, so
      // give them to it here.
      data.pendingControls && data.pendingControls();
      const master = data.master || audio;
      !master.paused && master.pause();
    });
  },

  /**
	 * Check if a removed node is an expanded/hover sound image and stop the audio.
	 *
	 * @param {Element} node Added node.
	 */
  handleRemovedNode(node) {
    // Moved rather than removed (4chan X re-threading re-appends posts): it's back on the
    // page by now, so keep its player.
    if (node.isConnected) {
      return;
    }
    const nodes = [ node ];
    node.querySelectorAll && nodes.push(...node.querySelectorAll(`.${ns}-has-inline-audio`));
    nodes.forEach(node => {
      if (node._inlineAudio) {
        Player.inline._removeForNode(node);
      }
    });
  },

  /**
	 * Look inside new content: copies (4chan X's inline quotes clone a post as it is, ids
	 * ending in _N) get our dead controls stripped, and expanded media in new posts gets a
	 * player.
	 */
  _handleAddedTree(root) {
    // Never the player's own interface (its controls aren't an inline player's).
    if (Player.container && (Player.container === root || Player.container.contains(root) || root.contains(Player.container))) {
      return;
    }
    root.querySelectorAll(`.${ns}-has-controls > .${ns}-controls`).forEach(controls => {
      const media = controls.parentNode && controls.parentNode.querySelector(`.${ns}-has-inline-audio`);
      if (!media || !media._inlineAudio) {
        controls.parentNode && controls.parentNode.classList.remove(`${ns}-has-controls`);
        controls.remove();
      }
    });
    root.querySelectorAll(`.${ns}-has-inline-audio`).forEach(media => !media._inlineAudio && media.classList.remove(`${ns}-has-inline-audio`));
    root.querySelectorAll('img, video').forEach(media => {
      const post = media.closest(selectors.posts);
      const isCopy = post && /_\d+$/.test(post.id);
      !isCopy && !media._inlineAudio && Player.inline.handleAddedNode(media);
    });
  },

  /**
	 * Look for expanded media in posts whose sounds were just added (once all of a batch are).
	 */
  _queueExpandedCheck(postId) {
    if (!Player.config.playExpandedImages) {
      return;
    }
    (Player.inline._pendingPosts = Player.inline._pendingPosts || new Set()).add(postId);
    Player.inline._pendingTimer = Player.inline._pendingTimer || setTimeout(() => {
      const posts = Player.inline._pendingPosts;
      Player.inline._pendingPosts = new Set();
      Player.inline._pendingTimer = null;
      posts.forEach(id => {
        const post = document.getElementById(selectors.postIdPrefix + id);
        post && post.querySelectorAll(selectors.expandedImage).forEach(media => {
          !media._inlineAudio && Player.inline.handleAddedNode(media, { autoplay: false });
        });
      });
    });
  },

  /**
	 * Whether the post a node is in has been hidden: by 4chan X (the post hidden, or replaced
	 * by a stub) or by 4chan itself.
	 */
  _inHiddenPost(node) {
    // 4chan X puts a stub first in a hidden post or thread; 4chan hides a thread outright
    // when it's set not to show stubs.
    const hidden = el => el && ((el.firstElementChild && el.firstElementChild.classList.contains('stub'))
      || el.style.display === 'none');
    return !!(node.closest('[hidden], .post-hidden') || hidden(node.closest('.postContainer')) || hidden(node.closest('.thread')));
  },

  /**
	 * Stop and tear down the inline player of an expanded/hover media node.
	 *
	 * @param {Element} node The media node with an inline player.
	 */
  _removeForNode(node) {
    // Stop removing controls.
    node.controlsObserver && node.controlsObserver.disconnect();
    delete node.controlsObserver;
    // Give a video left on the page (the player turned off while it's expanded) its own
    // controls back, or it played on with no way to pause or seek it. Not when 4chan X
    // reuses it for a hover preview, which has none.
    if ('origControls' in node._inlinePlayer && !node.matches(selectors.hoverImage)) {
      node.controls = node._inlinePlayer.origControls;
    }
    // Stop listening for media events.
    Player.inline.updateSyncListeners(node._inlinePlayer.master, 'remove');
    node._inlinePlayer.resync && node.removeEventListener('play', node._inlinePlayer.resync);
    node._inlinePlayer.forwardPause && node.removeEventListener('pause', node._inlinePlayer.forwardPause);
    node._inlinePlayer.forwardSeek && node.removeEventListener('seeked', node._inlinePlayer.forwardSeek);
    node._inlinePlayer.noteSeek && node.removeEventListener('seeking', node._inlinePlayer.noteSeek);
    node._inlinePlayer.trackTime && node.removeEventListener('timeupdate', node._inlinePlayer.trackTime);
    node._inlinePlayer.hiddenCheck && node._inlineAudio.removeEventListener('timeupdate', node._inlinePlayer.hiddenCheck);
    node._inlinePlayer.markPress && [ 'pointerdown', 'pointerup', 'pointercancel', 'keydown', 'contextmenu' ]
      .forEach(type => node.removeEventListener(type, node._inlinePlayer.markPress));
    node._inlinePlayer.endPress && node._inlinePlayer.endPress();
    clearTimeout(node._inlinePlayer.pressTimeout);
    node._inlinePlayer.audioError && node._inlineAudio.removeEventListener('error', node._inlinePlayer.audioError);
    // 4chan X reuses the expanded element on the next expand, so don't leave this behind.
    node._inlinePlayer.clickToggle && node.removeEventListener('click', node._inlinePlayer.clickToggle);
    // Remove controls.
    node._inlinePlayer.controlsFit && node._inlinePlayer.controlsFit.disconnect();
    const controls = node._inlineAudio._inlinePlayer.controls;
    if (controls) {
      controls.parentNode.classList.remove(`${ns}-has-controls`);
      controls.parentNode.removeChild(controls);
    }
    // Cancel any pending rerouter reload so its loadedmetadata/error listeners don't
    // outlive the audio element they were attached to.
    node._inlineAudio._pendingReroute && node._inlineAudio._pendingReroute();
    // Stop and unload the audio, and clean up the data. Only pausing left it downloading
    // the whole file: skimming hovered thumbnails started a full download for each.
    const audio = node._inlineAudio;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio._linked = null;
    delete Player.inline.audio[audio.dataset.id];
    delete node._inlineAudio;
    delete node._linked;
    // Leave the element clean: 4chan X reuses it for the next expand or a hover preview.
    node.classList.remove(`${ns}-has-inline-audio`);
    delete node._inlinePlayer;
    Player.inline.expandedNodes = Player.inline.expandedNodes.filter(n => n !== node);
  },

  /**
	 * Set audio/video sync listeners on a video for an inline sound webm.
	 *
	 * @param {Element} video Video node.
	 * @param {String} action add or remove.
	 */
  updateSyncListeners(node, action) {
    if (node.nodeName === 'VIDEO' || node.nodeName === 'AUDIO') {
      const audio = node._inlineAudio || node;
      if (action === 'remove') {
        const video = audio._inlinePlayer.video;
        video.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
        audio.removeEventListener('canplaythrough', Player.actions.playOnceLoaded);
      }
      Object.entries(Player.inline.mediaEvents).forEach(([ event, handler ]) => {
        node[`${action}EventListener`](event, Player.getHandler(handler));
      });
      // Volume belongs to the audio even when the video is the master, so listen there
      // too or the inline volume bar and mute icon never update.
      if (audio !== node) {
        audio[`${action}EventListener`]('volumechange', Player.getHandler(Player.inline.mediaEvents.volumechange));
      }
    }
  },

  /**
	 * Start observing for expanded/hover images.
	 */
  start() {
    Player.inline.observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  },

  /**
	 * Stop observing for expanded/hover images.
	 */
  stop() {
    Player.inline.observer.disconnect();
    Player.inline.expandedNodes.forEach(Player.inline._removeForNode);
    Player.inline.expandedNodes = [];
  },

  /**
	 * Handle previous click for inline controls.
	 *
	 * @param {String} audioId Identifier of the inline audio.
	 */
  previous(audioId) {
    const audio = Player.inline.audio[audioId];
    // The master (the video, with "Master Source: Video") drives the other.
    const master = audio && audio._inlinePlayer.master;
    if (master && master.currentTime > 3) {
      master.currentTime = 0;
    } else {
      Player.inline._movePlaying(audioId, -1);
    }
  },

  /**
	 * Handle next click for inline controls.
	 *
	 * @param {String} audioId Identifier of the inline audio.
	 */
  next(audioId) {
    Player.inline._movePlaying(audioId, 1);
  },

  /**
	 * After a sound fails, play the post's next sound if there is one it hasn't tried since
	 * one last played. Returns whether it did. A catbox sound is first retried once on its
	 * fatbox mirror (per the Fatbox Rerouter setting); that also counts as handled.
	 */
  _tryNextAfterError(audio) {
    const data = audio._inlinePlayer;
    if (!data) {
      return false;
    }
    const sound = data.sounds[data.index];
    // A filtered sound playing here under Expanded Allow Filtered only needs an allowed host.
    const alt = sound && Player.posts.mirrorAlternate(sound, { hostOnly: !!sound.disallow });
    if (alt) {
      // Only resume what was playing: an expanded image found by Expand All Images isn't
      // started, and a video waiting for both to load resumes from its canplaythrough
      // listeners. Read before the src change, which leaves the element paused.
      const wasPlaying = !data.master.paused;
      // Drop a pending rerouter swap so it can't overwrite the mirror, then retry once.
      audio._pendingReroute && audio._pendingReroute();
      // The sound is also the playlist's: its row links use the new src too.
      Player.posts.useMirror(sound, alt);
      audio.src = alt;
      if (wasPlaying) {
        data.master.play().catch(() => {});
        // A playing video master fires no event that would start the reloaded audio (its
        // sync listeners are on the video): line the audio up with it once it can play.
        data.master !== audio && audio.addEventListener('canplay', () => Player.controls.sync(data.master), { once: true });
      }
      return true;
    }
    // The mirror failed too: go back to the sound's own link for the next try. The element
    // is left alone: loading it again would only fail into a new retry.
    sound && Player.posts.resetMirror(sound) && Player.playlist.refreshRow(sound);
    if (data.sounds.length < 2 || ++data.failed >= data.sounds.length
      // With Repeat off there's nothing after the last one.
      || (Player.config.expandedRepeat === 'none' && data.index + 1 >= data.sounds.length)) {
      return false;
    }
    Player.inline._movePlaying(audio.dataset.id, 1);
    return true;
  },

  _movePlaying(audioId, dir) {
    const audio = Player.inline.audio[audioId];
    const data = audio && audio._inlinePlayer;
    if (!data) {
      return;
    }
    const count = data.sounds.length;
    const repeat = Player.config.expandedRepeat;
    if (repeat !== 'none' || data.index + dir >= 0 && data.index + dir < count) {
      const index = (data.index + dir + count) % count;
      // The same sound again (a post with one sound looping, or Repeat One): rewind it.
      // Setting the src again reloaded the file, so a sound webm froze on every loop while
      // the audio buffered again. (Not after it failed to load, where loading it again is a
      // retry, or with a rerouter swap still pending.)
      if (index === data.index && audio.src && !audio.error && !audio._pendingReroute) {
        data.master.currentTime = 0;
        // Line the video up now too when the sound leads (the sync would on 'play').
        if (data.isVideo && data.master === audio && audio._linked === data.video) {
          data.video.currentTime = 0;
          data.video._syncSeekAt = performance.now();
        }
        data.master.play().catch(() => {});
        return;
      }
      data.index = index;
      // Cancel any pending rerouter swap so its onLoad/onError listeners can't
      // fire against the navigated src and revert to the previous sound.
      audio._pendingReroute && audio._pendingReroute();
      audio.src = data.sounds[data.index].src;
      // Link the video again: a dead sound before this one unlinked it to let it play alone.
      if (data.isVideo) {
        data.video._linked = audio;
        audio._linked = data.video;
      }
      if (data.controls) {
        const prev = data.controls.querySelector(`.${ns}-previous-button`);
        const next = data.controls.querySelector(`.${ns}-next-button`);
        prev && prev.classList[repeat !== 'all' && data.index === 0 ? 'add' : 'remove']('disabled');
        next && next.classList[repeat !== 'all' && data.index === count - 1 ? 'add' : 'remove']('disabled');
      }
      // For videos wait for both to load before playing.
      if (data.isVideo && (data.video.readyState < 3 || audio.readyState < 3)) {
        data.master.currentTime = 0;
        data.master.pause();
        data.video.pause();
        data.video.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
        audio.addEventListener('canplaythrough', Player.actions.playOnceLoaded);
      } else {
        data.master.currentTime = 0;
        // Reject benignly when superseded / autoplay-blocked; 'error' handles real failures.
        data.master.play().catch(() => {});
      }
    }
  },

  /**
	 * Handle play/pause click for inline controls.
	 *
	 * @param {String} audioId Identifier of the inline audio.
	 */
  playPause(audioId) {
    const audio = Player.inline.audio[audioId];
    // Toggle the master: its events drive the sync, so toggling the other one (the audio
    // when the video is master) left the video looping and was undone by the next sync.
    const master = audio && audio._inlinePlayer.master;
    master && (master.paused ? master.play().catch(() => {}) : master.pause());
  },

  /**
	 * Handle mute click for inline controls.
	 *
	 * @param {String} audioId Identifier of the inline audio.
	 */
  mute(audioId) {
    const audio = Player.inline.audio[audioId];
    audio && (audio.volume = (Player._lastVolume || 0.5) * !audio.volume);
  }
};
