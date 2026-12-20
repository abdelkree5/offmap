/* Offmap - metadata reader. No dependencies. Reads JPEG EXIF and PNG chunks. */
(function (global) {
  'use strict';

  var TAGS = {
    0x010F: 'make', 0x0110: 'model', 0x0131: 'software', 0x0132: 'modified',
    0x013B: 'artist', 0x8298: 'copyright', 0x010E: 'description',
    0x9003: 'taken', 0x9004: 'digitized', 0xA431: 'bodySerial',
    0xA435: 'lensSerial', 0xA434: 'lens', 0x927C: 'makerNote',
    0x9286: 'userComment', 0x8825: 'gpsIfd', 0x8769: 'exifIfd',
    0xC4A5: 'printImage', 0x9C9B: 'xPTitle'
  };

  var GPS_TAGS = {
    0: 'gpsVersion', 1: 'latRef', 2: 'lat', 3: 'lonRef', 4: 'lon',
    5: 'altRef', 6: 'alt', 7: 'timeStamp', 12: 'speedRef', 13: 'speed',
    16: 'imgDirectionRef', 17: 'imgDirection', 23: 'destBearingRef',
    24: 'destBearing', 29: 'dateStamp', 31: 'hPositioningError'
  };

  function u16(b, o, le) { return le ? (b[o] | (b[o + 1] << 8)) : ((b[o] << 8) | b[o + 1]); }
  function u32(b, o, le) {
    return le
      ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
      : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }

  function ascii(b, o, n) {
    var s = '';
    for (var i = 0; i < n; i++) {
      var c = b[o + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.replace(/\s+$/, '');
  }

  function rawString(b, o, n) {
    var s = '';
    for (var i = 0; i < n; i++) s += String.fromCharCode(b[o + i]);
    return s;
  }

  function rational(b, o, le) {
    var num = u32(b, o, le), den = u32(b, o + 4, le);
    if (!den) return 0;
    return num / den;
  }

  function readIfd(b, tiffStart, ifdOffset, le, out, depth) {
    if (depth > 3) return;
    var base = tiffStart + ifdOffset;
    if (base + 2 > b.length) return;
    var count = u16(b, base, le);
    if (count > 512) return;
    for (var i = 0; i < count; i++) {
      var e = base + 2 + i * 12;
      if (e + 12 > b.length) return;
      var tag = u16(b, e, le), type = u16(b, e + 2, le), n = u32(b, e + 4, le);
      var size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 1) * n;
      var valOff = size > 4 ? tiffStart + u32(b, e + 8, le) : e + 8;
      if (valOff + Math.min(size, 4) > b.length) continue;
      var name = TAGS[tag];
      if (tag === 0x8769 || tag === 0x8825) {
        var sub = u32(b, e + 8, le);
        if (tag === 0x8825) readGps(b, tiffStart, sub, le, out);
        else readIfd(b, tiffStart, sub, le, out, depth + 1);
        continue;
      }
      if (!name) continue;
      if (type === 2) {
        out[name] = ascii(b, valOff, Math.min(n, 512));
      } else if (type === 5 && n >= 1) {
        if (name === 'lat' || name === 'lon') {
          out[name] = [rational(b, valOff, le), rational(b, valOff + 8, le), rational(b, valOff + 16, le)];
        } else {
          out[name] = rational(b, valOff, le);
        }
      } else if (type === 3 && n >= 1) {
        out[name] = u16(b, valOff, le);
      } else if (type === 4 && n >= 1) {
        out[name] = u32(b, valOff, le);
      }
    }
  }

  function readGps(b, tiffStart, ifdOffset, le, out) {
    var base = tiffStart + ifdOffset;
    if (base + 2 > b.length) return;
    var count = u16(b, base, le);
    if (count > 128) return;
    var gps = {};
    for (var i = 0; i < count; i++) {
      var e = base + 2 + i * 12;
      if (e + 12 > b.length) return;
      var tag = u16(b, e, le), type = u16(b, e + 2, le), n = u32(b, e + 4, le);
      var size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 1) * n;
      var valOff = size > 4 ? tiffStart + u32(b, e + 8, le) : e + 8;
      if (valOff + Math.min(size, 4) > b.length) continue;
      var name = GPS_TAGS[tag];
      if (!name) continue;
      if (type === 2) gps[name] = ascii(b, valOff, Math.min(n, 64));
      else if (type === 5 && n >= 3) gps[name] = [rational(b, valOff, le), rational(b, valOff + 8, le), rational(b, valOff + 16, le)];
      else if (type === 5 && n >= 1) gps[name] = rational(b, valOff, le);
      else if (type === 1 && n >= 1) gps[name] = b[valOff];
    }
    out.gps = gps;
    if (gps.lat && gps.lon) {
      var la = gps.lat[0] + gps.lat[1] / 60 + gps.lat[2] / 3600;
      var lo = gps.lon[0] + gps.lon[1] / 60 + gps.lon[2] / 3600;
      if (gps.latRef && /S/i.test(gps.latRef)) la = -la;
      if (gps.lonRef && /W/i.test(gps.lonRef)) lo = -lo;
      out.coords = { lat: la, lon: lo };
    }
  }

  function jpegSegments(b) {
    if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
    var segs = [], i = 2;
    while (i < b.length - 3) {
      if (b[i] !== 0xFF) { i++; continue; }
      var marker = b[i + 1];
      if (marker === 0xFF) { i++; continue; }
      if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
      if (marker === 0xDA) { segs.push({ marker: marker, start: i, len: 0, scan: true }); break; }
      if (marker === 0xD9) break;
      var len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2) break;
      segs.push({ marker: marker, start: i, len: len });
      i += 2 + len;
    }
    return segs;
  }

  function parseJpeg(b) {
    var segs = jpegSegments(b);
    if (!segs) return null;
    var out = { kind: 'jpeg', segments: segs, flags: {} };
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (s.scan) break;
      if (s.marker === 0xE1) {
        var p = s.start + 4;
        if (ascii(b, p, 4) === 'Exif') {
          out.flags.exif = true;
          var tiff = p + 6;
          var le = b[tiff] === 0x49;
          var ifd0 = u32(b, tiff + 4, le);
          readIfd(b, tiff, ifd0, le, out, 0);
        } else if (ascii(b, p, 35).indexOf('http://ns.adobe.com/xap') >= 0) {
          out.flags.xmp = true;
        }
      } else if (s.marker === 0xED) {
        out.flags.iptc = true;
      } else if (s.marker === 0xEC) {
        out.flags.app12 = true;
      } else if (s.marker === 0xFE) {
        out.flags.comment = true;
      } else if (s.marker === 0xE2) {
        out.flags.icc = true;
      }
    }
    return out;
  }

  var PNG_TEXT = { tEXt: 1, iTXt: 1, zTXt: 1, tIME: 1, eXIf: 1, sPLT: 1, hIST: 1, dSIG: 1 };

  function parsePng(b) {
    if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50) return null;
    var out = { kind: 'png', chunks: [], flags: {} };
    var i = 8;
    while (i + 8 <= b.length) {
      var len = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
      var type = ascii(b, i + 4, 4);
      out.chunks.push({ type: type, start: i, len: len });
      if (PNG_TEXT[type]) {
        out.flags[type] = true;
        if (type === 'tEXt' || type === 'iTXt') {
          var kv = rawString(b, i + 8, Math.min(len, 256));
          var parts = kv.split('\u0000');
          if (parts[0] === 'XML:com.adobe.xmp') out.flags.xmp = true;
          if (/^(Author|Comment|Description|Software|Title)$/i.test(parts[0])) {
            out[parts[0].toLowerCase()] = parts[1] || '';
          }
        }
        if (type === 'eXIf') out.flags.exif = true;
      }
      if (type === 'IEND') break;
      i += 12 + len;
    }
    return out;
  }

  function read(arrayBuffer) {
    var b = new Uint8Array(arrayBuffer);
    return parseJpeg(b) || parsePng(b) || { kind: 'other' };
  }

  function findings(meta) {
    var list = [];
    if (!meta) return list;
    if (meta.kind === 'other') return list;
    if (meta.coords) {
      list.push({ level: 'high', label: 'GPS location', detail: meta.coords.lat.toFixed(5) + ', ' + meta.coords.lon.toFixed(5) });
    }
    if (meta.model) {
      var label = meta.model;
      if (meta.make && label.toLowerCase().indexOf(meta.make.toLowerCase()) !== 0) label = meta.make + ' ' + label;
      list.push({ level: 'med', label: 'Camera model', detail: label });
    }
    if (meta.bodySerial) list.push({ level: 'high', label: 'Camera serial number', detail: meta.bodySerial });
    if (meta.lensSerial) list.push({ level: 'high', label: 'Lens serial number', detail: meta.lensSerial });
    if (meta.taken) list.push({ level: 'med', label: 'Date taken', detail: meta.taken });
    if (meta.modified) list.push({ level: 'low', label: 'Date modified', detail: meta.modified });
    if (meta.software) list.push({ level: 'low', label: 'Software', detail: meta.software });
    if (meta.artist) list.push({ level: 'med', label: 'Author name', detail: meta.artist });
    if (meta.copyright) list.push({ level: 'low', label: 'Copyright', detail: meta.copyright });
    if (meta.description) list.push({ level: 'low', label: 'Description', detail: meta.description });
    if (meta.userComment) list.push({ level: 'med', label: 'Comment', detail: String(meta.userComment).slice(0, 80) });
    if (meta.flags && meta.flags.xmp) list.push({ level: 'med', label: 'XMP packet', detail: 'Adobe/other editing history' });
    if (meta.flags && meta.flags.iptc) list.push({ level: 'med', label: 'IPTC block', detail: 'captions, keywords, byline' });
    if (meta.flags && meta.flags.comment) list.push({ level: 'low', label: 'JPEG comment', detail: 'free-text comment' });
    if (meta.comment) list.push({ level: 'med', label: 'Text comment', detail: String(meta.comment).slice(0, 80) });
    if (meta.author) list.push({ level: 'med', label: 'Author name', detail: String(meta.author).slice(0, 80) });
    if (meta.title) list.push({ level: 'low', label: 'Title', detail: String(meta.title).slice(0, 80) });
    if (meta.flags && meta.flags.tIME) list.push({ level: 'low', label: 'Last-modified time', detail: 'PNG tIME chunk' });
    if (meta.flags && meta.flags.eXIf) list.push({ level: 'med', label: 'Exif block', detail: 'PNG eXIf chunk' });
    if (meta.flags && meta.flags.zTXt) list.push({ level: 'low', label: 'Compressed text', detail: 'PNG zTXt chunk' });
    return list;
  }

  global.OffmapExif = { read: read, findings: findings, jpegSegments: jpegSegments };
})(window);
