# Offmap

**Take the map out of your photos before you post them.**

A photo straight off a phone usually carries the exact GPS coordinates of where it was taken, the camera's model and serial number, the minute it was shot, and often the name of whoever edited it. Post that file and you have posted your address. Offmap shows you what is in the file and removes it without re-encoding the image.

It is one static page. No build step, no dependencies, no server, no upload. Open `index.html` and drop photos on it.

## Try it

Open the page, drop a JPEG or PNG on it, read the list, press **Clean**.

The live copy: https://abdelkree5.github.io/offmap/

## What it actually does

**Reads** the file the way a parser does, not by guessing:

- JPEG: walks the marker chain, finds the Exif APP1 segment, reads the TIFF header (both byte orders), IFD0, the Exif sub-IFD and the GPS IFD. That is where make, model, body serial, lens, date taken, software, artist and the GPS latitude/longitude/altitude live. It also flags XMP packets, IPTC blocks and JPEG comments.
- PNG: walks the chunk list and reports text chunks, `tIME`, `eXIf`, and the author/comment fields inside `tEXt`/`iTXt`.

**Removes** by rewriting the container, never by re-encoding:

- JPEG: drops the Exif APP1, the XMP APP1, the IPTC APP13, the APP12 block and the comment segment. Everything from the start-of-scan onward, which is all of the compressed image data, is copied through byte for byte. JFIF and the ICC colour profile are kept, so colours do not shift.
- PNG: keeps the chunks that define the image (`IHDR`, `PLTE`, `IDAT`, `IEND`, transparency, gamma, colour profile, animation) and drops the rest.

**Checks its own work**: after cleaning, the output is parsed again and the page reports how many findings are left. It should be zero. The demo shows that number.

A 15.8 KB test JPEG with a full Exif block goes to 12.4 KB with zero findings, and still opens at 640x420 in an independent decoder.

## What it does not do

- It cannot remove what is drawn into the pixels: reflections, house numbers, faces, a watermark.
- It does not touch HEIC, AVIF, TIFF or video. Those formats need their own parsers; it says "not a JPEG or PNG" instead of pretending.
- It does not strip the ICC profile, because that would change the colours.
- It does not claim the file is anonymous. It removes the metadata it can read.

## Files

```
index.html      the page
js/exif.js      JPEG/PNG metadata reader (no dependencies)
js/clean.js     lossless segment/chunk removal
js/app.js       UI: drop, list, clean, download
test/run.js     node harness that runs the parser and cleaner over sample files
test/plain.jpg  a test photo with GPS, serial, artist, XMP and a comment written into it
test/plain.png  a test PNG with text chunks
```

## Running the test harness

```
node test/run.js test/plain.jpg test/plain.png
```

It prints every finding for each file, writes `<name>-clean.<ext>` beside it, and prints the findings count of the cleaned file. The sample files were made with PIL and `exiftool`; the GPS in them points at a field, not at anyone's home.

## How it was built

Written for Syntax Hacks 2026. The code was written with AI assistance (Claude via Instinct) from my direction, and reviewed and tested by me. No third-party libraries, no frameworks, no build tools: plain JavaScript and the browser APIs.

MIT licensed.
