const cssTemplate = require('../../scss/style.scss');
const cssVarsTemplate = require('../../scss/root.scss');
const css4chanXPolyfillTemplate = require('../../scss/4chan-x-polyfill.scss');

const menus = {
  themes: require('./templates/themes_menu.tpl'),
  views: require('./templates/views_menu.tpl')
};

const dismissedContentCache = {};
const dismissedRestoreCache = {};

const noSleep = typeof NoSleep === 'function' && new NoSleep();
// Only for the element currently playing (the audio element, or the video element for a
// standalone video).
// enable() returns a promise that rejects while the page is hidden (a track changing in a
// background tab): it's taken again when the page is shown (see _initNoSleep).
// Not when it already holds one: NoSleep takes a new lock on every enable() and forgets
// the old one, which then never gets released (every skip while playing leaked one).
const enableNoSleep = e => e.currentTarget === Player.audio && !noSleep.isEnabled && !noSleep._wakeLock
  && Promise.resolve(noSleep.enable()).catch(() => {});
const disableNoSleep = e => e.currentTarget === Player.audio && noSleep.disable();

module.exports = {
  atRoot: [ 'show', 'hide' ],
  public: [ 'show', 'hide' ],
  template: require('./templates/body.tpl'),
  _noSleepEnabled: false,

  async initialize() {
    try {
      Player.display.dismissed = (await GM.getValue('dismissed')).split(',');
    } catch (err) {
      Player.display.dismissed = [];
    }
    // Reset marquees when a new sound is played.
    Player.on('playsound', () => {
      Player.display._marquees = {};
      !Player.display._marqueeTO && Player.display.runTitleMarquee();
    });
    // Store the rem size
    Player.remSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
    // Set up no sleep
    Player.on('config:preventSleep', Player.display._initNoSleep);
    Player.display._initNoSleep(Player.config.preventSleep);
    // Bind the video element too once it exists.
    Player.on('rendered', () => Player.display._initNoSleep(Player.config.preventSleep));
    // Close dialogs when the user clicks anywhere or presses escape.
    document.body.addEventListener('click', Player.display.closeDialogs);
    // Escape closes every dialog, including one with focus inside (passing the event made
    // dialogs that allow clicks inside, like the theme save form, stay open).
    document.body.addEventListener('keydown', e => e.key === 'Escape' && Player.display.closeDialogs());
    // Update fullscreen details when details are changed/loaded
    Player.on('playsound', Player.display.updateFullScreenDetails);
    Player.on('tags-loaded', sound => sound === Player.playing && Player.display.updateFullScreenDetails());
  },

  /**
	 * Create the player show/hide button in to the 4chan X header.
	 */
  async createPlayerButton() {
    // Wait for the body to exist just in case.
    if (!document.body) {
      await _.waitFor('body');
    }

    if (Site === 'FoolFuuka') {
      // Add a sounds link in the nav for archives
      const nav = document.querySelector('.navbar-inner .nav:nth-child(2)');
      // Without the nav the link was built detached and never shown: use the fixed button.
      if (!nav) {
        Player.display._createLauncher();
        return;
      }
      const li = _.element('<li><a href="javascript:;">Sounds</a></li>', nav);
      li.children[0].addEventListener('click', Player.display.toggle);
    } else if (Site === 'Fuuka') {
      const br = document.querySelector('div:has(#simple-search-form) + hr');
      // Not every warosu page has the search form; don't abort initialising over a button,
      // but still give a way to open the player.
      if (!br) {
        Player.display._createLauncher();
        return;
      }
      br.parentNode.insertBefore(document.createTextNode('['), br);
      _.element('<a href="#" @click.prevent="display.toggle">Sounds</a>', br, 'beforebegin');
      br.parentNode.insertBefore(document.createTextNode(']'), br);
    } else if (isChanX || isChanXT || document.documentElement.classList.contains('fourchan-x') || document.documentElement.classList.contains('fourchan-xt') || document.getElementById('shortcuts')) {
      // Wait for the settings icon to appear, which indicates the bar is populated.
      let ref = await _.waitFor('#shortcut-settings', 2000);
      let parent = ref && ref.parentNode;

      // If we timed out waiting for settings, make sure we at least have the shortcuts bar.
      if (!ref) {
        parent = await _.waitFor('#shortcuts', 1000);
      }

      if (parent) {
        const isXT = isChanXT || document.documentElement.classList.contains('fourchan-xt');
        const html = `<span id="shortcut-sounds" class="shortcut brackets-wrap" data-index="0">
					<a href="#" @click.prevent="display.toggle" class="${isXT ? 'settings-link' : 'fa fa-play-circle'}" title="Sounds">
						${isXT ? '<span class="icon--alt-text">Sounds</span><svg xmlns="http://www.w3.org/2000/svg" class="icon" viewBox="0 0 512 512"><path d="M0 256a256 256 0 1 1 512 0 256 256 0 1 1-512 0m188.3-108.9c-7.6 4.2-12.3 12.3-12.3 20.9v176c0 8.7 4.7 16.7 12.3 20.9s16.8 4.1 24.3-.5l144-88c7.1-4.4 11.5-12.1 11.5-20.5s-4.4-16.1-11.5-20.5l-144-88c-7.4-4.5-16.7-4.7-24.3-.5z" fill="currentColor"></path></svg>' : 'Sounds'}
					</a>
				</span>`;
        _.element(html, ref || parent, ref ? 'beforebegin' : 'beforeend');
      } else {
        // The shortcuts bar never appeared: fall back to the fixed button.
        Player.display._createLauncher();
      }
    } else {
      // Add a [Sounds] link in the top and bottom nav for native 4chan.
      const links = [ ...document.querySelectorAll('#settingsWindowLink, #settingsWindowLinkBot') ].map(function (link) {
        const soundsLink = _.element('<a href="#" @click.prevent="display.toggle">Sounds</a>', link, 'beforebegin');
        link.parentNode.insertBefore(document.createTextNode('] ['), link);
        return soundsLink;
      });
      // Those links live in the desktop nav bars, which 4chan's mobile view and StyleChan's
      // "Show Navigation Links" option hide, leaving no way to open the player. Fall back to
      // a small fixed button then. Checked after layout so stylesheets have applied.
      // Also when the window is narrowed later (4chan's mobile view hides them below 480px).
      let launcher = null;
      const checkLinks = () => {
        const hidden = !links.some(link => link.getClientRects().length);
        if (hidden && !launcher) {
          launcher = Player.display._createLauncher();
        }
        launcher && (launcher.style.display = hidden ? '' : 'none');
      };
      requestAnimationFrame(checkLinks);
      let resizeFrame = null;
      window.addEventListener('resize', () => {
        resizeFrame = resizeFrame || requestAnimationFrame(() => {
          resizeFrame = null;
          checkLinks();
        });
      });
    }
  },

  /**
   * Add the small fixed open button, for pages where no [Sounds] link could be put in place.
   */
  _createLauncher() {
    return _.element(`<a href="#" class="${ns}-launcher" title="4chan Sounds" @click.prevent="display.toggle">${Icons.playFill}</a>`, document.body);
  },

  /**
	 * Render the player.
	 */
  async render() {
    try {
      if (Player.container) {
        // remove(), not body.removeChild: in native threads the container is in .board.
        Player.container.remove();
        // Don't detach the stylesheet — we just rewrite its innerHTML below.
        // Detaching it here without re-attachment leaves the page un-styled on
        // any subsequent render() call (the `||` below preserves the detached node).
      }

      // Create the main stylesheet on the first render; reuse it on subsequent ones.
      Player.stylesheet = Player.stylesheet || _.element('<style id="sound-player-css"></style>', document.head);
      Player.stylesheet.innerHTML = (!isChanX ? '/* 4chanX Polyfill */\n\n' + css4chanXPolyfillTemplate() : '')
				+ '\n\n/* Sounds Player CSS */\n\n' + cssTemplate();
      Player.display.updateCSSVars();

      // Create the main player. For native threads put it in the threads to get free quote previews.
      const parent = Thread && !isChanX && document.body.querySelector('.board') || document.body;
      Player.container = _.element(Player.display.template(), parent);
      // That's inside 4chan's post form (#delform): Enter in one of the player's text fields
      // submitted it, clicking the player's first button (Create, which uploads) or the
      // form's Delete button. Enter in a field does nothing beyond the field's own handling.
      // Stopped on keypress, where browsers submit, so keydown still reaches hotkeys (an
      // Enter binding in the search box), and only for text fields (Enter opens a file
      // picker). The change Enter would have made is still sent.
      // (Checkboxes submit on Enter too.)
      const textTypes = [ 'text', 'search', 'number', 'url', 'email', 'password', 'tel' ];
      const ownAction = [ 'file', 'button', 'submit', 'reset', 'image' ];
      Player.container.addEventListener('keypress', e => {
        const input = e.target;
        if (e.key === 'Enter' && input.nodeName === 'INPUT' && input.form && !ownAction.includes(input.type)) {
          e.preventDefault();
          textTypes.includes(input.type) && input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });

      await Player.trigger('rendered');
    } catch (err) {
      Player.logError('There was an error rendering the sound player.', err);
      // Can't recover, throw.
      throw err;
    }
  },

  updateCSSVars() {
    // Insert the stylesheet if it doesn't exist. 4chan X polyfill, sound player styling, and user styling.
    Player.varsCSS = Player.varsCSS || _.element('<style id="sound-player-css-vars"></style>', document.head);
    Player.varsCSS.innerHTML = '\n\n/* Sounds Player CSS variables */\n\n' + cssVarsTemplate();
  },

  /**
	 * Change what view is being shown
	 */
  async setViewStyle(style) {
    // Get the size and style prior to switching.
    const previousStyle = Player.config.viewStyle;

    // Exit fullscreen before changing to a different view.
    if (style !== 'fullscreen') {
      document.fullscreenElement && document.exitFullscreen();
    }

    // Change the style.
    Player.set('viewStyle', style);
    Player.container.setAttribute('data-view-style', style);

    if (style === 'playlist' || style === 'image') {
      Player.controls.preventWrapping();
    }
    // Try to reapply the pre change sizing unless it was fullscreen.
    if (previousStyle !== 'fullscreen' || style === 'fullscreen') {
      const [ width, height ] = (await GM.getValue('size') || '').split(':');
      width && height && Player.position.resize(parseInt(width, 10), parseInt(height, 10));
      Player.position.setPostWidths();
    }

    Player.trigger('view', style, previousStyle);
  },

  /**
	 * Togle the display status of the player.
	 */
  toggle() {
    if (Player.container.style.display === 'none') {
      Player.theme.applyBoardTheme();
      Player.show();
    } else {
      Player.hide();
    }
  },

  /**
	 * Hide the player. Stops polling for changes, and pauses the aduio if set to.
	 */
  hide() {
    // Hiding the fullscreen element's container would leave a blank fullscreen page.
    document.fullscreenElement && Player.container.contains(document.fullscreenElement) && document.exitFullscreen();
    Player.container.style.display = 'none';

    Player.isHidden = true;
    Player.trigger('hide');
  },

  /**
	 * Show the player. Reapplies the saved position/size, and resumes loaded amount polling if it was paused.
	 */
  async show() {
    if (!Player.container.style.display) {
      return;
    }
    Player.container.style.display = null;

    Player.isHidden = false;
    await Player.trigger('show');
  },

  /**
	 * Stop playback and close the player.
	 */
  async close() {
    Player.stop();
    Player.hide();
  },

  /**
	 * Toggle the video/image and controls fullscreen state
	 */
  async toggleFullScreen() {
    if (!document.fullscreenElement) {
      // Make sure the player (and fullscreen contents) are visible first.
      if (Player.isHidden) {
        Player.show();
      }
      Player.$(`.${ns}-player`).requestFullscreen();
      document.body.addEventListener('pointermove', Player.display._fullscreenMouseMove);
      Player.display._fullscreenMouseMove();
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
      document.body.removeEventListener('pointermove', Player.display._fullscreenMouseMove);
    }
  },

  _fullscreenMouseMove() {
    Player.container.classList.remove('cursor-inactive');
    Player.display.fullscreenCursorTO && clearTimeout(Player.display.fullscreenCursorTO);
    Player.display.fullscreenCursorTO = setTimeout(function () {
      Player.container.classList.add('cursor-inactive');
    }, 2000);
  },

  updateFullScreenDetails() {
    const tags = Player.playing.tags || {};
    // textContent, not innerHTML: the name comes from the post filename and the tags
    // from ID3 data in the hosted file, both of which are untrusted.
    document.querySelector('.fullscreen-details').textContent = [
      Player.playing.name,
      [ tags.title, tags.artist ].filter(Boolean).join(' - ')
    ].filter(Boolean).join(' • ') || Player.playing.title;
  },

  /**
	 * Handle the fullscreen state being changed
	 */
  _handleFullScreenChange() {
    if (document.fullscreenElement) {
      Player.display.setViewStyle('fullscreen');
      document.querySelector(`.${ns}-image-link`).removeAttribute('href');
    } else {
      if (Player.playing) {
        document.querySelector(`.${ns}-image-link`).href = Player.playing.image;
      }
      Player.playlist.restore();
      // Exiting fullscreen via Esc / browser UI never calls toggleFullScreen, so tear
      // down the cursor-hiding pointermove listener and timer here too — otherwise it
      // leaks onto document.body and keeps toggling cursor-inactive across the page.
      document.body.removeEventListener('pointermove', Player.display._fullscreenMouseMove);
      clearTimeout(Player.display.fullscreenCursorTO);
      Player.container && Player.container.classList.remove('cursor-inactive');
    }
    Player.controls.preventWrapping();
  },

  async restore(restore) {
    const restoreIndex = Player.display.dismissed.indexOf(restore);
    if (restore && restoreIndex > -1) {
      Player.display.dismissed.splice(restoreIndex, 1);
      Player.$all(`[data-restore-id="${CSS.escape(restore)}"]`).forEach(el => {
        _.element(dismissedContentCache[restore], el, 'beforebegin');
        el.parentNode.removeChild(el);
      });
      await GM.setValue('dismissed', Player.display.dismissed.join(','));
    }
  },

  async dismiss(dismiss) {
    if (dismiss && !Player.display.dismissed.includes(dismiss)) {
      Player.display.dismissed.push(dismiss);
      Player.$all(`[data-dismiss-id="${dismiss}"]`).forEach(el => {
        _.element(`<a href="#" data-restore-id="${dismiss}" @click.prevent='display.restore("${dismiss}")'>${dismissedRestoreCache[dismiss]}</a>`, el, 'beforebegin');
        el.parentNode.removeChild(el);
      });
      await GM.setValue('dismissed', Player.display.dismissed.join(','));
    }
  },

  ifNotDismissed(name, restore, text) {
    dismissedContentCache[name] = text;
    dismissedRestoreCache[name] = restore;
    return Player.display.dismissed.includes(name)
      ? `<a href="#" data-restore-id="${name}" @click.prevent='display.restore("${name}")'>${restore}</a>`
      : text;
  },

  /**
	 * Display a menu
	 */
  showMenu(relative, menu, parent) {
    const dialog = typeof menu === 'string' ? _.element(menus[menu]()) : menu;
    Player.display.closeDialogs();
    parent || (parent = Player.container);
    parent.appendChild(dialog);

    // Position the menu.
    Player.position.showRelativeTo(dialog, relative);

    // Add the focused class handler
    dialog.querySelectorAll('.entry').forEach(el => {
      el.addEventListener('mouseenter', e => {
        Player.display._setFocusedMenuItem(e);
        el.dispatchEvent(new CustomEvent('entry-focus'));
      });
    });
    // Allow clicks of sub menus
    dialog._keepOpenFor = Array.from(dialog.querySelectorAll('.entry.has-submenu'));
    dialog._closeFor = Array.from(dialog.querySelectorAll('.submenu'));

    Player.trigger('menu-open', dialog);
  },

  _setFocusedMenuItem(e) {
    const submenu = e.currentTarget.querySelector('.submenu');
    const menu = e.currentTarget.closest('.dialog');
    const currentFocus = menu.querySelectorAll('.focused');
    currentFocus.forEach(el => {
      el.classList.remove('focused', 'submenu-open');
      el.dispatchEvent(new CustomEvent('entry-blur'));
    });
    // 4chan-neXT's mobile layout restyles #menu and only opens a submenu on .submenu-open.
    e.currentTarget.classList.add('focused', 'submenu-open');
    // Move the menu to the other side if there isn't room.
    if (submenu && submenu.getBoundingClientRect().right > document.documentElement.clientWidth) {
      submenu.style.inset = '0px 100% auto auto';
    }
  },

  /**
	 * Close any open menus.
	 */
  closeDialogs(e) {
    document.querySelectorAll(`.${ns}-dialog`).forEach(dialog => {
      const clickableElements = (dialog._keepOpenFor || []).concat(dialog.dataset.allowClick ? dialog : []);
      // Close the dialog if there's no event...
      const closeDialog = !e
				// ...the event was not for an element that allows the dialog to stay open
				|| !clickableElements.find(el => el === e.target || el.contains(e.target))
				// ...or the event was for an element explicitly set to close the dialog.
				|| (dialog._closeFor || []).find(el => el === e.target || el.contains(e.target));
      if (closeDialog) {
        dialog.parentNode.removeChild(dialog);
        Player.trigger('menu-close', dialog);
      }
    });
  },

  async runTitleMarquee() {
    Player.display._marqueeTO = setTimeout(Player.display.runTitleMarquee, 1000);
    // Skip the per-tick layout reads for the player's own marquees while it's hidden — they
    // have nothing visible to scroll. Not the ones outside it: the 4chan X controls show
    // exactly then (by default). The timer stays alive so it resumes when shown.
    const titles = [ ...document.querySelectorAll(`.${ns}-title-marquee`) ]
      .filter(title => !(Player.isHidden && Player.container && Player.container.contains(title)));
    titles.forEach(title => {
      const offset = title.parentNode.getBoundingClientRect().width - (title.scrollWidth + 1);
      const location = title.getAttribute('data-location');
      // Fall out if the title is fully visible.
      if (offset >= 0) {
        return title.style.marginLeft = null;
      }
      const data = Player.display._marquees[location] = Player.display._marquees[location] || {
        direction: 1,
        position: parseInt(title.style.marginLeft, 10) || 0
      };
      // Pause at each end.
      if (data.pause > 0) {
        data.pause--;
        return;
      }
      data.position -= (20 * data.direction);

      // Pause then reverse direction when the end is reached.
      if (data.position > 0 || data.position < offset) {
        data.position = Math.min(0, Math.max(data.position, offset));
        data.direction *= -1;
        data.pause = 1;
      }

      title.style.marginLeft = data.position + 'px';
    });
  },

  _popoverMouseEnter: e => {
    const icon = e.currentTarget;
    const wide = icon.classList.contains('wide');
    if (!icon.infoEl || !document.contains(icon.infoEl)) {
      // A post's filter hint while the player is hidden would be invisible in the
      // container, so put popovers for elements outside it in the page.
      const parent = Player.container.contains(icon) ? Player.container : document.body;
      icon.infoEl = _.element(`<div class="${ns}-popover-body ${wide ? 'wide' : ''} ${ns}-dialog dialog">${icon.dataset.content}</div>`, parent);
      icon.infoEl._keepOpenFor = [ icon ];
      Player.position.showRelativeTo(icon.infoEl, icon);
    }
  },

  _popoverMouseLeave: e => {
    const icon = e.currentTarget;
    if (icon.infoEl && !icon.infoEl._clicked) {
      icon.infoEl.parentNode.removeChild(icon.infoEl);
      delete icon.infoEl;
    }
  },

  _popoverClick: e => {
    const icon = e.currentTarget;
    const openPopover = icon.infoEl && document.contains(icon.infoEl);
    if (!openPopover) {
      Player.display._popoverMouseEnter(e);
    } else if (!(icon.infoEl._clicked = !icon.infoEl._clicked)) {
      Player.display._popoverMouseLeave(e);
    }
  },

  _initNoSleep: newValue => {
    if (!noSleep) {
      return;
    }
    const enabled = !!newValue;
    const action = enabled ? 'addEventListener' : 'removeEventListener';
    // Standalone videos play through the video element, so watch it as well as the audio
    // element (only the element current at startup was bound before).
    [ Player.controls._audio || Player.audio, Player.video ].filter(Boolean).forEach(media => {
      media[action]('play', enableNoSleep);
      media[action]('pause', disableNoSleep);
      media[action]('ended', disableNoSleep);
      // A sound that fails, or a new one replacing it, fires neither of those.
      media[action]('error', disableNoSleep);
      media[action]('emptied', disableNoSleep);
    });
    if (enabled !== Player.display._noSleepEnabled && Player.audio && !Player.audio.paused) {
      Promise.resolve(noSleep[enabled ? 'enable' : 'disable']()).catch(() => {});
    }
    Player.display._noSleepEnabled = enabled;
    // NoSleep only takes the wake lock back on its own if it still held one when the page
    // was hidden, not if a track started while hidden. Take it whenever the page is shown
    // during playback.
    if (!Player.display._noSleepVisibility) {
      Player.display._noSleepVisibility = true;
      document.addEventListener('visibilitychange', () => {
        // Not when NoSleep still holds a lock: its own handler takes that back, and taking
        // another here would leave one that disable() doesn't release.
        document.visibilityState === 'visible' && Player.display._noSleepEnabled && Player.audio && !Player.audio.paused
          && !noSleep.isEnabled && !noSleep._wakeLock && Promise.resolve(noSleep.enable()).catch(() => {});
      });
    }
  },

  untz() {
    // document, not Player.$: the picture-in-picture thumbnail moves the image to <body>.
    const container = document.querySelector(`.${ns}-image-link`);
    Player.untzing = !Player.untzing;
    Player.audio.playbackRate = Player.audio.defaultPlaybackRate = Player.untzing ? 1.3 : 1;
    Player.container.classList[Player.untzing ? 'add' : 'remove']('untz');
    if (Player.untzing) {
      const overlay = container.querySelector('.image-color-overlay');
      let rotate = 0;
      // Space-separate filter functions (`;` is a declaration terminator, not a
      // filter separator — it would break the whole value).
      overlay.style.filter = `brightness(1.5) hue-rotate(${rotate}deg)`;
      (function color() {
        // Progressive rotation so the hue actually shifts. The previous `360 - rotate`
        // oscillated between 0 and 360, both equivalent to no rotation. Also keep the
        // brightness boost — setting filter to just hue-rotate would drop it.
        rotate = (rotate + 30) % 360;
        overlay.style.filter = `brightness(1.5) hue-rotate(${rotate}deg)`;
        Player.untzColorTO = setTimeout(color, 500);
      }());
      (function bounce() {
        if (Player.untzing) {
          container.style.transform = `scale(${1 + Math.random() * 0.05})`;
          container.style.filter = `brightness(${1 + Math.random() * 0.5}) blur(${Math.random() * 3}px)`;
          Player.untzBounceTO = setTimeout(bounce, 200);
        }
      }());
    } else {
      container.style.transform = null;
      container.style.filter = null;
      clearTimeout(Player.untzBounceTO);
      clearTimeout(Player.untzColorTO);
    }
  }
};
