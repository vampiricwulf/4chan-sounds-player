// Shared setup for the tests that load player components under plain Node (not a test
// itself, so not in the "test" script). Webpack provides these in the real build: the
// globals (src/globals.js, ProvidePlugin/DefinePlugin), `require('config')` through
// resolve.modules ['./src'], and the .tpl/.scss/.svg loaders. Templates aren't rendered
// here, so each .tpl is a stub that returns an empty string.
const Module = require('module');
const path = require('path');

const src = path.join(__dirname, '..', '..', 'src');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request === 'config' ? path.join(src, 'config') : request, ...rest);
};
require.extensions['.tpl'] = module => {
  module.exports = () => '';
};
// Styles and icons are bundled as text; nothing here reads them.
require.extensions['.scss'] = require.extensions['.svg'] = module => {
  module.exports = '';
};

global.ns = 'fcsp';
global.Site = '4chan';
global.Board = 'a';
global.Thread = '1';
global.is4chan = true;
global.isChanX = false;
global.VERSION = '9.9.9';
global.Icons = new Proxy({}, { get: () => '' });
global.PlayerError = class PlayerError extends Error {
  /**
   * The same shape as src/globals.js: a plain-text reason and an alert type.
   */
  constructor(reason, type, error) {
    super(reason);
    this.reason = reason;
    this.type = type;
    this.error = error;
  }
};
global.XMLHttpRequest = global.XMLHttpRequest || function XMLHttpRequest() {};
global._ = require('../../src/_');

/**
 * Load the real Player (src/player.js) with all its components, as the global Player. Only
 * the page-facing parts need stubs: Player.audio is a `new Audio()`.
 */
module.exports.loadPlayer = function loadPlayer() {
  global.window = global;
  global.Audio = global.Audio || function Audio() {
    this.dataset = {};
  };
  return require('../../src/player');
};
