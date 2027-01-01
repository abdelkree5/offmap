/* Offmap - UI. Everything stays in the page: files are read with FileReader and never sent anywhere. */
(function () {
  'use strict';

  var files = [];
  var drop = document.getElementById('drop');
  var pick = document.getElementById('pick');
  var list = document.getElementById('list');
  var countEl = document.getElementById('count');
  var cleanAllBtn = document.getElementById('cleanAll');
  var resetBtn = document.getElementById('reset');

  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function render() {
    list.textContent = '';
    var dirty = files.filter(function (f) { return f.findings.length > 0 && !f.cleaned; }).length;
    var total = files.reduce(function (n, f) { return n + (f.cleaned ? 0 : f.findings.length); }, 0);
    countEl.textContent = files.length === 0
      ? 'No files yet'
      : files.length + (files.length === 1 ? ' photo' : ' photos') + ', ' + total + ' finding' + (total === 1 ? '' : 's');
    cleanAllBtn.disabled = dirty === 0;
    resetBtn.disabled = files.length === 0;

    files.forEach(function (f, idx) {
      var card = el('section', 'file');
      var head = el('header');
      head.appendChild(el('div', 'name', f.name));
      head.appendChild(el('div', 'meta', fmtBytes(f.size) + (f.meta && f.meta.kind ? ' \u00b7 ' + f.meta.kind.toUpperCase() : '')));
      var state = el('div', 'state ' + (f.cleaned ? 'clean' : (f.findings.length ? 'dirty' : 'none')));
      state.textContent = f.cleaned ? 'cleaned' : (f.findings.length ? f.findings.length + ' to remove' : 'nothing found');
      head.appendChild(state);
      card.appendChild(head);

      if (f.findings.length) {
        var ul = el('ul', 'findings');
        f.findings.forEach(function (item) {
          var li = el('li');
          li.appendChild(el('span', 'lvl ' + item.level));
          li.appendChild(el('span', 'label', item.label));
          li.appendChild(el('span', 'detail', item.detail));
          ul.appendChild(li);
        });
        card.appendChild(ul);
      } else {
        card.appendChild(el('div', 'removed', f.unsupported
          ? 'Not a JPEG or PNG, so Offmap will not touch it.'
          : 'No readable metadata. Nothing to remove.'));
      }

      if (f.cleaned) {
        card.appendChild(el('div', 'removed',
          'Removed ' + f.removedBytes + ' bytes of metadata' +
          (f.removed.length ? ' (' + f.removed.map(function (r) { return r.marker; }).join(', ') + ')' : '') +
          '. Re-read after cleaning: ' + f.afterFindings + ' finding' + (f.afterFindings === 1 ? '' : 's') + '.'));
      }

      if (f.meta && (f.meta.kind === 'jpeg' || f.meta.kind === 'png')) {
        card.appendChild(visibleBlock(f));
      }

      var actions = el('div', 'actions');
      if (f.cleaned) {
        var dl = el('button', 'primary', 'Download');
        dl.addEventListener('click', function () { download(f); });
        actions.appendChild(dl);
      } else if (f.findings.length) {
        var cl = el('button', 'primary', 'Clean');
        cl.addEventListener('click', function () { cleanOne(f); });
        actions.appendChild(cl);
      }
      var rm = el('button', 'ghost', 'Remove');
      rm.addEventListener('click', function () { files.splice(idx, 1); render(); });
      actions.appendChild(rm);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function addFile(file) {
    var entry = { name: file.name, size: file.size, cleaned: false, findings: [], removed: [], regions: null, detecting: false };
    var reader = new FileReader();
    reader.onload = function () {
      entry.buffer = reader.result;
      var meta;
      try { meta = window.OffmapExif.read(entry.buffer); }
      catch (err) { meta = { kind: 'other' }; }
      entry.meta = meta;
      entry.unsupported = meta.kind === 'other';
      entry.findings = window.OffmapExif.findings(meta);
      files.push(entry);
      render();
    };
    reader.readAsArrayBuffer(file);
  }

  function cleanOne(entry) {
    var res;
    try { res = window.OffmapClean.clean(entry.buffer); }
    catch (err) { res = null; }
    if (!res) { entry.unsupported = true; render(); return; }
    var after = window.OffmapExif.read(res.bytes.buffer);
    entry.cleanedBytes = res.bytes;
    entry.removed = res.removed;
    entry.removedBytes = entry.buffer.byteLength - res.bytes.length;
    entry.afterFindings = window.OffmapExif.findings(after).length;
    entry.cleaned = true;
    render();
  }

  function ensureImg(entry) {
    if (entry.img) return Promise.resolve(entry.img);
    var blob = new Blob([entry.buffer], { type: entry.meta.kind === 'png' ? 'image/png' : 'image/jpeg' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    return new Promise(function (resolve, reject) {
      img.onload = function () { entry.img = img; entry.imgUrl = url; resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('could not read the picture')); };
      img.src = url;
    });
  }

  function visibleBlock(f) {
    var box = el('div', 'visible');
    if (f.regions === null) {
      var b = el('button', 'ghost', f.detecting ? 'Looking at the picture\u2026' : 'Check what is visible');
      b.disabled = !!f.detecting;
      b.addEventListener('click', function () { detectVisible(f); });
      box.appendChild(b);
      box.appendChild(el('span', 'hint', 'Finds faces and screens in this tab. Nothing is uploaded.'));
      return box;
    }
    if (f.detectError) {
      box.appendChild(el('div', 'removed', 'Could not read the picture: ' + f.detectError));
      return box;
    }
    if (!f.regions.length) {
      box.appendChild(el('div', 'removed', 'No faces or screens found in the picture.'));
      return box;
    }
    box.appendChild(el('div', 'vh', f.regions.length + ' thing' + (f.regions.length === 1 ? '' : 's') + ' you may not want to share'));
    f.regions.forEach(function (r) {
      var row = el('label', 'vrow');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = r.on !== false;
      cb.addEventListener('change', function () { r.on = cb.checked; });
      row.appendChild(cb);
      row.appendChild(el('span', 'vlabel', r.label));
      row.appendChild(el('span', 'vscore', Math.round((r.score || 0) * 100) + '%'));
      box.appendChild(row);
    });
    var btn = el('button', 'primary', 'Blur selected and download');
    btn.addEventListener('click', function () { blurSelected(f); });
    box.appendChild(btn);
    box.appendChild(el('span', 'hint', 'This one re-encodes the picture, because the pixels change.'));
    return box;
  }

  function detectVisible(entry) {
    entry.detecting = true;
    entry.detectError = null;
    render();
    ensureImg(entry).then(function (img) {
      return window.OffmapVision.detect(img);
    }).then(function (res) {
      entry.regions = res.regions.map(function (r) { r.on = true; return r; });
      entry.detectMs = res.ms.total;
      entry.detecting = false;
      render();
    }).catch(function (err) {
      entry.regions = [];
      entry.detectError = err && err.message ? err.message : 'detection failed';
      entry.detecting = false;
      render();
    });
  }

  function blurSelected(entry) {
    var on = (entry.regions || []).filter(function (r) { return r.on !== false; });
    if (!on.length) return;
    ensureImg(entry).then(function (img) {
      var canvas = window.OffmapVision.redact(img, on);
      canvas.toBlob(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        var dot = entry.name.lastIndexOf('.');
        var base = dot > 0 ? entry.name.slice(0, dot) : entry.name;
        a.href = url;
        a.download = base + '-redacted.jpg';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      }, 'image/jpeg', 0.92);
    });
  }

  function download(entry) {
    var blob = new Blob([entry.cleanedBytes], { type: entry.meta.kind === 'png' ? 'image/png' : 'image/jpeg' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var dot = entry.name.lastIndexOf('.');
    var base = dot > 0 ? entry.name.slice(0, dot) : entry.name;
    var ext = dot > 0 ? entry.name.slice(dot) : '';
    a.href = url;
    a.download = base + '-clean' + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function cleanAll() {
    files.forEach(function (f) { if (!f.cleaned && f.findings.length) cleanOne(f); });
    files.forEach(function (f, i) { if (f.cleaned) setTimeout(function () { download(f); }, i * 220); });
  }

  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('hot'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('hot'); });
  });
  drop.addEventListener('drop', function (e) {
    var dt = e.dataTransfer;
    if (!dt) return;
    for (var i = 0; i < dt.files.length; i++) addFile(dt.files[i]);
  });
  drop.addEventListener('click', function () { pick.click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') pick.click(); });
  pick.addEventListener('change', function () {
    for (var i = 0; i < pick.files.length; i++) addFile(pick.files[i]);
    pick.value = '';
  });
  cleanAllBtn.addEventListener('click', cleanAll);
  resetBtn.addEventListener('click', function () { files = []; render(); });

  render();
})();
