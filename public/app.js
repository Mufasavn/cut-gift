(function () {
  const $ = (id) => document.getElementById(id);
  const urlIn = $("url"), stageWrap = $("stageWrap"), stage = $("stage"), img = $("img"), box = $("box");
  const statusEl = $("status"), cutBtn = $("cut");
  const inputs = { x: $("cx"), y: $("cy"), w: $("cw"), h: $("ch") };

  let bytes = null;      // Uint8Array of source GIF
  let W = 0, H = 0;      // natural size
  let scale = 1;         // display px per source px
  let crop = { x: 0, y: 0, w: 0, h: 0 };
  let ratio = 0;         // 0 = free
  let baseName = "image";
  let srcUrl = null, resUrl = null;
  let source = { url: null, name: "" }; // where the current GIF came from
  let pendingCrop = null;                // crop to apply on next load (history "Mở lại")

  function setStatus(msg, cls) { statusEl.textContent = msg || ""; statusEl.className = cls || ""; }
  function fmtBytes(n) { return n > 1048576 ? (n / 1048576).toFixed(2) + " MB" : (n / 1024).toFixed(1) + " KB"; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- loading ----------
  async function loadUrl(u) {
    u = (u || "").trim();
    if (!u) return;
    setStatus("Đang tải ảnh…");
    try {
      let res;
      try { res = await fetch("/api/fetch?url=" + encodeURIComponent(u)); }
      catch { throw new Error("Không kết nối được tới Cut Gift: cửa sổ CutGift.exe đã bị tắt. Hãy mở lại CutGift.exe rồi thử lại."); }
      if (!res.ok) {
        let msg = "Không tải được ảnh";
        try { msg = (await res.json()).error || msg; } catch {}
        throw new Error(msg);
      }
      const name = decodeURIComponent(res.headers.get("X-File-Name") || "image");
      source = { url: u, name };
      await loadBytes(new Uint8Array(await res.arrayBuffer()), name);
    } catch (e) {
      setStatus(e.message, "err");
    }
  }

  async function loadFile(f) {
    if (!f) return;
    source = { url: null, name: f.name };
    pendingCrop = null;
    await loadBytes(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.[^.]+$/, ""));
  }

  async function loadBytes(b, name) {
    if (!(b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)) { setStatus("File này không phải GIF.", "err"); return; }
    let inf;
    try { inf = GifCrop.info(b); } catch (e) { setStatus("GIF bị lỗi, không đọc được: " + e.message, "err"); return; }
    bytes = b; W = inf.width; H = inf.height;
    baseName = (name || "image").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80) || "image";
    if (srcUrl) URL.revokeObjectURL(srcUrl);
    srcUrl = URL.createObjectURL(new Blob([b], { type: "image/gif" }));
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error("Trình duyệt không hiển thị được ảnh")); img.src = srcUrl; });
    $("empty").style.display = "none";
    stage.style.display = "block";
    $("meta").innerHTML =
      `<b>${W} × ${H}</b> px · <b>${inf.frames}</b> khung hình<br>` +
      `Thời lượng ${(inf.duration / 1000).toFixed(2)}s · ${fmtBytes(b.length)}` +
      (inf.loop === null ? " · phát 1 lần" : inf.loop === 0 ? " · lặp vô hạn" : ` · lặp ${inf.loop} lần`);
    $("result").style.display = "none";
    cutBtn.disabled = false;
    $("mp4").disabled = false;
    $("mResult").style.display = "none";
    fit();
    const mem = loadMem();
    if (pendingCrop) {
      setCrop(pendingCrop);
      pendingCrop = null;
      setStatus("Đã mở lại ảnh và vùng cắt từ lịch sử.", "ok");
    } else if (mem && $("autoApply").checked) {
      applyMem(mem);
      setStatus(mem.W === W && mem.H === H
        ? "Đã áp dụng vùng cắt lần trước."
        : `Đã áp dụng vùng cắt lần trước (theo tỉ lệ, ảnh trước ${mem.W}×${mem.H}).`, "ok");
    } else {
      const r = currentRatio();
      if (r) setCrop(fitRatioBox(r)); else setCrop({ x: 0, y: 0, w: W, h: H });
      setStatus("Kéo trên ảnh để chọn vùng cắt.", "");
    }
  }

  // ---------- crop memory (saved in this browser) ----------
  const MEM_KEY = "cutgift.lastCrop", OPT_KEY = "cutgift.autoApply";
  function loadMem() {
    try { const m = JSON.parse(localStorage.getItem(MEM_KEY)); return m && m.W && m.w ? m : null; } catch { return null; }
  }
  function saveMem() {
    if (!bytes) return;
    const rb = document.querySelector("#ratios button.on");
    try {
      localStorage.setItem(MEM_KEY, JSON.stringify({ ...crop, W, H, ratio: rb ? rb.dataset.r : "0" }));
    } catch {}
    showMemInfo();
  }
  let saveTimer = 0;
  function saveMemSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveMem, 300); }
  function showMemInfo() {
    const m = loadMem();
    $("memInfo").textContent = m ? `Đã nhớ: X ${m.x}, Y ${m.y}, ${m.w}×${m.h} (trên ảnh ${m.W}×${m.H})` : "Chưa có vùng cắt nào được nhớ.";
    $("usePrev").disabled = !m;
  }
  function selectRatio(r) {
    const b = document.querySelector(`#ratios button[data-r="${r}"]`) || document.querySelector('#ratios button[data-r="0"]');
    document.querySelectorAll("#ratios button").forEach((x) => x.classList.toggle("on", x === b));
    ratio = b.dataset.r === "orig" ? "orig" : Number(b.dataset.r);
  }
  function applyMem(m) {
    selectRatio(m.ratio);
    let c = m.W === W && m.H === H
      ? { x: m.x, y: m.y, w: m.w, h: m.h }
      : { x: (m.x / m.W) * W, y: (m.y / m.H) * H, w: (m.w / m.W) * W, h: (m.h / m.H) * H };
    const r = currentRatio();
    if (r && Math.abs(c.w / c.h - r) > 0.01) c = fitRatioBox(r, c);
    setCrop(c);
  }
  $("usePrev").onclick = () => {
    const m = loadMem();
    if (!m || !bytes) return;
    applyMem(m);
    setStatus("Đã áp dụng vùng cắt lần trước.", "ok");
  };
  $("resetMem").onclick = () => {
    try { localStorage.removeItem(MEM_KEY); } catch {}
    selectRatio("0");
    if (bytes) setCrop({ x: 0, y: 0, w: W, h: H });
    clearTimeout(saveTimer);
    try { localStorage.removeItem(MEM_KEY); } catch {}
    showMemInfo();
    setStatus("Đã xoá vùng cắt đã nhớ.", "");
  };
  try { $("autoApply").checked = localStorage.getItem(OPT_KEY) !== "0"; } catch {}
  $("autoApply").onchange = () => { try { localStorage.setItem(OPT_KEY, $("autoApply").checked ? "1" : "0"); } catch {} };
  (function initMem() {
    const m = loadMem();
    if (m) selectRatio(m.ratio);
    showMemInfo();
  })();

  // ---------- layout ----------
  function fit() {
    if (!W) return;
    const cs = getComputedStyle(stageWrap);
    const aw = stageWrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ah = Math.max(240, stageWrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom));
    scale = Math.min(aw / W, ah / H, 6);
    img.style.width = Math.round(W * scale) + "px";
    img.style.height = Math.round(H * scale) + "px";
    img.style.imageRendering = scale > 1.5 ? "pixelated" : "auto";
    render();
  }
  window.addEventListener("resize", fit);

  function render() {
    box.style.left = crop.x * scale + "px";
    box.style.top = crop.y * scale + "px";
    box.style.width = crop.w * scale + "px";
    box.style.height = crop.h * scale + "px";
    $("sizeTag").textContent = `${crop.w} × ${crop.h}`;
    $("sizeTag").style.top = crop.y * scale < 28 ? "4px" : "-26px";
    $("sizeTag").style.left = crop.y * scale < 28 ? "4px" : "0";
    updateMp4Info();
    for (const k in inputs) if (document.activeElement !== inputs[k]) inputs[k].value = crop[k];
  }

  function setCrop(c) {
    let w = clamp(Math.round(c.w), 1, W), h = clamp(Math.round(c.h), 1, H);
    let x = clamp(Math.round(c.x), 0, W - w), y = clamp(Math.round(c.y), 0, H - h);
    crop = { x, y, w, h };
    render();
  }

  function currentRatio() { return ratio === "orig" ? W / H : ratio; }

  function fitRatioBox(r, around) {
    const c = around || { x: 0, y: 0, w: W, h: H };
    let w = c.w, h = c.h;
    if (w / h > r) w = h * r; else h = w / r;
    if (w > W) { w = W; h = w / r; }
    if (h > H) { h = H; w = h * r; }
    return { x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h };
  }

  // ---------- drag ----------
  let drag = null;
  function pt(e) {
    const r = img.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }

  stage.addEventListener("pointerdown", (e) => {
    if (!bytes || e.button !== 0) return;
    const p = pt(e);
    let mode = e.target.dataset && e.target.dataset.m;
    const full = crop.w >= W && crop.h >= H;
    if (!mode) mode = !full && (e.target === box || box.contains(e.target)) ? "move" : "new";
    drag = { mode, p0: p, s: { ...crop } };
    if (mode === "new") drag.s = { x: clamp(p.x, 0, W), y: clamp(p.y, 0, H), w: 0, h: 0 };
    stage.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = pt(e);
    const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
    const s = drag.s;
    if (drag.mode === "move") {
      setCrop({ x: clamp(s.x + dx, 0, W - s.w), y: clamp(s.y + dy, 0, H - s.h), w: s.w, h: s.h });
      return;
    }
    let mode = drag.mode;
    if (mode === "new") {
      if (Math.abs(dx) < 2 / scale && Math.abs(dy) < 2 / scale) return;
      mode = (dy < 0 ? "n" : "s") + (dx < 0 ? "w" : "e");
    }
    setCrop(resize(mode, s, dx, dy));
  });

  const end = () => { if (drag) saveMemSoon(); drag = null; };
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);

  function resize(mode, s, dx, dy) {
    const hasW = mode.includes("w"), hasE = mode.includes("e"), hasN = mode.includes("n"), hasS = mode.includes("s");
    const r = currentRatio();
    if (!r) {
      let L = s.x, T = s.y, R = s.x + s.w, B = s.y + s.h;
      if (hasW) L += dx; if (hasE) R += dx; if (hasN) T += dy; if (hasS) B += dy;
      if (L > R) [L, R] = [R, L];
      if (T > B) [T, B] = [B, T];
      L = clamp(L, 0, W); R = clamp(R, 0, W); T = clamp(T, 0, H); B = clamp(B, 0, H);
      return { x: L, y: T, w: Math.max(1, R - L), h: Math.max(1, B - T) };
    }
    // with fixed ratio: anchor the opposite side (or center for edge drags)
    let w = s.w, h = s.h;
    if (hasW) w = s.w - dx; if (hasE) w = s.w + dx;
    if (hasN) h = s.h - dy; if (hasS) h = s.h + dy;
    w = Math.max(1, w); h = Math.max(1, h);
    const horiz = hasW || hasE, vert = hasN || hasS;
    if (horiz && vert) { if (w / h > r) h = w / r; else w = h * r; }
    else if (horiz) h = w / r;
    else w = h * r;
    const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    const maxW = hasE ? W - s.x : hasW ? s.x + s.w : 2 * Math.min(cx, W - cx);
    const maxH = hasS ? H - s.y : hasN ? s.y + s.h : 2 * Math.min(cy, H - cy);
    const k = Math.min(1, maxW / w, maxH / h);
    w *= k; h *= k;
    const x = hasE ? s.x : hasW ? s.x + s.w - w : cx - w / 2;
    const y = hasS ? s.y : hasN ? s.y + s.h - h : cy - h / 2;
    return { x, y, w, h };
  }

  // ---------- inputs / buttons ----------
  for (const k in inputs) {
    inputs[k].addEventListener("change", () => {
      if (!bytes) return;
      const c = { ...crop, [k]: Number(inputs[k].value) || 0 };
      const r = currentRatio();
      if (r && k === "w") c.h = c.w / r;
      if (r && k === "h") c.w = c.h * r;
      setCrop(c);
      saveMemSoon();
      for (const j in inputs) inputs[j].value = crop[j];
    });
  }

  $("ratios").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    document.querySelectorAll("#ratios button").forEach((x) => x.classList.toggle("on", x === b));
    ratio = b.dataset.r === "orig" ? "orig" : Number(b.dataset.r);
    const r = currentRatio();
    if (bytes && r) setCrop(fitRatioBox(r, crop.w > 2 && crop.h > 2 ? crop : null));
    saveMemSoon();
  });

  $("all").onclick = () => { if (!bytes) return; const r = currentRatio(); setCrop(r ? fitRatioBox(r) : { x: 0, y: 0, w: W, h: H }); saveMemSoon(); };
  $("center").onclick = () => { if (bytes) setCrop({ ...crop, x: (W - crop.w) / 2, y: (H - crop.h) / 2 }); saveMemSoon(); };

  document.addEventListener("keydown", (e) => {
    if (!bytes || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const st = e.shiftKey ? 10 : 1;
    const m = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
    if (m) { e.preventDefault(); setCrop({ ...crop, x: crop.x + m[0], y: crop.y + m[1] }); saveMemSoon(); }
    if (e.key === "Enter") cut();
  });

  function cut() {
    if (!bytes) return;
    setStatus("Đang cắt…");
    setTimeout(() => {
      try {
        saveMem();
        const t0 = performance.now();
        const out = GifCrop.crop(bytes, crop.x, crop.y, crop.w, crop.h);
        const blob = new Blob([out], { type: "image/gif" });
        if (resUrl) URL.revokeObjectURL(resUrl);
        resUrl = URL.createObjectURL(blob);
        const fname = `${baseName}_crop_${crop.w}x${crop.h}.gif`;
        $("resImg").src = resUrl;
        const a = $("resLink");
        a.href = resUrl; a.download = fname; a.textContent = "Tải lại: " + fname;
        $("resMeta").innerHTML = `<b>${crop.w} × ${crop.h}</b> px · ${fmtBytes(out.length)}`;
        $("result").style.display = "block";
        History.add("gif", fname, crop.w, crop.h, blob);
        a.click();
        setStatus(`Đã cắt xong (${Math.round(performance.now() - t0)} ms) — file đã được tải về.`, "ok");
      } catch (e) {
        setStatus("Lỗi khi cắt: " + e.message, "err");
      }
    }, 20);
  }
  cutBtn.onclick = cut;

  // ---------- MP4 export ----------
  const M_KEY = "cutgift.mp4opts";
  const mEls = { scale: $("mScale"), smooth: $("mSmooth"), len: $("mLen"), bg: $("mBg") };
  try { const o = JSON.parse(localStorage.getItem(M_KEY)); if (o) for (const k in mEls) if (o[k] != null) mEls[k].value = o[k]; } catch {}
  for (const k in mEls) mEls[k].addEventListener("change", () => {
    try { const o = {}; for (const j in mEls) o[j] = mEls[j].value; localStorage.setItem(M_KEY, JSON.stringify(o)); } catch {}
    updateMp4Info();
  });
  function updateMp4Info() {
    if (!bytes || !crop.w) { $("mInfo").textContent = ""; return; }
    const o = Mp4Export.outputSize(crop.w, crop.h, mEls.scale.value);
    $("mInfo").textContent = `Video ra: ${o.w} × ${o.h} px`;
  }
  let mBusy = false, mUrl = null;
  $("mp4").onclick = async () => {
    if (!bytes || mBusy) return;
    mBusy = true; $("mp4").disabled = true;
    const st = $("mStatus");
    st.style.color = ""; st.textContent = "Đang tạo video… 0%";
    saveMem();
    try {
      const t0 = performance.now();
      const r = await Mp4Export.exportMp4(bytes, { ...crop }, {
        scale: mEls.scale.value, smooth: mEls.smooth.value === "1",
        minSeconds: Number(mEls.len.value), background: mEls.bg.value,
      }, (p) => { st.textContent = "Đang tạo video… " + Math.round(p * 100) + "%"; });
      const blob = new Blob([r.buffer], { type: "video/mp4" });
      if (mUrl) URL.revokeObjectURL(mUrl);
      mUrl = URL.createObjectURL(blob);
      const fname = `${baseName}_crop_${r.width}x${r.height}.mp4`;
      $("mVideo").src = mUrl;
      const a = $("mLink"); a.href = mUrl; a.download = fname; a.textContent = "Tải lại: " + fname;
      $("mMeta").innerHTML = `<b>${r.width} × ${r.height}</b> px · ${r.seconds.toFixed(2)}s` +
        (r.loops > 1 ? ` (${r.loops} vòng)` : "") + ` · ${fmtBytes(blob.size)}`;
      $("mResult").style.display = "block";
      History.add("mp4", fname, r.width, r.height, blob);
      a.click();
      st.style.color = "var(--ok)";
      st.textContent = `Xong (${((performance.now() - t0) / 1000).toFixed(1)}s) — file MP4 đã được tải về.`;
    } catch (e) {
      st.style.color = "var(--err)";
      st.textContent = "Lỗi khi tạo video: " + (e && e.message || e);
    } finally {
      mBusy = false; $("mp4").disabled = false;
    }
  };

  // ---------- history (IndexedDB: info + the downloaded file itself) ----------
  const History = (() => {
    const PER_PAGE = 5, MAX_ITEMS = 300;
    let dbp = null, page = 1, liveUrls = [];
    const rq = (r) => new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
    const done = (t) => new Promise((ok, bad) => { t.oncomplete = ok; t.onerror = () => bad(t.error); t.onabort = () => bad(t.error); });
    function db() {
      return dbp || (dbp = new Promise((ok, bad) => {
        const r = indexedDB.open("cutgift", 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore("meta", { keyPath: "id", autoIncrement: true });
          d.createObjectStore("files");
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => bad(r.error);
      }));
    }
    async function all() {
      const d = await db();
      const list = await rq(d.transaction("meta").objectStore("meta").getAll());
      return list.sort((a, b) => b.id - a.id);
    }
    async function getFile(id) { const d = await db(); return rq(d.transaction("files").objectStore("files").get(id)); }
    async function remove(ids) {
      const d = await db();
      const t = d.transaction(["meta", "files"], "readwrite");
      for (const id of ids) { t.objectStore("meta").delete(id); t.objectStore("files").delete(id); }
      await done(t);
    }
    async function add(type, fileName, width, height, blob) {
      try {
        const d = await db();
        const meta = { type, fileName, width, height, size: blob.size, time: Date.now(),
          url: source.url, srcName: source.name, crop: { ...crop }, srcW: W, srcH: H };
        const t = d.transaction(["meta", "files"], "readwrite");
        const id = await rq(t.objectStore("meta").add(meta));
        t.objectStore("files").put(blob, id);
        await done(t);
        const list = await all();
        if (list.length > MAX_ITEMS) await remove(list.slice(MAX_ITEMS).map((m) => m.id));
        updateBadge(Math.min(list.length, MAX_ITEMS));
        if (!$("histModal").hidden) { page = 1; render(); }
      } catch (e) { console.warn("Không lưu được lịch sử:", e); }
    }
    function updateBadge(n) { $("histBadge").textContent = n ? String(n) : ""; }
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    function pagerHtml(cur, total) {
      if (total <= 1) return "";
      const nums = [...new Set([1, total, cur - 2, cur - 1, cur, cur + 1, cur + 2])]
        .filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
      let h = '<button data-p="' + (cur - 1) + '"' + (cur === 1 ? " disabled" : "") + ">‹</button>", prev = 0;
      for (const p of nums) {
        if (p - prev > 1) h += '<span class="dots">…</span>';
        h += '<button data-p="' + p + '" class="' + (p === cur ? "on" : "") + '">' + p + "</button>";
        prev = p;
      }
      return h + '<button data-p="' + (cur + 1) + '"' + (cur === total ? " disabled" : "") + ">›</button>";
    }

    function itemHtml(m) {
      const link = m.url
        ? '<a class="hLink" href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(m.url) + '">' + esc(m.url) + "</a>"
        : '<div class="meta">File trên máy: ' + esc(m.srcName || "") + "</div>";
      return '<div class="hItem" data-id="' + m.id + '">' +
        '<div class="hThumb" data-thumb="' + m.id + '"></div>' +
        '<div class="hInfo">' +
          '<div class="hName"><span class="tag ' + m.type + '">' + m.type.toUpperCase() + "</span> " + esc(m.fileName) + "</div>" +
          '<div class="meta">' + m.width + " × " + m.height + " px · " + fmtBytes(m.size) + " · " + new Date(m.time).toLocaleString("vi-VN") + "</div>" +
          link +
          '<div class="hBtns">' +
            '<button data-act="dl">⬇ Tải về</button>' +
            '<button data-act="open"' + (m.url ? "" : ' disabled title="Ảnh mở từ file trên máy, không có link"') + ">↺ Mở lại</button>" +
            '<button data-act="copy"' + (m.url ? "" : " disabled") + ">📋 Copy link</button>" +
            '<button data-act="del" class="danger" title="Xoá mục này">🗑</button>' +
          "</div>" +
        "</div></div>";
    }

    async function render() {
      liveUrls.forEach((u) => URL.revokeObjectURL(u)); liveUrls = [];
      const list = await all();
      updateBadge(list.length);
      const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
      page = clamp(page, 1, pages);
      const total = list.reduce((s, m) => s + m.size, 0);
      $("histCount").textContent = list.length ? list.length + " mục · " + fmtBytes(total) + " · trang " + page + "/" + pages : "";
      const el = $("histList");
      if (!list.length) {
        el.innerHTML = '<p class="meta" style="text-align:center;padding:30px 0">Chưa có lịch sử. Mỗi lần bạn cắt GIF hoặc xuất MP4 sẽ được lưu ở đây.</p>';
        $("histPager").innerHTML = "";
        return;
      }
      const items = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
      el.innerHTML = items.map(itemHtml).join("");
      $("histPager").innerHTML = pagerHtml(page, pages);
      for (const m of items) {
        const f = await getFile(m.id);
        const holder = el.querySelector('[data-thumb="' + m.id + '"]');
        if (!f || !holder) continue;
        const u = URL.createObjectURL(f); liveUrls.push(u);
        holder.innerHTML = m.type === "mp4"
          ? '<video src="' + u + '" muted loop autoplay playsinline></video>'
          : '<img src="' + u + '" alt="">';
      }
    }

    $("histList").addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const id = Number(b.closest(".hItem").dataset.id);
      const m = (await all()).find((x) => x.id === id);
      if (!m) return;
      const act = b.dataset.act;
      if (act === "dl") {
        const f = await getFile(id);
        if (!f) return alert("Không tìm thấy file đã lưu.");
        const u = URL.createObjectURL(f);
        const a = document.createElement("a"); a.href = u; a.download = m.fileName; a.click();
        setTimeout(() => URL.revokeObjectURL(u), 5000);
      } else if (act === "open") {
        close();
        urlIn.value = m.url;
        pendingCrop = m.crop;
        await loadUrl(m.url);
        pendingCrop = null;
      } else if (act === "copy") {
        try { await navigator.clipboard.writeText(m.url); b.textContent = "✔ Đã copy"; }
        catch { prompt("Copy link:", m.url); }
        setTimeout(() => { b.textContent = "📋 Copy link"; }, 1500);
      } else if (act === "del") {
        await remove([id]); render();
      }
    });
    $("histPager").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-p]");
      if (!b || b.disabled) return;
      page = Number(b.dataset.p); render();
    });
    $("histClear").onclick = async () => {
      const list = await all();
      if (!list.length) return;
      if (!confirm("Xoá toàn bộ " + list.length + " mục lịch sử và các file đã lưu trong Cut Gift?\n(File đã tải về máy không bị xoá.)")) return;
      await remove(list.map((m) => m.id)); page = 1; render();
    };
    function open() { $("histModal").hidden = false; page = 1; render(); }
    function close() {
      $("histModal").hidden = true;
      liveUrls.forEach((u) => URL.revokeObjectURL(u)); liveUrls = [];
      $("histList").innerHTML = "";
    }
    $("histBtn").onclick = open;
    $("histClose").onclick = close;
    $("histModal").addEventListener("click", (e) => { if (e.target === $("histModal")) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("histModal").hidden) close(); });
    all().then((l) => updateBadge(l.length)).catch(() => {});
    return { add };
  })();

  // ---------- url / file / paste / drop ----------
  $("load").onclick = () => loadUrl(urlIn.value);
  urlIn.addEventListener("keydown", (e) => { if (e.key === "Enter") loadUrl(urlIn.value); });
  urlIn.addEventListener("paste", () => setTimeout(() => loadUrl(urlIn.value), 0));
  $("openFile").onclick = () => $("file").click();
  $("file").onchange = (e) => loadFile(e.target.files[0]);

  document.addEventListener("paste", (e) => {
    if (document.activeElement === urlIn) return;
    const items = [...(e.clipboardData && e.clipboardData.items || [])];
    const f = items.find((i) => i.type === "image/gif");
    if (f) return loadFile(f.getAsFile());
    const t = e.clipboardData.getData("text");
    if (/^https?:\/\//i.test(t.trim())) { urlIn.value = t.trim(); loadUrl(t); }
  });

  const drop = $("drop");
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; drop.style.display = "flex"; });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; drop.style.display = "none"; } });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault(); dragDepth = 0; drop.style.display = "none";
    const f = e.dataTransfer.files[0];
    if (f) return loadFile(f);
    const t = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text");
    if (t) { urlIn.value = t.trim(); loadUrl(t); }
  });

  urlIn.focus();
})();
