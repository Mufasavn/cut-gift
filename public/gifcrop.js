// Lossless GIF crop: copies the original palette indices of every frame.
// No color re-quantization, no resampling → output pixels are identical to the source.
// Requires omggif.js (GifReader, GifWriter, GifReaderLZWOutputIndexStream as globals).
(function () {
  function readPalette(buf, off, n) {
    const pal = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = off + i * 3;
      pal[i] = (buf[p] << 16) | (buf[p + 1] << 8) | buf[p + 2];
    }
    return pal;
  }

  function deinterlace(src, w, h) {
    const out = new Uint8Array(w * h);
    let row = 0;
    const passes = [[0, 8], [4, 8], [2, 4], [1, 2]];
    for (const [start, step] of passes) {
      for (let y = start; y < h; y += step) {
        out.set(src.subarray(row * w, row * w + w), y * w);
        row++;
      }
    }
    return out;
  }

  function info(bytes) {
    const r = new GifReader(bytes);
    let totalDelay = 0;
    for (let i = 0; i < r.numFrames(); i++) totalDelay += r.frameInfo(i).delay;
    return { width: r.width, height: r.height, frames: r.numFrames(), duration: totalDelay * 10, loop: r.loopCount() };
  }

  function crop(bytes, cx, cy, cw, ch) {
    const reader = new GifReader(bytes);
    const flags = bytes[10];
    const hasGct = (flags & 0x80) !== 0;
    const gctSize = 2 << (flags & 7);
    const globalPal = hasGct ? readPalette(bytes, 13, gctSize) : null;
    const bg = bytes[11];

    const n = reader.numFrames();
    let est = 2048 + (globalPal ? 768 : 0);
    for (let i = 0; i < n; i++) {
      const f = reader.frameInfo(i);
      const w = Math.max(1, Math.min(f.x + f.width, cx + cw) - Math.max(f.x, cx));
      const h = Math.max(1, Math.min(f.y + f.height, cy + ch) - Math.max(f.y, cy));
      est += w * h * 2 + 1024;
    }
    const out = new Uint8Array(est);

    const gopts = {};
    if (globalPal) gopts.palette = globalPal;
    const loop = reader.loopCount();
    if (loop !== null && loop !== undefined) gopts.loop = loop;
    if (globalPal && bg > 0 && bg < gctSize) gopts.background = bg;
    const writer = new GifWriter(out, cw, ch, gopts);

    for (let i = 0; i < n; i++) {
      const f = reader.frameInfo(i);
      const x0 = Math.max(f.x, cx), y0 = Math.max(f.y, cy);
      const x1 = Math.min(f.x + f.width, cx + cw), y1 = Math.min(f.y + f.height, cy + ch);
      if (x1 <= x0 || y1 <= y0) {
        // Frame lies fully outside the crop: keep its timing with an invisible 1x1 frame.
        writer.addFrame(0, 0, 1, 1, [0], { palette: [0, 0], transparent: 0, delay: f.delay, disposal: 1 });
        continue;
      }
      const fw = f.width, fh = f.height;
      let idx = new Uint8Array(fw * fh);
      GifReaderLZWOutputIndexStream(bytes, f.data_offset, idx, fw * fh);
      if (f.interlaced) idx = deinterlace(idx, fw, fh);

      const w = x1 - x0, h = y1 - y0;
      const sub = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        const s = (y0 - f.y + y) * fw + (x0 - f.x);
        sub.set(idx.subarray(s, s + w), y * w);
      }
      const opts = { delay: f.delay, disposal: f.disposal & 3 };
      if (f.has_local_palette || !globalPal) opts.palette = readPalette(bytes, f.palette_offset, f.palette_size);
      const palLen = (opts.palette || globalPal).length;
      if (f.transparent_index !== null && f.transparent_index !== undefined && f.transparent_index < palLen)
        opts.transparent = f.transparent_index;
      for (let k = 0; k < sub.length; k++) if (sub[k] >= palLen) sub[k] = 0; // guard against corrupt indices
      writer.addFrame(x0 - cx, y0 - cy, w, h, sub, opts);
    }
    const len = writer.end();
    return out.slice(0, len);
  }

  window.GifCrop = { crop, info };
})();
