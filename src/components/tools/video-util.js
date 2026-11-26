// Pure, side-effect-free helpers for the muxed video download feature.
// No DOM / GM / Player / ns / _ / Icons usage, so this file is require-able and
// unit-testable under plain Node (see test/video-util.test.js).

// Content keeps its original dimensions. The only adjustment is rounding an odd
// width/height down by a pixel, which H.264 with yuv420p requires — it rejects
// odd dimensions outright.
const EVEN_SCALE = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

// Decide how the visual should be encoded, from its URL and optional MIME type.
function classifyVisual(image, type) {
  image = image || '';
  if (/\.(webm|mp4)(\?|$)/i.test(image) || type === 'video/webm' || type === 'video/mp4') {
    return 'video';
  }
  // A local file's image is a blob: URL with no extension, so also go by its type.
  if (/\.gif(\?|$)/i.test(image) || type === 'image/gif') {
    return 'gif';
  }
  return 'still';
}

// A media file extension at the end of a name. Titles are free text, so only these are
// stripped: stripping any ".xyz" suffix turned "Mr. Blue Sky" into "Mr" and
// "Song v1.5 remix" into "Song v1".
const MEDIA_EXTENSION_RE = /\.(webm|weba|mp4|m4a|mp3|ogg|oga|opus|flac|wav|aac|png|jpe?g|gif|webp)$/i;

// Build a filesystem-safe output name ending in .mp4. Preserves spaces; replaces
// only characters that are actually illegal in filenames (and control chars).
function muxFileName(title, fallback) {
  let base = (title || fallback || 'sound').toString();
  // Drop a media extension only (see MEDIA_EXTENSION_RE).
  base = base.replace(MEDIA_EXTENSION_RE, '');
  // eslint-disable-next-line no-control-regex
  base = base.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');    // FS-illegal -> _
  base = base.replace(/\s+/g, ' ').trim().slice(0, 200);
  return (base || 'sound') + '.mp4';
}

// Milliseconds per second — the video track timescale used for stills. The single
// frame's duration IS the video track's duration, so the timescale has to be fine
// enough to express the audio length; a whole-second tick would round the file's
// duration to the nearest second.
const MS_TIMESCALE = 1000;

// Frame rate that yields exactly ONE video frame for a track of `dur` seconds.
// The period is ceil'd to the next millisecond so the second frame lands at or
// after the end and is never encoded, leaving the frame's duration (and therefore
// the video track's) within 1ms of the audio.
//
// Expressed as ms/ms rather than 1/seconds on purpose: with a rate of 1/240 the
// track's tick becomes 240 SECONDS, so its duration can only be whole seconds and
// the container rounds. At 1000/240000 the tick is a millisecond.
function singleFrameRate(dur) {
  return `${MS_TIMESCALE}/${Math.max(1, Math.ceil(dur * MS_TIMESCALE) || 1)}`;
}

// Still image + audio -> mp4 of exactly `dur` seconds, in ONE pass.
//
// The picture never changes, so the frame rate is what drives the cost — and it
// only has to be high enough for players to behave. At one frame every several
// seconds the whole track is a couple of dozen frames however long the sound is,
// and a single keyframe covers all of them, which is also the smallest possible
// file. `fps` is a fraction string like '1/10' so it stays exact.
//
// The rate is set on the INPUT too, so the image demuxer generates only the frames
// we keep instead of its default 25fps that would immediately be dropped.
function stillArgs({ image, audio, out, dur, fps, audioBitrate, preset }) {
  return [
    '-framerate', String(fps), '-loop', '1', '-i', image,
    '-i', audio,
    '-t', String(dur),
    '-c:v', 'libx264', '-preset', preset || 'veryfast', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
    '-r', String(fps), '-vf', EVEN_SCALE,
    // Nothing ever changes, so one keyframe for the entire track.
    '-x264-params', 'keyint=100000:min-keyint=100000:scenecut=0',
    // Pin a millisecond timescale so the video track's duration can express the
    // audio length instead of being rounded to whole seconds.
    '-video_track_timescale', String(MS_TIMESCALE),
    '-c:a', 'aac', '-b:a', audioBitrate,
    '-movflags', '+faststart',
    out
  ];
}

// Encode exactly ONE loop of an animated visual to a closed-GOP, IDR-led mp4 so the
// repeats can be stream-looped with -c copy seamlessly. Audio is dropped here.
function loopEncodeArgs({ visual, out, isGif, preset }) {
  const args = [];
  if (isGif) {
    // ignore_loop=1 (the default) makes the demuxer read the gif exactly ONCE.
    // ignore_loop=0 would honor the gif's own loop count (usually infinite) and
    // this un-bounded encode would then run forever.
    args.push('-ignore_loop', '1');
  }
  args.push(
    '-i', visual,
    '-an',
    '-c:v', 'libx264', '-preset', preset || 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-vf', EVEN_SCALE,
    '-fflags', '+genpts',
    '-x264-params', 'keyint=100000:min-keyint=100000:scenecut=0:open-gop=0',
    // No -movflags +faststart here: this is an intermediate only ffmpeg re-reads.
    out
  );
  return args;
}

// Loop the single-loop file, mux in the audio, and cut to exactly `dur` — in ONE pass.
// Video is copied (repeats never re-encoded); audio is encoded to AAC.
function loopMuxArgs({ loop, audio, out, dur, audioBitrate }) {
  return [
    '-stream_loop', '-1', '-i', loop,
    '-i', audio,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', audioBitrate,
    '-t', String(dur),
    '-movflags', '+faststart',
    out
  ];
}

module.exports = {
  EVEN_SCALE,
  MEDIA_EXTENSION_RE,
  classifyVisual,
  muxFileName,
  singleFrameRate,
  stillArgs,
  loopEncodeArgs,
  loopMuxArgs
};
