global.window = global;
const fs = require('fs');
require('./exif.js');
require('./clean.js');

function ab(buf) { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); }

for (const p of process.argv.slice(2)) {
  const buf = fs.readFileSync(p);
  const meta = window.OffmapExif.read(ab(buf));
  const findings = window.OffmapExif.findings(meta);
  console.log('==', p, '|', meta.kind, '| findings:', findings.length);
  findings.forEach(f => console.log('   ', f.level, '-', f.label, ':', f.detail));
  const res = window.OffmapClean.clean(ab(buf));
  if (!res) { console.log('   no cleaner for this type'); continue; }
  const out = p.replace(/(\.\w+)$/, '-clean$1');
  fs.writeFileSync(out, Buffer.from(res.bytes));
  const after = window.OffmapExif.findings(window.OffmapExif.read(ab(fs.readFileSync(out))));
  console.log('   removed segments:', JSON.stringify(res.removed));
  console.log('   bytes', buf.length, '->', res.bytes.length, '| findings after clean:', after.length);
}
