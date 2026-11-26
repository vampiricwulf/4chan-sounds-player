const selectors = require('../../selectors');

module.exports = {
  initialize() {
    // Set the header offsets for use in templates.
    const { top, bottom } = Player.position.getHeaderOffset();
    Player.config.offsetTop = top + 'px';
    Player.config.offsetBottom = bottom + 'px';
    // And keep them current: the header's height changes (the player's own controls in it,
    // the window narrowing), and themes like Fixed Playlist place the player by them.
    window.addEventListener('resize', _.debounce(Player.position.updateHeaderOffsets, 150));
    // It also changes on its own (4chan X adding its icons, 4chan-neXT's phone header filling
    // in after the player was placed, which then covered the player's header).
    const headerObserver = new ResizeObserver(Player.position.updateHeaderOffsets);
    const watchHeader = () => {
      const header = document.getElementById('header-bar');
      header && headerObserver.observe(header);
    };
    watchHeader();
    document.addEventListener('4chanXInitFinished', watchHeader);

    // Apply the last position/size, and post width limiting, when the player is shown.
    Player.on('show', async function () {
      // NB: persisted format is "left:top" (see stopResize/stopMove) so we destructure
      // in that order. Previous code labelled them `top, left` then passed them to
      // `move(top, left)` which happens to call move(x, y) where x=savedLeft,
      // y=savedTop — accidentally correct via mirrored mislabelling.
      const [ left, top ] = (await GM.getValue('position') || '').split(':');
      const [ width, height ] = (await GM.getValue('size') || '').split(':');
      // Use isFinite + non-empty check so a saved corner like '0:0' (player
      // pinned to top-left) restores correctly instead of being skipped via the
      // falsy-zero short-circuit. size has no '0' case (a 0px window is junk).
      const savedSize = +width && +height;
      savedSize && Player.position.resize(width, height, true);
      if (left !== undefined && left !== '' && top !== undefined && top !== ''
          && isFinite(+left) && isFinite(+top)) {
        Player.position.move(+left, +top);
      } else {
        // The first time, keep the default position clear of the page's header.
        Player.position.move(Player.container.offsetLeft, Player.container.offsetTop);
      }
      // Without a saved size, the default one, fitted to the window once placed (on a narrow
      // phone its header buttons were off-screen). Not its current size: a theme's layout
      // can stretch that, and it was measured where it was last shown.
      savedSize || Player.position.resize(360, 360);

      if (Player.config.limitPostWidths) {
        Player.position.setPostWidths();
        window.addEventListener('scroll', Player.position._scheduleWidths, { passive: true });
      }
    });

    // Put the saved size back after a temporary one, when the view or theme changes (the
    // Fixed Playlist width handle's size carried over to the default layout, cut off).
    Player.on([ 'view', 'config:selectedTheme' ], Player.position.restoreSize);

    // Remove post width limiting when the player is hidden.
    Player.on('hide', function () {
      Player.position.setPostWidths();
      window.removeEventListener('scroll', Player.position._scheduleWidths, { passive: true });
    });

    // Reapply the post width limiting config values when they're changed.
    Player.on('config', prop => {
      if (prop === 'limitPostWidths' || prop === 'minPostWidth') {
        window.removeEventListener('scroll', Player.position._scheduleWidths, { passive: true });
        Player.position.setPostWidths();
        if (Player.config.limitPostWidths) {
          window.addEventListener('scroll', Player.position._scheduleWidths, { passive: true });
        }
      }
    });

    // Remove post width limit from inline quotes. Only when nodes were added, and at most
    // once a frame: this observes the whole page, which changes constantly.
    let resetFrame = null;
    new MutationObserver(function (mutations) {
      if (resetFrame || !mutations.some(m => m.addedNodes.length)) {
        return;
      }
      resetFrame = requestAnimationFrame(() => {
        resetFrame = null;
        document.querySelectorAll('#hoverUI .postContainer, .inline .postContainer, .backlink_container article').forEach(post => {
          post.style.maxWidth && (post.style.maxWidth = null);
          post.style.minWidth && (post.style.minWidth = null);
        });
      });
    }).observe(document.body, {
      childList: true,
      subtree: true
    });

    // Listen for changes from other tabs. Validate the remote string the same way the
    // `show` restore does, so a malformed/empty/deleted value can't set "NaNpx".
    Player.syncTab('position', value => {
      const [ left, top ] = (value || '').split(':');
      // Clamp to this window: the position may come from a larger one.
      if (isFinite(+left) && left !== '' && isFinite(+top) && top !== '') {
        Player.position.move(+left, +top);
      }
    });
    // Keep the player on screen when the window shrinks. Not saved, so a larger window
    // still gets the saved position back.
    window.addEventListener('resize', _.debounce(() => {
      if (!Player.container || Player.isHidden || Player.config.viewStyle === 'fullscreen') {
        return;
      }
      const { width, height } = Player.container.getBoundingClientRect();
      Player.position.move(Player.container.offsetLeft, Player.container.offsetTop);
      Player.position.resize(width, height);
    }, 150));
    Player.syncTab('size', value => {
      const [ width, height ] = (value || '').split(':');
      if (+width && +height) {
        Player.position.resize(width, height, true);
        // That size may come from a larger window: keep it on screen (not saved), as above.
        Player.position.keepOnScreen();
      }
    });

    // Fit what's laid out around the player (see fitAround) when its size, place or styling
    // changes. A theme's CSS sizes and places it too, so watch the elements themselves.
    const observer = new ResizeObserver(Player.position.scheduleFit);
    Player.on('rendered', () => {
      observer.disconnect();
      [ Player.container, Player.$(`.${ns}-header`), Player.$(`.${ns}-under-image`) ].forEach(el => el && observer.observe(el));
    });
    Player.on([ 'show', 'hide', 'view', 'config:customCSS', 'config:showPlaylistSearch' ], Player.position.scheduleFit);
    window.addEventListener('resize', Player.position.scheduleFit);
    // 4chan X adds its navigation buttons when it's done loading.
    document.addEventListener('4chanXInitFinished', () => setTimeout(Player.position.scheduleFit));
  },

  /**
   * Run fitAround at most once a frame (dragging moves the player on every pointermove).
   */
  scheduleFit() {
    Player.position._fitFrame = Player.position._fitFrame || requestAnimationFrame(() => {
      Player.position._fitFrame = null;
      Player.position.fitAround();
    });
  },

  /**
   * Keep things clear of each other around the player.
   */
  fitAround() {
    Player.position.fitNavLinks();
    Player.playlist.fitSearch();
  },

  /**
   * 4chan X's Reply/Index Navigation buttons are fixed to the page's top right, so they
   * covered the player whenever it was there (Fixed Playlist always is). Move them beside it.
   */
  fitNavLinks() {
    const nav = document.getElementById('navlinks');
    if (!nav) {
      return;
    }
    const set = (prop, value) => nav.style.setProperty(prop, value, 'important');
    // Back where 4chan X puts them, to see whether that's under the player.
    if (nav._fcspMoved) {
      nav._fcspMoved = false;
      [ 'top', 'right', 'bottom' ].forEach(prop => nav.style.removeProperty(prop));
    }
    const p = Player.container && !Player.isHidden && Player.container.getBoundingClientRect();
    // Where they are when shown: on phones 4chan neXT docks them, slid nearly off the edge,
    // until tapped.
    const r = nav.getBoundingClientRect();
    const transform = getComputedStyle(nav).transform;
    const { e: dx, f: dy } = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : { e: 0, f: 0 };
    const n = { left: r.left - dx, right: r.right - dx, top: r.top - dy, bottom: r.bottom - dy, width: r.width, height: r.height };
    if (!p || !p.width || !n.width || n.left >= p.right || n.right <= p.left || n.top >= p.bottom || n.bottom <= p.top) {
      return;
    }
    const gap = 10;
    const viewWidth = document.documentElement.clientWidth;
    const viewHeight = document.documentElement.clientHeight;
    nav._fcspMoved = true;
    const offsets = Player.position.getHeaderOffset();
    if (p.left >= n.width + gap * 2 + Math.max(0, dx)) {
      // To its left, at the same height, and docked (slid right) still clear of it.
      set('right', (viewWidth - p.left + gap + Math.max(0, dx)) + 'px');
    } else if (viewHeight - offsets.bottom - p.bottom >= n.height + gap * 2) {
      // A player as wide as the window (phones): below it, or above it.
      set('top', (p.bottom + gap) + 'px');
      set('bottom', 'auto');
    } else if (p.top - offsets.top >= n.height + gap * 2) {
      set('top', (p.top - gap - n.height) + 'px');
      set('bottom', 'auto');
    } else {
      nav._fcspMoved = false;
    }
  },

  /**
	 * Applies a max width to posts next to the player so they don't get hidden behind it.
	 */
  setPostWidths() {
    // Posts start at the left, so narrowing them only moves them out from under a player on
    // the right. With the player on the left it squeezed them and they stayed covered.
    const rect = !Player.isHidden && Player.config.limitPostWidths && Player.container.getBoundingClientRect();
    const enabled = !!rect && rect.left + rect.width / 2 > document.documentElement.clientWidth / 2;
    const posts = document.querySelectorAll(selectors.limitWidthOf);
    let limits = [];
    let maxWidthCss = '';
    let minWidthCss = '';

    if (enabled) {
      const offset = (document.documentElement.clientWidth - Player.container.offsetLeft) + 10;
      const startY = Player.container.offsetTop;
      const endY = Player.container.getBoundingClientRect().height + startY;
      maxWidthCss = `calc(100% - ${offset}px)`;

      const minWidth = Player.config.minPostWidth;
      // Coerce a bare number/numeric-string to a px value; pass through any string that
      // already includes a CSS unit (e.g. "40em", "300px"). Previous code emitted bare
      // numbers as raw CSS which browsers reject.
      minWidthCss = minWidth == null || minWidth === '' ? '' : String(_.cssLength(minWidth));

      // Read every position before writing any style. Interleaving them forced a layout
      // per post on each call, and this runs on scroll.
      limits = Array.from(posts, post => {
        const rect = post.getBoundingClientRect();
        return rect.bottom > startY && rect.top < endY;
      });
    }

    const limited = Player.position._limitedPosts || (Player.position._limitedPosts = new Set());
    const current = new Set(posts);
    // Posts limited before that no longer match (moved by quote threading, or removed) keep
    // their width otherwise.
    limited.forEach(post => {
      if (!current.has(post)) {
        post.style.maxWidth = post.style.minWidth = '';
        limited.delete(post);
      }
    });
    posts.forEach((post, i) => {
      const maxWidth = limits[i] ? maxWidthCss : '';
      const minWidth = limits[i] ? minWidthCss : '';
      post.style.maxWidth !== maxWidth && (post.style.maxWidth = maxWidth);
      post.style.minWidth !== minWidth && (post.style.minWidth = minWidth);
      limits[i] ? limited.add(post) : limited.delete(post);
    });
  },

  /**
   * Update post widths at most once a frame (scroll fires far more often).
   */
  _scheduleWidths() {
    if (Player.position._widthsFrame) {
      return;
    }
    Player.position._widthsFrame = requestAnimationFrame(() => {
      Player.position._widthsFrame = null;
      Player.position.setPostWidths();
    });
  },

  /**
	 * Handle the user grabbing the expander.
	 */
  initResize(e) {
    try { e.preventDefault(); } catch (e) { /* ignore */ }
    Player._startX = (e.touches && e.touches[0] || e).clientX;
    Player._startY = (e.touches && e.touches[0] || e).clientY;
    let { width, height } = Player.container.getBoundingClientRect();
    Player._startWidth = width;
    Player._startHeight = height;
    Player._startTop = Player.container.offsetTop;
    Player._startLeft = Player.container.offsetLeft;
    const dir = e.currentTarget.dataset.direction || 'se';
    Player._resizeX = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
    Player._resizeY = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;
    Player._resizeMoveX = dir.includes('w') ? -1 : 0;
    Player._resizeMoveY = dir.includes('n') ? -1 : 0;
    Player._resizeTarget = e.currentTarget;
  },

  /**
	 * Handle the user dragging the expander.
	 */
  doResize(e) {
    try { e.preventDefault(); } catch (e) { /* ignore */ }

    const xDelta = ((e.touches && e.touches[0] || e).clientX - Player._startX) * Player._resizeX;
    const yDelta = ((e.touches && e.touches[0] || e).clientY - Player._startY) * Player._resizeY;
    const reposition = Player._resizeTarget.dataset.bypassPosition !== 'true' && (Player._resizeMoveX || Player._resizeMoveY);

    Player.position.resize(Player._startWidth + xDelta, Player._startHeight + yDelta, reposition || Player._resizeTarget.dataset.allowOffscreen);

    // If the direction is north or west then the player will need moving first. Keep the
    // opposite edge fixed using the size it actually got: past its CSS min-width/height the
    // requested size keeps shrinking, and adding the pointer delta slid the whole player.
    if (reposition) {
      const { width, height } = Player.container.getBoundingClientRect();
      Player.position.move(
        Player._resizeMoveX ? Player._startLeft + Player._startWidth - width : Player._startLeft,
        Player._resizeMoveY ? Player._startTop + Player._startHeight - height : Player._startTop
      );
    }
  },

  /**
	 * Handle the user releasing the expander.
	 */
  stopResize(e) {
    try { e.preventDefault(); } catch (e) { /* ignore */ }

    const { width, height } = Player.container.getBoundingClientRect();

    // A handle that doesn't save (the Fixed Playlist theme's width handle) only sizes the
    // player for the current layout: note it, so the saved size comes back on a change.
    Player.position._temporarySize = Player._resizeTarget.dataset.bypassSave === 'true'
      && { view: Player.config.viewStyle, theme: Player.config.selectedTheme };
    if (Player._resizeTarget.dataset.bypassSave !== 'true') {
      GM.setValue('size', width + ':' + height);
      if (Player._resizeMoveX || Player._resizeMoveY) {
        GM.setValue('position', parseInt(Player.container.style.left, 10) + ':' + parseInt(Player.container.style.top, 10));
      }
    }
  },

  /**
	 * Update offsetTop/offsetBottom when the header's size has changed.
	 */
  updateHeaderOffsets() {
    const { top, bottom } = Player.position.getHeaderOffset();
    if (Player.config.offsetTop === top + 'px' && Player.config.offsetBottom === bottom + 'px') {
      return;
    }
    Player.config.offsetTop !== top + 'px' && Player.set('offsetTop', top + 'px', { bypassSave: true });
    Player.config.offsetBottom !== bottom + 'px' && Player.set('offsetBottom', bottom + 'px', { bypassSave: true });
    // Keep the player clear of it (not saved: the saved place comes back if there's room).
    if (Player.container && !Player.isHidden && Player.config.viewStyle !== 'fullscreen') {
      Player.position.move(Player.container.offsetLeft, Player.container.offsetTop);
    }
  },

  /**
	 * Go back to the saved size (or the default one) after a temporary resize.
	 */
  async restoreSize() {
    const temporary = Player.position._temporarySize;
    // Not in fullscreen, where resizing does nothing: keep the note for leaving it. Not when
    // back in the layout the size was made for (leaving fullscreen): it still applies.
    if (!temporary || !Player.container || Player.config.viewStyle === 'fullscreen'
      || (Player.config.viewStyle === temporary.view && Player.config.selectedTheme === temporary.theme)) {
      return;
    }
    Player.position._temporarySize = false;
    const [ width, height ] = (await GM.getValue('size') || '').split(':');
    +width && +height ? Player.position.resize(+width, +height, true) : Player.position.resize(360, 360, true);
    // Resizing with allowOffscreen can leave its right or bottom edge past the window.
    Player.position.keepOnScreen();
  },

  /**
   * Clamp the player back inside the window where it is, without saving the position.
   */
  keepOnScreen() {
    // Not while hidden (offsetLeft/Top read 0 then) or in fullscreen, where it isn't placed.
    if (!Player.container || Player.isHidden || Player.config.viewStyle === 'fullscreen') {
      return;
    }
    Player.position.move(Player.container.offsetLeft, Player.container.offsetTop);
  },

  /**
	 * Resize the player.
	 */
  resize(width, height, allowOffscreen) {
    if (!Player.container || Player.config.viewStyle === 'fullscreen') {
      return;
    }
    const { top, bottom } = Player.position.getHeaderOffset();
    // Make sure the player isn't larger than the screen, or going off screen unless allowed.
    height = Math.min(height, document.documentElement.clientHeight - (allowOffscreen ? (top + bottom) : Player.container.offsetTop + bottom));
    width = Math.min(width, document.documentElement.clientWidth - (allowOffscreen ? 0 : Player.container.offsetLeft));

    Player.container.style.width = width + 'px';
    Player.container.style.height = height + 'px';
    Player.controls.preventWrapping();
    // Keep the image within the player, without saving: shrinking the player shouldn't
    // overwrite the chosen image height (and saved on every pointermove).
    Player.playlist.setImageHeight({ save: false });
  },

  /**
	 * Handle the user grabbing the header.
	 */
  initMove(e) {
    if (e.target.nodeName === 'A' || e.target.closest('a') || e.target.classList.contains(`${ns}-expander`)) {
      return e.preventDrag = true;
    }
    try { e.preventDefault(); } catch (e) { /* ignore */ }
    Player.$(`.${ns}-header`).style.cursor = 'grabbing';

    // Try to reapply the current sizing to fix oversized winows.
    const { width, height } = Player.container.getBoundingClientRect();
    Player.position.resize(width, height);

    const clientX = (e.touches && e.touches[0] || e).clientX;
    const clientY = (e.touches && e.touches[0] || e).clientY;
    Player._offsetX = clientX - Player.container.offsetLeft;
    Player._offsetY = clientY - Player.container.offsetTop;
  },

  /**
	 * Handle the user dragging the header.
	 */
  doMove(e) {
    try { e.preventDefault(); } catch (e) { /* ignore */ }
    const clientX = (e.touches && e.touches[0] || e).clientX;
    const clientY = (e.touches && e.touches[0] || e).clientY;
    Player.position.move(clientX - Player._offsetX, clientY - Player._offsetY);
  },

  /**
	 * Handle the user releasing the heaer.
	 */
  stopMove(e) {
    try { e.preventDefault(); } catch (e) { /* ignore */ }
    Player.$(`.${ns}-header`).style.cursor = null;
    GM.setValue('position', parseInt(Player.container.style.left, 10) + ':' + parseInt(Player.container.style.top, 10));
  },

  /**
	 * Move the player.
	 */
  move(x, y, allowOffscreen) {
    if (!Player.container) {
      return;
    }

    const { top, bottom } = Player.position.getHeaderOffset();

    // Ensure the player stays fully within the window.
    const { width, height } = Player.container.getBoundingClientRect();
    const maxX = allowOffscreen ? Infinity : document.documentElement.clientWidth - width;
    const maxY = allowOffscreen ? Infinity : document.documentElement.clientHeight - height - bottom;

    // Move the window.
    Player.container.style.left = Math.max(0, Math.min(x, maxX)) + 'px';
    Player.container.style.top = Math.max(top, Math.min(y, maxY)) + 'px';

    // Once a frame: this runs on every pointermove while dragging, and the update lays out
    // every post in the thread.
    if (Player.config.limitPostWidths) {
      Player.position._scheduleWidths();
    }
    Player.position.scheduleFit();
  },

  /**
	 * Get the offset from the top or bottom required for the 4chan X header.
	 */
  getHeaderOffset() {
    const docClasses = document.documentElement.classList;
    let top = 0;
    let bottom = 0;
    // Count a fixed bar on whichever edge it actually is: 4chan-neXT's phone layouts move
    // the header to the other edge (without changing the html classes) and add a bar of
    // their own.
    const reserve = el => {
      const rect = el && el.getClientRects().length && el.getBoundingClientRect();
      if (rect && rect.height) {
        rect.top + rect.height / 2 < window.innerHeight / 2 ? (top += rect.height) : (bottom += rect.height);
      }
    };
    // Also when it's fixed without the class: 4chan-neXT's phone layouts fix it whatever the
    // Fixed Header setting.
    const header = document.querySelector('#header-bar');
    header && (docClasses.contains('fixed') || getComputedStyle(header).position === 'fixed') && reserve(header);
    // 4chan-neXT's mobile bar, and native 4chan's mobile nav (which covered the player's
    // header, leaving no way to drag it out).
    [ 'mobile-bar', 'boardNavMobile' ].forEach(id => {
      const bar = document.getElementById(id);
      bar && getComputedStyle(bar).position === 'fixed' && reserve(bar);
    });
    return { top, bottom };
  },

  /**
	 * Position a fixed item with respect to an element or event.
	 */
  showRelativeTo(item, relative) {
    // Try and put the item aligned to the left under the relative.
    const relRect = relative instanceof Node
      ? relative.getBoundingClientRect()
      : { top: relative.clientY, left: relative.clientX, width: 0, height: 0 };
    item.style.top = relRect.top + relRect.height + 'px';
    item.style.left = relRect.left + 'px';

    // Reposition around the relative if the item is off screen.
    const { width: width, height: height } = item.getBoundingClientRect();
    if (relRect.left + width > document.documentElement.clientWidth) {
      item.style.left = (relRect.left + relRect.width - width) + 'px';
    }
    const { top: headerTop, bottom: headerBottom } = Player.position.getHeaderOffset();
    if (relRect.top + relRect.height + height > document.documentElement.clientHeight - headerBottom) {
      item.style.top = (relRect.top - height) + 'px';
    }
    // Never past the window's edges (on a narrow screen the colour picker opened half
    // off the left side).
    const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));
    item.style.left = clamp(parseFloat(item.style.left), 0, document.documentElement.clientWidth - width) + 'px';
    item.style.top = clamp(parseFloat(item.style.top), headerTop, document.documentElement.clientHeight - headerBottom - height) + 'px';
  }
};
