import { paintWatermark } from './watermark'
/**
 * The player for Claude's motion designs.
 *
 * Generated code runs inside an iframe sandboxed to `allow-scripts` only, so it
 * has no access to the app, its cookies or its storage. The player owns time:
 * it calls the code's `draw()` once per frame with `t`, and can record the
 * canvas to a video file. This contract must match MOTION_CODE_CONTRACT in
 * api/_motion-template.ts.
 */

export const MOTION_FORMATS = {
  portrait: { width: 1080, height: 1350, label: '4:5', name: 'Post' },
  story: { width: 1080, height: 1920, label: '9:16', name: 'Story' },
  square: { width: 1080, height: 1080, label: '1:1', name: 'Square' },
  landscape: { width: 1920, height: 1080, label: '16:9', name: 'Landscape' },
} as const

export type MotionFormat = keyof typeof MOTION_FORMATS

export type MotionPlayerConfig = {
  code: string
  reference: string
  format: MotionFormat
  duration: number
  /** Overrides the format's size (the pipeline also renders 16:9). */
  size?: { width: number; height: number }
  /** Named images, as data URLs: assets.images[name] in the code. */
  images?: Record<string, string>
  /** Uploaded fonts, as data URLs, registered before the first frame. */
  fontFaces?: Array<{ family: string; url: string }>
  /** The Spyda logo as a data URL: marks the live preview (never recordings or exports). */
  watermark?: string | null
}

export type MotionPlayerMessage =
  | { source: 'spyda-motion'; type: 'loaded' | 'ready' | 'recording' }
  | { source: 'spyda-motion'; type: 'error'; message: string }
  | { source: 'spyda-motion'; type: 'recorded'; blob: Blob; mimeType: string }
  | { source: 'spyda-motion'; type: 'tick'; t: number }
  | { source: 'spyda-motion'; type: 'snapshot'; id: string; t: number; image: string }
  | { source: 'spyda-motion'; type: 'frame'; id: string; t: number; bitmap: ImageBitmap }
  | { source: 'spyda-motion'; type: 'frame-error'; id: string; message: string }

const BASE_FONTS = ['Space Grotesk:500,600,700', 'Montserrat:400,500,600,700']

const RUNTIME = String.raw`
(function () {
  var paintMark = ${paintWatermark.toString()};
  var mark = null;
  var post = function (message) { message.source = 'spyda-motion'; parent.postMessage(message, '*'); };
  var display = document.getElementById('stage');
  var canvas = document.createElement('canvas');
  var visible = display.getContext('2d');
  var ctx, W, H, D, assets = { images: {} }, state, drawFrame, playing = false, start = 0, raf = 0, from = 0, to = 0, ticks = 0;

  function fail(error) {
    playing = false;
    cancelAnimationFrame(raf);
    post({ type: 'error', message: String((error && (error.stack || error.message)) || error) });
  }
  window.onerror = function (message, source, line, column, error) { fail(error || message); };
  window.onunhandledrejection = function (event) { fail(event.reason); };

  function compile() {
    var code = document.getElementById('spyda-code').textContent;
    var factory = new Function(code + '\n;return { setup: typeof setup === "function" ? setup : null, draw: typeof draw === "function" ? draw : null, fonts: typeof GOOGLE_FONTS !== "undefined" && Array.isArray(GOOGLE_FONTS) ? GOOGLE_FONTS : [] };');
    return factory();
  }

  function frame(t) {
    ctx.save();
    drawFrame({ ctx: ctx, width: W, height: H, t: t, duration: D, progress: t / D, assets: assets, state: state });
    ctx.restore();
  }

  // Only what is shown live is marked; record, snapshot and frame stay clean.
  function stamp() {
    // The page only receives composited frames, including while recording.
    var output = canvas;
    if (mark) {
      if (!stamp.buffer) stamp.buffer = document.createElement('canvas');
      output = stamp.buffer;
      if (output.width !== W || output.height !== H) { output.width = W; output.height = H; }
      var overlay = output.getContext('2d');
      overlay.clearRect(0, 0, W, H);
      overlay.drawImage(canvas, 0, 0);
      paintMark(overlay, W, H, mark);
    }
    visible.clearRect(0, 0, W, H);
    visible.drawImage(output, 0, 0);
  }

  function loop(now) {
    if (!playing) return;
    var span = (to > from ? to : D) - from;
    var t = from + ((now - start) / 1000) % span;
    try { frame(t); stamp(); } catch (error) { fail(error); return; }
    if (++ticks % 6 === 0) post({ type: 'tick', t: t });
    raf = requestAnimationFrame(loop);
  }

  function play(a, b) {
    cancelAnimationFrame(raf);
    from = Math.max(0, Math.min(D - 0.05, a || 0));
    to = b && b > from ? Math.min(D, b) : 0;
    playing = true; start = performance.now(); raf = requestAnimationFrame(loop);
  }

  function still(t) {
    playing = false;
    cancelAnimationFrame(raf);
    frame(Math.max(0, Math.min(D - 0.001, t)));
  }

  function loadImage(src) {
    var image = new Image();
    image.src = src;
    return image.decode().then(function () { return image; });
  }

  function loadFonts(list) {
    var families = list.filter(function (item) { return typeof item === 'string' && item.trim(); }).map(function (item) {
      var parts = item.split(':');
      var name = parts[0].trim().replace(/\s+/g, '+');
      var weights = (parts[1] || '400,700').split(',').map(function (w) { return w.trim(); }).filter(Boolean).sort().join(';');
      return 'family=' + name + ':wght@' + weights;
    });
    if (!families.length) return Promise.resolve();
    return new Promise(function (resolve) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?' + families.join('&') + '&display=block';
      link.onload = function () {
        var loads = list.map(function (item) {
          var parts = item.split(':');
          var weights = (parts[1] || '400').split(',');
          return Promise.all(weights.map(function (w) { return document.fonts.load(w.trim() + ' 48px "' + parts[0].trim() + '"').catch(function () {}); }));
        });
        Promise.all(loads).then(function () { resolve(); });
      };
      link.onerror = function () { resolve(); };
      document.head.appendChild(link);
      setTimeout(resolve, 3000);
    });
  }

  function init(config) {
    W = config.width; H = config.height; D = config.duration;
    canvas.width = display.width = W; canvas.height = display.height = H;
    ctx = canvas.getContext('2d');
    var names = Object.keys(config.images || {});
    var faces = (config.fontFaces || []).map(function (font) {
      try {
        var face = new FontFace(font.family, 'url(' + font.url + ')', { weight: '100 900' });
        return face.load().then(function (loaded) { document.fonts.add(loaded); }).catch(function () {});
      } catch (error) { return Promise.resolve(); }
    });
    if (config.watermark) faces.push(loadImage(config.watermark).then(function (image) { mark = image; }));
    return Promise.all(names.map(function (name) {
      return loadImage(config.images[name]).then(function (image) { assets.images[name] = image; }).catch(function () {});
    }).concat(faces)).then(function () {
      return loadImage(config.reference);
    }).then(function (image) {
      assets.reference = names.length && assets.images[names[0]] ? assets.images[names[0]] : image;
      var module = compile();
      if (!module.draw) throw new Error('The animation has no draw() function.');
      drawFrame = module.draw;
      return loadFonts(config.fonts.concat(module.fonts)).then(function () {
        state = module.setup ? module.setup({ ctx: ctx, width: W, height: H, assets: assets }) : undefined;
        post({ type: 'ready' });
        play();
      });
    }).catch(fail);
  }

  function record(webmOnly) {
    var types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    var type = window.MediaRecorder && types.filter(function (t) { return (!webmOnly || t.indexOf('webm') >= 0) && MediaRecorder.isTypeSupported(t); })[0];
    if (!type || !canvas.captureStream) { fail('This browser cannot record video. Download the HTML version instead.'); return; }
    playing = false;
    cancelAnimationFrame(raf);
    var stream = canvas.captureStream(30);
    var track = stream.getVideoTracks()[0];
    var recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8000000 });
    var chunks = [];
    recorder.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    recorder.onstop = function () {
      recorder.stream.getTracks().forEach(function (track) { track.stop(); });
      if (!chunks.length) {
        if (type.indexOf('mp4') >= 0) { record(true); return; }
        fail('The video could not be recorded. No file was created.'); return;
      }
      post({ type: 'recorded', blob: new Blob(chunks, { type: type }), mimeType: type });
      play();
    };
    recorder.start();
    post({ type: 'recording' });
    var began = performance.now();
    (function tick(now) {
      var t = (now - began) / 1000;
      try {
        if (t >= D) { frame(D - 0.001); stamp(); recorder.stop(); return; }
        frame(t); stamp();
        if (track.requestFrame) track.requestFrame();
      } catch (error) { recorder.stop(); fail(error); return; }
      requestAnimationFrame(tick);
    })(began);
  }

  window.addEventListener('message', function (event) {
    if (event.source !== parent) return;
    var message = event.data || {};
    if (message.type === 'init') init(message.config);
    else if (message.type === 'restart') play();
    else if (message.type === 'record') record();
    else if (message.type === 'play') play(message.from, message.to);
    else if (message.type === 'seek') { try { still(message.t); stamp(); } catch (error) { fail(error); } }
    else if (message.type === 'unmark') { mark = null; if (!playing) { try { still(0); stamp(); } catch (error) {} } }
    else if (message.type === 'snapshot') {
      try {
        still(message.t);
        var scale = Math.min(1, (message.width || 640) / W);
        var copy = document.createElement('canvas');
        copy.width = Math.round(W * scale); copy.height = Math.round(H * scale);
        copy.getContext('2d').drawImage(canvas, 0, 0, copy.width, copy.height);
        post({ type: 'snapshot', id: message.id, t: message.t, image: copy.toDataURL('image/jpeg', 0.82) });
      } catch (error) { post({ type: 'frame-error', id: message.id, message: String(error && error.message || error) }); }
    }
    else if (message.type === 'frame') {
      try {
        still(message.t);
        createImageBitmap(canvas).then(function (bitmap) {
          parent.postMessage({ source: 'spyda-motion', type: 'frame', id: message.id, t: message.t, bitmap: bitmap }, '*', [bitmap]);
        });
      } catch (error) { post({ type: 'frame-error', id: message.id, message: String(error && error.message || error) }); }
    }
  });

  if (window.__SPYDA_MOTION__) init(window.__SPYDA_MOTION__);
  else post({ type: 'loaded' });
})();
`

/** Text that sits inside a <script> element without being able to close it. */
function scriptSafe(value: string) {
  return value.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
}

export function playerConfig(config: MotionPlayerConfig) {
  const size = config.size ?? MOTION_FORMATS[config.format]
  return {
    width: size.width, height: size.height, duration: config.duration, reference: config.reference, fonts: BASE_FONTS,
    images: config.images ?? {}, fontFaces: config.fontFaces ?? [], watermark: config.watermark ?? null,
  }
}

/** A 1x1 transparent PNG: the reference when a pipeline has no images. */
export const BLANK_REFERENCE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

/**
 * The player document. In the app it waits for an `init` message; with
 * `standalone` it carries its own config and plays on open, which is the
 * downloadable HTML version.
 */
export function motionDocument(config: MotionPlayerConfig, { standalone = false } = {}) {
  const embedded = standalone
    ? `<script>window.__SPYDA_MOTION__ = ${JSON.stringify(playerConfig(config)).replace(/</g, '\\u003c')};</script>`
    : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spyda motion design</title>
<style>html,body{margin:0;height:100%;background:#050606;overflow:hidden}canvas{display:block;width:100%;height:100%;object-fit:contain}</style>
</head>
<body>
<canvas id="stage"></canvas>
<script type="text/plain" id="spyda-code">${scriptSafe(config.code)}</script>
${embedded}
<script>${RUNTIME}</script>
</body>
</html>`
}
