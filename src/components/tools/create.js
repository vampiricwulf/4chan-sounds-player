// Seems to be the cut off point for file names
const maxFilenameLength = 218;

const completeTemplate = require('./templates/create-complete.tpl');
const hostsTemplate = require('./templates/hosts-select.tpl');
const uploadUtil = require('./upload-util');

// How long to wait for a media file to load before giving up on checking it for audio.
const AUDIO_PROBE_TIMEOUT_MS = 10000;

/**
 * This component is mixed into tools so these function are under `Player.tools`.
 */
const createTool = module.exports = {
  _uploadIdx: 0,
  createTemplate: require('./templates/create.tpl'),
  createHostsTemplate: hostsTemplate,
  createCompleteTemplate: completeTemplate,

  /**
	 * Update the view when the hosts are updated.
	 */
  initialize() {
    Player.on('config:uploadHosts', () => Player.$(`.${ns}-create-hosts-container`).innerHTML = hostsTemplate());
    Player.on('config:defaultUploadHost', newValue => Player.$(`.${ns}-create-sound-host`).value = newValue);
    Player.on('rendered', createTool.afterRender);
  },

  /**
	 * Store references to various elements.
	 */
  afterRender() {
    createTool.status = Player.$(`.${ns}-create-sound-status`);
    Player.tools.imgInput = Player.$(`.${ns}-create-sound-img`);
    Player.tools.sndInput = Player.$(`.${ns}-create-sound-snd`);
  },

  /**
	 * Use the selected image's name as the name placeholder, and warn if a video image has audio.
	 */
  async handleImageSelect(e) {
    const input = e && e.currentTarget || Player.tools.imgInput;
    const image = input.files[0];
    if (!image) {
      return;
    }
    let placeholder = image.name.replace(/\.[^/.]+$/, '');

    // Show the image name as the placeholder for the name input since it's the default.
    // Set before the audio check, which can fail for a file the browser can't play.
    Player.$(`.${ns}-create-sound-name`).setAttribute('placeholder', placeholder);

    // This runs from a change listener, so a failed check has to be handled here.
    try {
      if (await Player.tools.hasAudio(image) === true) {
        Player.logError('Audio not allowed for the image video.', null, 'warning');
      }
    } catch (err) {
      Player.logError(err && err.reason || 'Couldn\'t read the selected image.', err, 'warning');
    }
  },

  /**
	 * Update the custom file input display when the input changes
	 */
  handleFileSelect(input, files) {
    const container = input.closest(`.${ns}-file-input`);
    const fileText = container.querySelector('.text');
    const fileList = container.querySelector(`.${ns}-file-list`);
    files || (files = [...input.files]);
    container.classList[files.length ? 'remove' : 'add']('placeholder');
    // textContent: a file name can contain markup.
    fileText.textContent = files.length > 1
      ? files.length + ' files'
      : files[0] && files[0].name || '';
    fileList && (_.elementHTML(fileList, files.length < 2 ? '' : files.map((file, i) =>
      `<div class="${ns}-row">
				<div class="${ns}-col ${ns}-truncate-text">${_.escHTML(file.name)}</div>
				<a class="${ns}-col-auto" @click.prevent="tools.handleFileRemove" href="#" data-idx="${i}">${Icons.close}</a>
			</div>`
    ).join('')));
  },

  /**
	 * Handle a file being removed from a multi input
	 */
  handleFileRemove(e) {
    const idx = +e.currentTarget.getAttribute('data-idx');
    const input = e.currentTarget.closest(`.${ns}-file-input`).querySelector('input[type="file"]');
    const dataTransfer = new DataTransfer();
    for (let i = 0; i < input.files.length; i++) {
      i !== idx && dataTransfer.items.add(input.files[i]);
    }
    input.files = dataTransfer.files;
    Player.tools.handleFileSelect(input);
  },

  toggleSoundInput(type) {
    const showURL = type === 'url';
    Player.$(`.${ns}-create-sound-snd-url`).closest(`.${ns}-row`).style.display = showURL ? null : 'none';
    Player.$(`.${ns}-create-sound-snd`).closest(`.${ns}-file-input`).style.display = showURL ? 'none' : null;
    Player.tools.useSoundURL = showURL;
  },

  /**
	 * Handle files being dropped on the create sound section.
	 */
  handleCreateSoundDrop(e) {
    const targetInput = e.target.nodeName === 'INPUT' && e.target.getAttribute('type') === 'file' && e.target;
    [...e.dataTransfer.files].forEach(file => {
      const isVideo = file.type.startsWith('video');
      const isImage = file.type.startsWith('image') || file.type === 'video/webm' || file.type === 'video/mp4';
      const isSound = file.type.startsWith('audio');
      if (isVideo || isImage || isSound) {
        const input = (file.type === 'video/webm' || file.type === 'video/mp4') && targetInput
          ? targetInput
          : isImage
            ? Player.tools.imgInput
            : Player.tools.sndInput;
        const dataTransfer = new DataTransfer();
        if (input.multiple) {
          [...input.files].forEach(file => dataTransfer.items.add(file));
        }
        dataTransfer.items.add(file);
        input.files = dataTransfer.files;
        Player.tools.handleFileSelect(input);
        input === Player.tools.imgInput && Player.tools.handleImageSelect();
        // Make sure sound file input is shown if a sound file is dropped
        if (input === Player.tools.sndInput && Player.tools.useSoundURL) {
          Player.tools.toggleSoundInput('file');
        }
      }
    });
    return false;
  },

  /**
	 * Handle the create button.
	 * Extracts video/audio if required, uploads the sound, and creates an image file names with [sound=url].
	 */
  async handleCreate() {
    // Revoke the URL for an existing created image.
    Player.tools._createdImageURL && URL.revokeObjectURL(Player.tools._createdImageURL);
    Player.tools._createdImage = null;

    createTool.status.style.display = 'block';
    createTool.status.innerHTML = 'Creating sound image';

    Player.$(`.${ns}-create-button`).disabled = true;

    // Gather the input values.
    const host = Player.config.uploadHosts[Player.$(`.${ns}-create-sound-host`).value];
    const useSoundURL = Player.tools.useSoundURL;
    let image = Player.tools.imgInput.files[0];
    let soundURLs = useSoundURL && Player.$(`.${ns}-create-sound-snd-url`).value.split(',').map(v => v.trim()).filter(v => v);
    let sounds = [...Player.tools.sndInput.files];
    const customName = Player.$(`.${ns}-create-sound-name`).value;
    // Only split a given name if there's multiple sounds.
    const names = customName
      ? ((soundURLs || sounds).length > 1 ? customName.split(',') : [customName]).map(v => v.trim())
      : image && [image.name.replace(/\.[^/.]+$/, '')];

    try {
      if (!image) {
        throw new PlayerError('Select an image or video.', 'warning');
      }

      // No audio allowed for the "image" webm. (When it can't be told, let it through.)
      if (image.type.startsWith('video') && await Player.tools.hasAudio(image) === true) {
        createTool.status.innerHTML += '<br>Audio not allowed for the image video.'
					+ '<br>Remove the audio from the video and try again.';
        throw new PlayerError('Audio not allowed for the image video.', 'warning');
      }

      const soundlessLength = names.join('').length + (soundURLs || sounds).length * 8;
      if (useSoundURL) {
        try {
          // Strip the protocol, then make sure what's left is a valid URL. Scheme-less
          // URLs (files.catbox.moe/x.mp3) are the format sound filenames use, so accept them.
          // (See bareSoundURL for what's accepted.)
          soundURLs = soundURLs.map(url => {
            const bare = uploadUtil.bareSoundURL(url);
            if (!bare) {
              throw new Error('Invalid URL');
            }
            return bare;
          });
        } catch (err) {
          throw new PlayerError('The provided sound URL is invalid.', 'warning');
        }
        // The URLs are percent-encoded in the filename, so measure the encoded length.
        if (maxFilenameLength < soundlessLength + soundURLs.map(encodeURIComponent).join('').length) {
          throw new PlayerError('The generated image filename is too long.', 'warning');
        }
      } else {
        if (!sounds || !sounds.length) {
          throw new PlayerError('Select a sound.', 'warning');
        }
        if (!host || host.invalid) {
          throw new PlayerError('Select a valid upload host.', 'warning');
        }

        // Check the final filename length if the URL length is known for the host.
        // Limit to 8 otherwise. zz.ht is as small as you're likely to get and that can only fit 8.
        const tooManySounds = host.filenameLength
          ? maxFilenameLength < soundlessLength + (host.filenameLength) * sounds.length
          : sounds.length > 8;
        if (tooManySounds) {
          throw new PlayerError('The generated image filename is too long.', 'warning');
        }

        // Check videos have audio.
        sounds = await Promise.all(sounds.map(async sound => {
          if (sound.type.startsWith('video')) {
            if (!await Player.tools.hasAudio(sound)) {
              throw new PlayerError(`The selected video has no audio. (${sound.name})`, 'warning');
            }
          }
          return sound;
        }));

        // Upload the sounds.
        try {
          soundURLs = await Promise.all(sounds.map(async sound => Player.tools.postFile(sound, host)));
        } catch (err) {
          // Say why where we know: a misconfigured host, or the host's answer.
          const why = err instanceof PlayerError ? ` ${err.reason}`
            : err && err.status ? ` The host answered ${err.status}${err.statusText ? ` ${err.statusText}` : ''}.` : '';
          throw new PlayerError(`Upload failed.${why}`, 'error', err);
        }
      }

      if (!soundURLs.length) {
        throw new PlayerError('No sounds selected.', 'warning');
      }

      // Create a new file that includes [sound=url] in the name. encodeURIComponent leaves
      // ( and ) alone, but a tag can also end at ")", so "song(1).mp3" cut the link short.
      const encodeLink = url => encodeURIComponent(url.replace(/^(https?:)?\/\//, '')).replace(/\(/g, '%28').replace(/\)/g, '%29');
      let filename = '';
      for (let i = 0; i < soundURLs.length; i++) {
        filename += (names[i] || '') + '[sound=' + encodeLink(soundURLs[i]) + ']';
      }
      // Read it back as the player will, so a name that reads as a sound link of its own
      // ("[sound=x.mp3]" typed into the name) is caught here rather than in the thread.
      const readBack = Player.posts.getSounds(filename + '.png', 'created.png', 'created', null, null, true).sounds;
      if (readBack.length !== soundURLs.length) {
        throw new PlayerError('The name contains text that reads as a sound link. Change the name and try again.', 'warning');
      }
      // The checks above estimate the URL lengths before uploading; check the real name.
      // 4chan cuts longer names, which loses the last [sound=] tag.
      if (filename.length > maxFilenameLength) {
        throw new PlayerError(`The generated image filename is too long (${filename.length} of ${maxFilenameLength} characters). `
          + 'Use a shorter name or fewer sounds. The uploaded links are listed above and can be reused with the URL option.', 'warning');
      }
      // Match-then-[1] would throw on extension-less filenames; fall back gracefully.
      const extMatch = image.name.match(/\.([^/.]+)$/);
      const ext = extMatch ? extMatch[1] : (image.type.split('/')[1] || 'bin');

      // Keep track of the create image and a url to it.
      Player.tools._createdImage = new File([image], filename + '.' + ext, { type: image.type });
      Player.tools._createdImageURL = URL.createObjectURL(Player.tools._createdImage);

      // Complete! with some action links
      _.element(completeTemplate(), createTool.status);
    } catch (err) {
      // Some reasons include a file name, so escape.
      createTool.status.innerHTML += '<br>Failed! ' + (err instanceof PlayerError ? _.escHTML(err.reason) : '');
      Player.logError('Failed to create sound image', err);
    }
    Player.$(`.${ns}-create-button`).disabled = false;
  },

  /**
	 * Check whether a media file has audio. Resolves true or false, or 'unknown' if the file
	 * doesn't load in time or the browser can't tell; rejects with a PlayerError if the
	 * browser can't read it.
	 */
  hasAudio(file) {
    if (!file.type.startsWith('audio') && !file.type.startsWith('video')) {
      return false;
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      let timer;
      let settled = false;
      // Settle once, and let go of the file (the object URL and the element's hold on it).
      const done = (settle, value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        video.removeAttribute('src');
        video.load();
        settle(value);
      };
      video.addEventListener('loadeddata', () => {
        // Use whichever detector the browser has; with none, the answer is unknown.
        if ('mozHasAudio' in video) {
          done(resolve, !!video.mozHasAudio);
        } else if (video.audioTracks) {
          done(resolve, video.audioTracks.length > 0);
        } else if ('webkitAudioDecodedByteCount' in video) {
          done(resolve, !!video.webkitAudioDecodedByteCount);
        } else {
          done(resolve, 'unknown');
        }
      }, { once: true });
      video.addEventListener('error', e => {
        // A DOM event says nothing to the user: name the file instead.
        done(reject, new PlayerError(`Couldn't read ${file.name}.`, 'warning', e));
      }, { once: true });
      // A browser that doesn't load media until it's played never answers: don't leave
      // Create disabled, let the file through.
      timer = setTimeout(() => done(resolve, 'unknown'), AUDIO_PROBE_TIMEOUT_MS);
      video.preload = 'auto';
      video.src = url;
    });
  },

  /**
	 * Upload the sound file and return a link to it.
	 */
  async postFile(file, host) {
    const idx = Player.tools._uploadIdx++;

    if (!host || host.invalid) {
      throw new PlayerError('Invalid upload host.', 'error');
    }

    const formData = new FormData();
    Object.keys(host.data).forEach(key => {
      if (host.data[key] !== null) {
        formData.append(key, host.data[key] === '$file' ? file : host.data[key]);
      }
    });

    createTool.status.innerHTML += `<br><span class="${ns}-upload-status-${idx}">Uploading ${_.escHTML(file.name)}</span>`;

    // Responses are matched as text: compile the pattern up front so a broken one is reported.
    let responseRE;
    try {
      responseRE = host.responseMatch && new RegExp(host.responseMatch);
    } catch (err) {
      throw new PlayerError('The host\'s response match isn\'t a valid regular expression.', 'error');
    }

    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'POST',
        // A URL saved without its scheme would be read relative to the page.
        url: /^https?:\/\//i.test(host.url) ? host.url : `https://${String(host.url).replace(/^\/\//, '')}`,
        data: formData,
        // A host that never answers left Create disabled until a reload. The limit is for the
        // whole upload, so allow for big files on slow connections (5 minutes, plus a second
        // for every 25KB).
        timeout: 5 * 60 * 1000 + Math.ceil((file.size || 0) / 25000) * 1000,
        ontimeout: () => reject(new PlayerError(`The upload host didn't answer for ${file.name}.`, 'error')),
        onabort: () => reject(new PlayerError(`The upload of ${file.name} was stopped.`, 'error')),
        responseType: host.responsePath ? 'json' : 'text',
        // Like the form data, leave out headers set to null (the default hosts' empty
        // token): they'd be sent as the text "null".
        headers: Object.fromEntries(Object.entries(host.headers || {}).filter(([ , value ]) => value != null)),
        onload: response => {
          if (response.status < 200 || response.status >= 300) {
            return reject(response);
          }
          // Anything thrown here has to reject the upload: the create flow awaits this
          // promise, and an uncaught throw left it pending with the Create button disabled.
          try {
            // (See upload-util.js for how the response is read and what gets linked.)
            const responseVal = uploadUtil.uploadResponseValue(response, host, responseRE);
            if (responseVal == null) {
              throw new PlayerError(`The upload host's response didn't include a link for ${file.name}.`, 'error');
            }
            const uploadedUrl = uploadUtil.uploadedSoundURL(host, responseVal);
            // uploadedUrl comes from the upload host's response — escape so a host
            // that returns HTML can't inject scripts into the status panel.
            // escAttr is used for the href attribute; escHTML for the visible text.
            // Only http(s) addresses are linked (a hostile host could answer with a
            // javascript: URL).
            const href = uploadUtil.uploadedHref(uploadedUrl);
            const shown = href ? `<a href="${_.escAttr(href)}" target="_blank">${_.escHTML(uploadedUrl)}</a>` : _.escHTML(uploadedUrl);
            const statusEl = Player.$(`.${ns}-upload-status-${idx}`);
            statusEl && (statusEl.innerHTML = `Uploaded ${_.escHTML(file.name)} to ${shown}`);
            resolve(uploadedUrl);
          } catch (err) {
            reject(err);
          }
        },
        upload: {
          onprogress: response => {
            const total = response.total > 0 ? response.total : file.size;
            const statusEl = Player.$(`.${ns}-upload-status-${idx}`);
            statusEl && (statusEl.innerHTML = `Uploading ${_.escHTML(file.name)} - ${Math.floor(response.loaded / total * 100)}%`);
          }
        },
        onerror: reject
      });
    });
  },

  /**
	 * Add the created sound image to the player.
	 */
  addCreatedToPlayer() {
    Player.playlist.addFromFiles([Player.tools._createdImage]);
  },

  /**
	 * Open the QR window and add the created sound image to it.
	 */
  addCreatedToQR() {
    if (!is4chan) {
      return;
    }
    // 4chan X and its forks (XT, neXT): their QR takes files through the documented
    // QRSetFile event, which also opens it. The old synthetic drop event carried the file
    // in an expando that's invisible across script sandboxes and extension builds.
    // Don't send a name: they assign it to file.name, which throws for a File.
    if (isChanX && document.querySelector('.qr-link, #qr')) {
      const detail = { file: Player.tools._createdImage };
      document.dispatchEvent(new CustomEvent('QRSetFile', {
        bubbles: true,
        detail: typeof cloneInto === 'function' ? cloneInto(detail, document.defaultView) : detail
      }));
      // 4chan X's Randomize Filename option renames the file, which loses the [sound=]
      // links (XT and neXT leave such names alone). Put the name back in the QR's filename
      // field; 4chan X saves that field on input.
      const name = Player.tools._createdImage.name;
      const restoreName = () => {
        const input = document.getElementById('qr-filename');
        if (input && input.value && input.value !== name) {
          input.value = name;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      setTimeout(restoreName, 100);
      setTimeout(restoreName, 600);
      return;
    }

    // Native: open the quick reply if there is one, otherwise the post form, and set the
    // file input.
    const qrLink = document.querySelector('.open-qr-link');
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(Player.tools._createdImage);
    let fileInput;
    if (qrLink) {
      qrLink.click();
      fileInput = document.querySelector('#qrFile');
    } else {
      // An archived or closed thread has no post form (and 4chan X without its QR falls
      // through to here too).
      const toggleLink = document.querySelector('#togglePostFormLink a');
      toggleLink && toggleLink.click();
      fileInput = document.querySelector('#postFile');
      const postForm = document.querySelector('.postForm');
      fileInput && postForm && postForm.scrollIntoView();
    }
    if (!fileInput) {
      Player.logError('No post form on this page. Use Download instead.', null, 'warning');
      return;
    }
    fileInput.files = dataTransfer.files;
    // Let scripts with their own file box (StyleChan) see the file. Deliberately not
    // 'change': StyleChan's "Randomize filename" renames on change, dropping [sound=].
    fileInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
};
