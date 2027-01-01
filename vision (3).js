/* Offmap vision - find what is visible and sensitive in a photo, then blur it.
   Runs entirely in the page. Models are fetched once and cached by the browser.
   No server, no API key, no upload. */
(function () {
  'use strict';

  var VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
  var WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  var FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
  var OBJ_MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

  // COCO classes that usually mean a person, a vehicle or a screen in a holiday photo.
  // Default redaction targets: things that identify a person or can hold private text.
  // Whole people and whole vehicles are deliberately not blurred by default; a person's
  // face and the screens around them are what actually leak.
  var RISKY = {
    'cell phone': 'screen',
    laptop: 'screen',
    tv: 'screen',
    book: 'document'
  };

  var state = { face: null, obj: null, loading: null };

  function load() {
    if (state.face && state.obj) return Promise.resolve();
    if (state.loading) return state.loading;
    state.loading = (async function () {
      var vision = await import(VISION_URL);
      var fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
      if (!state.face) {
        state.face = await vision.FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.4
        });
      }
      if (!state.obj) {
        state.obj = await vision.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: OBJ_MODEL },
          runningMode: 'IMAGE',
          scoreThreshold: 0.35
        });
      }
    })();
    return state.loading;
  }

  function toRegion(d, kind, label, w, h) {
    var b = d.boundingBox || d.locationData && {
      originX: d.locationData.relativeBoundingBox.xMin * w,
      originY: d.locationData.relativeBoundingBox.yMin * h,
      width: d.locationData.relativeBoundingBox.width * w,
      height: d.locationData.relativeBoundingBox.height * h
    };
    if (!b) return null;
    var x = Math.max(0, b.originX !== undefined ? b.originX : b.x);
    var y = Math.max(0, b.originY !== undefined ? b.originY : b.y);
    var rw = Math.min(w - x, b.width);
    var rh = Math.min(h - y, b.height);
    if (rw < 8 || rh < 8) return null;
    return { x: x, y: y, w: rw, h: rh, kind: kind, label: label, score: d.categories ? d.categories[0].score : 0 };
  }

  async function detect(img) {
    await load();
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    var t0 = performance.now();
    var faces = state.face.detect(img);
    var t1 = performance.now();
    var objs = state.obj.detect(img);
    var t2 = performance.now();

    var regions = [];
    (faces.detections || []).forEach(function (d) {
      var r = toRegion(d, 'face', 'face', w, h);
      if (r) { r.score = d.categories && d.categories[0] ? d.categories[0].score : 0; regions.push(r); }
    });
    (objs.detections || []).forEach(function (d) {
      var name = d.categories && d.categories[0] ? d.categories[0].categoryName : '';
      var label = RISKY[name];
      if (!label) return;
      var r = toRegion(d, label, name, w, h);
      if (r) regions.push(r);
    });
    // a face inside a person box adds nothing; keep the list readable
    regions = regions.filter(function (r, i) {
      if (r.kind !== 'face') return true;
      return !regions.some(function (o, j) { return j !== i && o.kind === 'person' && r.x >= o.x && r.y >= o.y && r.x + r.w <= o.x + o.w && r.y + r.h <= o.y + o.h; });
    });
    return { regions: regions, ms: { face: Math.round(t1 - t0), objects: Math.round(t2 - t1), total: Math.round(t2 - t0) }, size: { w: w, h: h } };
  }

  function blurBox(ctx, r, strength) {
    var pad = Math.round(Math.min(r.w, r.h) * 0.06);
    var x = Math.max(0, Math.round(r.x) - pad), y = Math.max(0, Math.round(r.y) - pad);
    var w = Math.min(ctx.canvas.width - x, Math.round(r.w) + pad * 2);
    var h = Math.min(ctx.canvas.height - y, Math.round(r.h) + pad * 2);
    if (w <= 0 || h <= 0) return;
    var tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(w / strength));
    tmp.height = Math.max(1, Math.round(h / strength));
    tmp.getContext('2d').drawImage(ctx.canvas, x, y, w, h, 0, 0, tmp.width, tmp.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, x, y, w, h);
    ctx.restore();
  }

  /* Returns a canvas with every region blurred. This re-encodes the picture,
     which is the price of changing pixels; metadata stripping stays lossless. */
  function redact(img, regions, strength) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    var s = strength || 14;
    regions.forEach(function (r) { blurBox(ctx, r, s); });
    return c;
  }

  window.OffmapVision = { load: load, detect: detect, redact: redact, RISKY: RISKY };
})();
