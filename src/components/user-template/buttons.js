const { postIdPrefix } = require('../../selectors');

module.exports = [
  {
    property: 'repeat',
    tplName: 'repeat',
    action: 'playlist.toggleRepeat',
    actionMods: '.prevent',
    values: {
      all: { attrs: [ 'title="Repeat All"' ], icon: Icons.arrowRepeat },
      one: { attrs: [ 'title="Repeat One"' ], icon: Icons.arrowClockwise },
      none: { attrs: [ 'title="No Repeat"' ], class: 'muted', icon: Icons.arrowRepeat }
    }
  },
  {
    property: 'shuffle',
    tplName: 'shuffle',
    action: 'playlist.toggleShuffle',
    actionMods: '.prevent',
    values: {
      true: { attrs: [ 'title="Shuffled"' ], icon: Icons.shuffle },
      false: { attrs: [ 'title="Ordered"' ], class: 'muted', icon: Icons.shuffle }
    }
  },
  {
    property: 'viewStyle',
    tplName: 'playlist',
    action: 'playlist.toggleView',
    values: {
      default: { attrs: [ 'title="Player"' ], class: 'muted', icon: () => (Player.playlist._lastView === 'playlist' ? Icons.arrowsExpand : Icons.arrowsCollapse) },
      playlist: { attrs: [ 'title="Hide Playlist"' ], icon: Icons.arrowsExpand },
      image: { attrs: [ 'title="Show Playlist"' ], icon: Icons.arrowsCollapse }
    }
  },
  {
    property: 'hoverImages',
    tplName: 'hover-images',
    action: 'playlist.toggleHoverImages',
    values: {
      true: { attrs: [ 'title="Hover Images Enabled"' ], icon: Icons.image },
      false: { attrs: [ 'title="Hover Images Disabled"' ], class: 'muted', icon: Icons.image }
    }
  },
  {
    tplName: 'add',
    action: 'playlist.selectLocalFiles',
    actionMods: '.prevent',
    icon: Icons.plus,
    attrs: [ 'title="Add local files"' ]
  },
  {
    tplName: 'reload',
    action: 'posts.refresh',
    actionMods: '.prevent',
    icon: Icons.reboot,
    attrs: [ 'title="Reload the playlist"' ]
  },
  {
    property: 'viewStyle',
    tplName: 'settings',
    action: 'settings.toggle()',
    actionMods: '.prevent',
    icon: Icons.gear,
    attrs: [ 'title="Settings"' ],
    values: {
      default: { class: 'muted' },
      settings: { }
    }
  },
  {
    property: 'viewStyle',
    tplName: 'threads',
    action: 'threads.toggle',
    actionMods: '.prevent',
    icon: Icons.search,
    attrs: [ 'title="Threads"' ],
    values: {
      default: { class: 'muted' },
      threads: { }
    }
  },
  {
    property: 'viewStyle',
    tplName: 'tools',
    action: 'tools.toggle',
    actionMods: '.prevent',
    icon: Icons.tools,
    attrs: [ 'title="Tools"' ],
    values: {
      default: { class: 'muted' },
      tools: { }
    }
  },
  {
    property: 'viewStyle',
    tplName: 'favourites',
    action: 'favourites.toggleView',
    actionMods: '.prevent',
    icon: Icons.star,
    attrs: [ 'title="Favourites"' ],
    values: {
      default: { class: 'muted' },
      favourites: { }
    }
  },
  {
    // Written in templates as favourite-button (the -button suffix is added by the matcher).
    tplName: 'favourite',
    requireSound: true,
    // Local sounds are never saved, so they get no star.
    showIf: data => !data.sound.local,
    action: data => `favourites.toggle("${_.escAttr(data.sound.id, true)}")`,
    actionMods: '.prevent',
    icon: data => (Player.favourites.isFavourite(data.sound) ? Icons.starFill : Icons.star),
    attrs: data => [ `title="${Player.favourites.isFavourite(data.sound) ? 'Remove from favourites' : 'Add to favourites'}"` ]
  },
  {
    tplName: 'close',
    action: 'hide',
    actionMods: '.prevent',
    icon: Icons.close,
    attrs: [ 'title="Hide the player"' ]
  },
  {
    tplName: 'playing',
    requireSound: true,
    action: 'playlist.scrollToPlaying("center")',
    actionMods: '.prevent',
    icon: Icons.musicNoteList,
    attrs: [ 'title="Scroll the playlist to the currently playing sound."' ]
  },
  {
    tplName: 'post',
    requireSound: true,
    icon: Icons.chatRightQuote,
    showIf: data => data.sound.post,
    attrs: data => [
      `href="${_.escAttr('#' + postIdPrefix + data.sound.post)}"`,
      'title="Jump to the post for the current sound"'
    ]
  },
  {
    tplName: 'image',
    requireSound: true,
    icon: Icons.image,
    attrs: data => [
      `href="${_.escAttr(data.sound.image)}"`,
      'title="Open the image in a new tab"',
      'target="_blank"'
    ]
  },
  {
    tplName: 'sound',
    requireSound: true,
    icon: Icons.soundwave,
    attrs: data => [
      `href="${_.escAttr(data.sound.src)}"`,
      'title="Open the sound in a new tab"',
      'target="_blank"'
    ]
  },
  {
    tplName: /dl-(image|sound)/,
    requireSound: true,
    action: data => {
      const src = data.sound[data.tplNameMatch[1] === 'image' ? 'image' : 'src'];
      const name = data.tplNameMatch[1] === 'image' ? data.sound.filename || '' : data.sound.name || data.sound.title || '';
      return `tools.download("${_.escAttr(src, true)}", "${_.escAttr(name, true)}")`;
    },
    actionMods: '.prevent',
    // A saved sound can have no image to download.
    showIf: data => data.tplNameMatch[1] !== 'image' || data.sound.image,
    icon: data => data.tplNameMatch[1] === 'image'
      ? Icons.fileEarmarkImage
      : Icons.fileEarmarkMusic,
    attrs: data => [
      `title="${data.tplNameMatch[1] === 'image' ? 'Download the image with the original filename' : 'Download the sound'}"`
    ]
  },
  {
    tplName: 'dl-video',
    requireSound: true,
    class: `${ns}-download-video-button`,
    action: data => `tools.downloadVideo("${_.escAttr(data.sound.id, true)}")`,
    actionMods: '.prevent',
    showIf: data => data.sound.image && !data.sound.standaloneVideo && Player.tools._encoderAvailable(),
    icon: Icons.fileEarmarkPlay,
    attrs: [ 'title="Download the image/video combined with the sound as an mp4"' ]
  },
  {
    tplName: /filter-(image|sound)/,
    requireSound: true,
    // Filter against _origSrc so the filter stays matched after the rerouter is toggled
    // (sound.src would otherwise persist the rerouted host into the user's filter list).
    // _.escAttr(..., true) — value lands inside a JS string literal that itself
    // lives inside an @click='...' attribute. The sound URL is parsed from
    // user-controlled post filenames and CAN contain quote / angle-bracket chars
    // (especially after decodeURIComponent in getSounds unwraps %27 / %3C); plain
    // interpolation would break out of the attribute and inject markup.
    action: data => {
      const filterVal = data.tplNameMatch[1] === 'image'
        ? data.sound.imageMD5
        : (data.sound._origSrc || data.sound.src).replace(/^(https?:)?\/\//, '');
      return `playlist.addFilter("${_.escAttr(filterVal, true)}")`;
    },
    actionMods: '.prevent',
    icon: Icons.filter,
    showIf: data => data.tplNameMatch[1] === 'sound' || data.sound.imageMD5,
    attrs: data => [
      `title="Add the ${data.tplNameMatch[1] === 'image' ? 'image MD5' : 'sound URL'} to the filters."`,
    ]
  },
  {
    tplName: 'remove',
    requireSound: true,
    action: data => `remove("${_.escAttr(data.sound.id, true)}")`,
    icon: Icons.trash,
    attrs: data => [
      'title="Remove from the playlist."',
      `data-id="${_.escAttr(data.sound.id)}"`
    ]
  },
  {
    tplName: 'restore',
    action: 'playlist.restoreRemoved()',
    actionMods: '.prevent',
    showIf: () => Player.playlist.removedCount() > 0,
    icon: Icons.arrowCounterclockwise,
    attrs: [ 'title="Add the sounds you removed back to the playlist."' ]
  },
  {
    tplName: 'menu',
    requireSound: true,
    class: `${ns}-item-menu-button`,
    action: data => `playlist.handleItemMenu($event, "${_.escAttr(data.sound.id, true)}")`,
    actionMods: '.prevent.stop',
    icon: Icons.chevronDown
  },
  {
    tplName: 'view-menu',
    action: 'display.showMenu($event.currentTarget, "views")',
    actionMods: '.prevent.stop',
    icon: Icons.chevronDown,
    attrs: [ 'title="Switch View"' ]
  },
  {
    tplName: 'theme-menu',
    action: 'display.showMenu($event.currentTarget, "themes")',
    actionMods: '.prevent.stop',
    icon: Icons.layoutTextWindow,
    attrs: [ 'title="Switch Theme"' ]
  },
  {
    tplName: 'untz',
    action: 'display.untz',
    icon: Icons.speaker,
    attrs: [ 'title="UNTZ"' ]
  }
];
