# 4chan Sounds Player

A floating player for 4chan sounds threads. 

If you have [4chan External Sounds](https://greasyfork.org/en/scripts/31045-4chan-external-sounds) installed make you sure disable the inline player of this script under Settings > Playback.

## Install
[Stable](https://raw.githubusercontent.com/vampiricwulf/4chan-sounds-player/master/dist/4chan-sounds-player.user.js).

For a step-by-step installation guide and an explanation of every setting, see the [online guide](https://vampiricwulf.github.io/4chan-sounds-player/).

## Contents
- [Sound Player UI](#sound-player-ui)
- [Creating Sound Images](#creating-sound-images)
- [Combined Video Downloads](#combined-video-downloads)
- [Searching for Threads](#sound-threads-search)
- [Favourites and Recently Played](#favourites-and-recently-played)
- [Fatbox Rerouter](#fatbox-rerouter)
- [Themes](#themes)
- [API](#api)

## Sound Player UI

A link to open the player is shown at the top and bottom of the page, next to settings.

![Native Button](./images/button-native.png)

For 4chan X the link is in the header.

![4chan X Button](./images/button-4chan-x.png)

#### Display Modes

The playlist view lists all the sounds in the thread. You can drag items to adjust the play order. There are two [themes](#themes) that come with the player for modifying the playlist display.

The default playlist.

![Default Playlist UI](./images/playlist-default.png)

The fixed playlist fixes the playlist to the right of the page at full height. With this theme everything but the playlist is hidden, with the header and search box showing if you hover over the top. You can expand the playlist by dragging the left side of the header.

![Fixed Playlist UI](./images/playlist-fixed.png)

The playlist can be toggled by a button in the heading. With it hidden the image/video will fill the player.

![Image UI](./images/image-only-view.png)

You can opt to display a thumbnail in the bottom right of the page while the player is hidden. The example here shows a rather large image but the size is customisable. If you have 4chan X you can also have the sound controls be displayed in header.

![Minimised Thumbnail](./images/minimised-image.png)

#### Inline Player

The inline player can be set to play sounds when images are expanded, or full images are shown when hovering over thumbnails. If you have [4chan External Sounds](https://greasyfork.org/en/scripts/31045-4chan-external-sounds/code) installed you'll want to disable this under Settings > Playback.

#### Position/Resizing

The player can be moved by dragging the header and resized by dragging each corner.

#### Adding Local Files

To add local files (images with `[sound=<url>]` filenames) you can either click the + button in the header and select the files you want or drag and drop files onto the player.

If you want to test out a sound before you post it this is a good method of doing so.

## Creating Sound Images

A sound is set on an image by adding `[sound=<url>]` to the filename, where url is a link to the audio file. You can add as many sounds in this format as the filename length permits. The url needs to encoded so it's valid as part of a filename.

To create images using the sound player go to the tools view. The form here allows you to select/drop an image and sound. The sound will be uploaded to the selected host and the image will be renamed to include a a link to it. You can also select multiple sounds to add to a single image, but keep in mind the filename length limit when doing so. Once complete you can choose to post the created image, download it, or add it to the player. There are a few default hosts, but you can set up whatever hosts you want under Settings>Hosts. If you have a user token for the default hosts you can also set that there. Be aware that the default host filters only include default upload hosts.

![Tools View](./images/tools.png)

## Combined Video Downloads

Sounds are normally two separate files - the image/webm from the post, and the audio from the `[sound=<url>]` tag. The combined download merges the two into a single `.mp4` you can save or share anywhere.

The visual is looped for the full length of the audio, so a short gif or webm repeats until the song ends. The audio is never trimmed, and a visual longer than the audio is cut to match it. Still images are held for the whole track.

There are three places to do it:
- The video button in the footer's download section, for the current sound (`dl-video-button` in the [footer template](#themes)).
- Download > Video in a playlist item's menu, for any sound without playing it.
- __Combine to mp4__ in Tools > Download All, to save the whole thread as a zip of mp4s.

The first download fetches the ffmpeg encoder (around 31MB). That only happens once - your browser caches it for later, and it's never downloaded at all unless you use the feature.

#### Encoding Speed

Encoding is single core and runs on the page itself, so the tab will be unresponsive for a few seconds while it works. This is a limitation of the environment rather than a choice:

- __No multithreading.__ Multi-threaded ffmpeg.wasm needs `SharedArrayBuffer`, which browsers only expose to [cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated) pages. That's decided from the `COOP`/`COEP` headers on the page's own response, before any userscript runs, and there's no userscript API to change them - so only the single threaded build can be used. It's roughly half the speed of the multi-threaded one and can't use more than one core.
- __No background worker.__ Normally the encoder would at least run in a Web Worker so the page stays responsive. 4chan's CSP `script-src` doesn't allow `blob:` and sets no `worker-src`, so the worker is blocked and the encoder has to run on the main thread instead - hence the freeze.

To limit the encode time the player only ever encodes each unique frame once. A single loop of the visual is encoded, then the repeats are copied rather than re-encoded, so a long song over a short gif costs about the same as a short one.

If the freeze still bothers you, __Fast Video Encoding__ under Settings > Playback switches to ffmpeg's `ultrafast` preset. It's roughly twice as fast for about three times the file size, and is off by default.

#### Archive Support

Some archives set a CSP that blocks the encoder entirely. desuarchive, for example, doesn't allow `unsafe-eval`, which is needed to load the encoder at all. On those sites the video download buttons are simply not shown, and the batch option reports that it isn't available rather than failing part way through. The rest of the player is unaffected, and combined downloads still work normally on 4chan.

## Sound Threads Search

The threads views allows you to search for threads that include a sound in the OP. You can select which boards to search and a search term to filter by.

The threads can be displayed in a table or a pseudo-board.

![Threads Search View](./images/search-threads.png)

## Favourites and Recently Played

Star a sound to keep it after its thread is gone. You can star the playing sound with the star in the footer, from a sound's dropdown menu, or with the Favourite keybind. Local files can't be starred.

The Favourites view, opened from the view menu or with a `favourites-button` in a template, has two tabs:

- **Favourites** - Every sound you starred, with a link back to the thread it came from.
- **Recently played** - The last 200 sounds you played. Clear history empties it.

Clicking a sound plays through that list. Your favourites and history are shared between tabs, and Export/Import save them to a file and load them back, so you can move them to another browser.

## Fatbox Rerouter

catbox.moe links can be loaded from the fatbox.moe mirror instead. The Fatbox Rerouter setting, under Filter, has three modes:

- **On error** (the default) - Use fatbox only when a catbox sound fails to load.
- **Always** - Load every catbox sound from fatbox.
- **Off** - Never use fatbox.

Filters always match the original catbox link, so a filter keeps working whichever mode you use.

## Themes

There are two theme provided by default. The floating player, and a fixed playlist. By using templates and custom CSS you can create your own saved themes, and set keybinds to switch between.

#### Creating Themes

Certain sections of the UI allow you to provide custom HTML templates. In doing so the replacements below will be made to the provided template.

For the templates other than the row template, values that refer to a sound reference whichever is currently playing (or paused). So `p:{}` in the footer template will show the content if any sound is selected, whereas `p:{}` in the row template will show the content for only the row that is currently playing.


__Conditional Display__
- `p:{ <content> }` - Only displays the given content if the sound is currently selected.
- `h:{ <content> }` - Only displays the given content if the cursor is hovering over the element (i.e. the footer or row). Note that unlike `p:{}` that fully omits the contents this will instead wrap it in a `span` with the class `fcsp-hover-display`. If that messes up your template you can set a class of `fcsp-hover-display` on elements to achieve the same effect instead.
- `d:{ <content> }` - Only displays the given content if at least one sound failed to load. Pair it with `dead-count`.
- `r:{ <content> }` - Only displays the given content if you removed sounds from the playlist. Pair it with `removed-count` and `restore-link`.

For `p:{}`, `h:{}`, `d:{}` and `r:{}` the content given will have the same replacements applied. So, for example, you can choose to only show the menu button when hovering over a row by adding `h:{ menu-button }` to the row template.

__Sound Properties__
- `sound-count` - The number of playable sounds added to the player. Sounds that failed to load are not counted.
- `sound-index` - The index of the sound (starting from 1), skipping sounds that failed to load.
- `dead-count` - The number of sounds that failed to load.
- `removed-count` - The number of sounds you removed from the playlist.
- `filtered-count` - The number of sounds excluded by your filters or allowed hosts.
- `sound-title` - The name of the sound. If you want to scroll long sound names use `sound-title-marquee`.
- `sound-src` - The src for the sound file.
- `sound-id` - An identifier for the sound.
- `sound-name` - The name written before the `[sound=]` tag, without any html. Empty when the filename has none (`sound-title` then shows the post number).
- `sound-post` - The post identifier for the sound.
- `sound-imageOrThumb` - Full size image URL for images, or thumbnail URL for webms.
- `sound-image` - Full image/webm URL.
- `sound-thumb` - Thumnail URL.
- `sound-filename` - The entire filename, including `[sound=...]`.
- `sound-imageMD5` - MD5 of the image.
- `%v` - The player version.

The `sound-*` values above (other than `sound-count`, `sound-index` and `sound-title`) are escaped for use in HTML attributes. Add `-esc` to the end, e.g. `sound-src-esc`, to escape the value for use inside a JavaScript string instead.

__Config Properties__
The format for any config property is `$config[property]`. You can reference any config value but mainly the only useful ones are colors.
They're the ones defined in Settings > Display.
- `colors.text`
- `colors.background`
- `colors.border`
- `colors.odd_row`
- `colors.even_row`
- `colors.playing`
- `colors.dragging`
- `colors.controls_background`
- `colors.controls_inactive`
- `colors.controls_active`
- `colors.controls_empty_bar`
- `colors.controls_loaded_bar`
- `colors.loading_video`
- `colors.loading_audio`
- `colors.page_background` - This one is the body background color, and is not configurable.
- `offsetTop` - This is the offset from top to account for the 4chan X header. Also not configurable.
- `offsetBottom` - And the offset if the 4chan X header is at the bottom.

__Links/Buttons__

All the values here can be followed by `:""` to specify the text, otherwise they show an icon. Each one works with either a `-button` or a `-link` ending.
- `playing-link` - Jumps to the sound in the playlist.
- `post-link` - Jumps to the post for the sound.
- `image-link` - Opens the sounds image in a new tab.
- `sound-link` - Opens the sounds source in a new tab.
- `dl-image-button` - Download the sounds image with the original filename, i.e including `[sound=...]`.
- `dl-sound-button` - Download the sound audio itself.
- `dl-video-button` - Download the image/video and sound [combined into a single mp4](#combined-video-downloads). Hidden on sites where the encoder can't run.
- `filter-image-button` - Add the image MD5 to the filters.
- `filter-sound-button` - Add the sound URL to the filters.
- `remove-button` - Remove the sound from the player. Removed sounds can be re-added with the add button on their post, the restore button or the reload button.
- `restore-button` - Add every sound you removed back to the player. Only shown when there are some.
- `menu-button` - Open the dropdown menu for the sound. You can right click the sound item to open it instead.
- `favourite-button` - Star or unstar the sound. Filled in when it's a [favourite](#favourites-and-recently-played). Not shown for local files.
- `repeat-button` - Toggles the repeat setting between all, one and none.
- `shuffle-button` - Toggles shuffle.
- `playlist-button` - Toggles between the playlist and image view.
- `hover-images-button` - Toggles hover images in the playlist.
- `add-button` - Open the file input to add local files.
- `reload-button` - Reloads the sounds from the thread to add any missing files, including ones you removed. Useful if you change the allowed hosts or filters but generally all sounds should already be added.
- `view-menu-button` - Open the view menu dropdown to switch between views.
- `theme-menu-button` - Open the theme menu dropdown to switch between themes.
- `settings-button` - Open/close the settings.
- `threads-button` - Open/close the threads search view.
- `tools-button` - Open/close the tools view.
- `favourites-button` - Open/close the [favourites view](#favourites-and-recently-played).
- `close-button` - Hide the player.
- `untz-button` - Toggle party mode, which plays 1.3x faster with pulsing colors.

__4chan X Header Controls__

For the 4chan X Header Controls template there are extra replacements, in addition to the ones above.

- `prev-button` - Play the previous sound.
- `play-button` -  Play/pause the current sound.,
- `next-button` -  Play the next sound,
- `sound-current-time` -  Display the playback time,
- `sound-duration` -  Display the track duration.

__Custom CSS__

The only replacements made to custom CSS are config values and sound properties.

## API

The player can be controlled by using PlayerEvents with an action and arguments. The documentation below is as if you were calling the functions directly, but you'll need to send events as below, with the arguments given as an array.

`document.dispatchEvent(new CustomEvent('PlayerEvent', { detail: { action: '<function name>', arguments: [ <args> ] } }))`

For example, `{ action: 'next', arguments: [ { group: true } ] }`.

#### Playback
- `play()` - Play audio.
- `pause()` - Pause audio.
- `togglePlay()` - Play/pause the audio.
- `next({ group: Boolean, force: Boolean })` - Skip to the next sound. Pass `group: true` to the next sound image, and `force: true` to ignore repeat one being set.
- `previous({ group: false, force: false })` - Skip to the previous sound. Same arguments as `next`.
- `stop()` - Stop playback and unload the sound. The player stays open; use `hide()` to hide it.
- `volumeUp()` - Raise the volume by 5 percent.
- `volumeDown()` - Lower the volume by 5 percent.
- `toggleMute()` - Mute/unmute.
- `show()` - Display the player.
- `hide()` - Minimise the player.
- `playlist.search(value)` - Filter the playlist as the search box does (case doesn't matter). Pass nothing to clear it.
- `theme.switch(name)` - Switch theme.
- `theme.next()` - Switch to the next theme, according to the configured order.
- `theme.previous()` - Switch to the previous theme, according to the configured order.
- `set(property, value, { bypassValidation } )` - Set a config value. If `bypassValidation` is not set the value will be checked for changes and ignored if it's the same. Only on/off, number and choice settings can be set this way, with a value of the right type; templates, CSS, colors, hosts, filters and the allowed hosts can't, since any script on the page can send these events.
- `settings.reset(property)` - Reset a config value to its default. Limited to the settings `set` can change.
- `settings.export()` - Trigger an export of the user settings.
- `settings.import()` - Trigger a file input to import user settings.
- `settings.load(settings)` - Load a user settings object. Settings not included are left unchanged. As with `set`, only on/off, number and choice settings are applied; the rest are ignored.
