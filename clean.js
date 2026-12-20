/* Offmap - lossless metadata removal. Rewrites container bytes, never re-encodes pixels. */
(function (global) {
  'use strict';

  var JPEG_DROP = { 0xE1: 1, 0xEC: 1, 0xED: 1, 0xFE: 1 };

  function concat(parts) {
    var total = 0;
    for (var p = 0; p < parts.length; p++) total += parts[p].length;
    var out = new Uint8Array(total), at = 0;
    for (var q = 0; q < parts.length; q++) { out.set(parts[q], at); at += parts[q].length; }
    return out;
  }

  function cleanJpeg(b) {
    var segs = global.OffmapExif.jpegSegments(b);
    if (!segs) return null;
    var parts = [b.subarray(0, 2)], removed = [];
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (s.scan) { parts.push(b.subarray(s.start)); break; }
      if (JPEG_DROP[s.marker]) {
        removed.push({ marker: '0x' + s.marker.toString(16).toUpperCase(), bytes: 2 + s.len });
        continue;
      }
      parts.push(b.subarray(s.start, s.start + 2 + s.len));
    }
    return { bytes: concat(parts), removed: removed };
  }

  var PNG_KEEP = {
    IHDR: 1, PLTE: 1, IDAT: 1, IEND: 1, tRNS: 1, gAMA: 1, cHRM: 1, sRGB: 1, iCCP: 1,
    sBIT: 1, bKGD: 1, pHYs: 1, acTL: 1, fcTL: 1, fdAT: 1, cICP: 1, mDCv: 1, cLLi: 1
  };

  function cleanPng(b) {
    if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50) return null;
    var parts = [b.subarray(0, 8)], removed = [], i = 8;
    while (i + 8 <= b.length) {
      var len = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
      var type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      var end = i + 12 + len;
      if (end > b.length) break;
      if (PNG_KEEP[type]) parts.push(b.subarray(i, end));
      else removed.push({ marker: type, bytes: 12 + len });
      i = end;
      if (type === 'IEND') break;
    }
    return { bytes: concat(parts), removed: removed };
  }

  function clean(arrayBuffer) {
    var b = new Uint8Array(arrayBuffer);
    if (b[0] === 0xFF && b[1] === 0xD8) return cleanJpeg(b);
    if (b[0] === 0x89 && b[1] === 0x50) return cleanPng(b);
    return null;
  }

  global.OffmapClean = { clean: clean };
})(window);
