// Export a cropped GIF region as a high-quality, upscaled H.264 MP4 (for Facebook etc.).
// Uses WebCodecs (Chrome / Edge / recent Firefox) + mp4-muxer. Requires omggif.js.
(function () {
  // Iterate fully composited GIF frames (handles disposal + transparency), cropped.
  function* compositeFrames(bytes, cx, cy, cw, ch) {
    const r = new GifReader(bytes);
    const W = r.width, H = r.height;
    const screen = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < r.numFrames(); i++) {
      const f = r.frameInfo(i);
      const saved = f.disposal === 3 ? screen.slice() : null;
      r.decodeAndBlitFrameRGBA(i, screen);
      const out = new Uint8ClampedArray(cw * ch * 4);
      for (let y = 0; y < ch; y++) {
        const s = ((cy + y) * W + cx) * 4;
        out.set(screen.subarray(s, s + cw * 4), y * cw * 4);
      }
      // browsers treat 0–1 centisecond delays as 10 (100 ms)
      const delayMs = (f.delay <= 1 ? 10 : f.delay) * 10;
      yield { rgba: out, delayMs };
      if (f.disposal === 2) {
        for (let y = Math.max(0, f.y); y < Math.min(H, f.y + f.height); y++) {
          const a = (y * W + Math.max(0, f.x)) * 4, b = (y * W + Math.min(W, f.x + f.width)) * 4;
          screen.fill(0, a, b);
        }
      } else if (saved) screen.set(saved);
    }
  }

  function outputSize(cw, ch, scaleOpt) {
    let k;
    if (scaleOpt === "auto") {
      const m = Math.max(cw, ch);
      k = m >= 1080 ? 1 : Math.ceil(1080 / m);
      k = Math.max(1, Math.min(k, Math.floor(1920 / m) || 1));
      if (m > 1920) k = 1920 / m; // shrink very large crops to 1920
    } else k = Number(scaleOpt) || 1;
    let w = Math.round(cw * k), h = Math.round(ch * k);
    w += w % 2; h += h % 2; // H.264 needs even sizes
    return { w: Math.max(2, w), h: Math.max(2, h) };
  }

  async function pickConfig(w, h, bitrate) {
    const codecs = ["avc1.640034", "avc1.640033", "avc1.640032", "avc1.64002A", "avc1.640028", "avc1.4D0034", "avc1.42E034"];
    for (const codec of codecs) {
      for (const hw of ["no-preference", "prefer-software"]) {
        const cfg = { codec, width: w, height: h, bitrate, bitrateMode: "variable", latencyMode: "quality",
          hardwareAcceleration: hw, avc: { format: "avc" } };
        try {
          const s = await VideoEncoder.isConfigSupported(cfg);
          if (s.supported) return s.config;
        } catch {}
      }
    }
    return null;
  }

  async function exportMp4(bytes, crop, opts, onProgress) {
    if (typeof VideoEncoder === "undefined") throw new Error("Trình duyệt này không hỗ trợ tạo video. Hãy mở bằng Chrome hoặc Edge.");
    const { x: cx, y: cy, w: cw, h: ch } = crop;
    const { w, h } = outputSize(cw, ch, opts.scale);

    const frames = [...compositeFrames(bytes, cx, cy, cw, ch)];
    const loopMs = frames.reduce((s, f) => s + f.delayMs, 0);
    const minMs = Number(opts.minSeconds || 0) * 1000;
    const loops = Math.max(1, Math.min(200, minMs ? Math.ceil(minMs / loopMs) : 1));

    // generous bitrate so Facebook gets a clean source (≈ 12 Mbps at 1080²)
    const bitrate = Math.round(Math.min(40e6, Math.max(4e6, w * h * 10)));
    const config = await pickConfig(w, h, bitrate);
    if (!config) throw new Error(`Trình duyệt không mã hoá được video H.264 cỡ ${w}×${h}. Thử chọn kích thước nhỏ hơn.`);

    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: "avc", width: w, height: h },
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
    });
    let encErr = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encErr = e; },
    });
    encoder.configure(config);

    const src = new OffscreenCanvas(cw, ch);
    const sctx = src.getContext("2d");
    const dst = new OffscreenCanvas(w, h);
    const dctx = dst.getContext("2d", { alpha: false });
    dctx.imageSmoothingEnabled = opts.smooth;
    dctx.imageSmoothingQuality = "high";

    const total = frames.length * loops;
    let t = 0, n = 0, sinceKey = Infinity;
    for (let l = 0; l < loops; l++) {
      for (const f of frames) {
        if (encErr) throw encErr;
        sctx.putImageData(new ImageData(f.rgba, cw, ch), 0, 0);
        dctx.fillStyle = opts.background || "#ffffff";
        dctx.fillRect(0, 0, w, h);
        dctx.drawImage(src, 0, 0, w, h);
        const dur = f.delayMs * 1000;
        const vf = new VideoFrame(dst, { timestamp: t, duration: dur });
        const key = sinceKey >= 2e6; // keyframe about every 2 s
        encoder.encode(vf, { keyFrame: key });
        vf.close();
        sinceKey = key ? dur : sinceKey + dur;
        t += dur; n++;
        while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
        if (n % 5 === 0) { onProgress && onProgress(n / total); await new Promise((r) => setTimeout(r, 0)); }
      }
    }
    await encoder.flush();
    if (encErr) throw encErr;
    encoder.close();
    muxer.finalize();
    onProgress && onProgress(1);
    return { buffer: muxer.target.buffer, width: w, height: h, seconds: t / 1e6, loops };
  }

  window.Mp4Export = { exportMp4, outputSize };
})();
