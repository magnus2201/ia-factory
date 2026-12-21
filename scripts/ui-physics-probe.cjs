#!/usr/bin/env node
/**
 * ui-physics-probe.cjs - Zero-Dependency Runtime UI Physics Probe (IA Factory v5.2.1)
 *
 * Launches headless Chrome/Edge via Chrome DevTools Protocol (Node 24 built-in WebSocket),
 * interacts generically with buttons/tabs/switches, and samples real DOM trajectories inside
 * a single in-page requestAnimationFrame loop (zero extra CDP round-trips) to detect:
 *   1. [UI-TELEPORT]: Persistent/sibling/container element jumping >=90% in frame 1 with 0 active animation.
 *   2. [UI-EXIT-OVERLAP]: Exiting element overlapping a sibling with zIndex >= sibling.zIndex or pointerEvents != none.
 *   3. [UI-GLITCH-RESTART]: Mid-animation reversal/restart (e.g. two animation engines colliding on same DOM node).
 *   4. [UI-ANIMATION-STALL]: Animation stalling mid-way or snapping >45% abruptly at the very end.
 *   5. [UI-TYPEWRITER-SHIFT]: Adjacent siblings jittering horizontally while a persistent element updates text.
 *   6. [UI-EXIT-MISSING]: Element >=24x24px disappearing in 0ms without >=3 transitioning exit frames.
 *   7. Runtime console/page errors.
 */
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const argv = process.argv.slice(2);
const getArg = (flag, fallback = "") => {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
};

const targetUrlArg = getArg("--url");
const targetFileArg = getArg("--file");
const projectDir = path.resolve(getArg("--dir", process.cwd()));
const writeReceipt = argv.includes("--write-receipt");
const isMobile = argv.includes("--mobile");
const maxClicks = Math.max(1, Number(getArg("--max-clicks", "18")) || 18);

function findBrowserBinary() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
        ]
      : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
        ]
      : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  const pwBase =
    process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || "", "ms-playwright")
      : path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(pwBase)) {
    try {
      const dirs = fs.readdirSync(pwBase).filter((d) => d.startsWith("chromium")).sort().reverse();
      for (const d of dirs) {
        const exe =
          process.platform === "win32"
            ? path.join(pwBase, d, "chrome-win", "chrome.exe")
            : path.join(pwBase, d, "chrome-linux", "chrome");
        if (fs.existsSync(exe)) return exe;
      }
    } catch (_) {}
  }
  return null;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp"
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || "/").split("?")[0];
      const rel = reqUrl === "/" ? "index.html" : reqUrl.replace(/^\/+/, "");
      const safePath = path.resolve(rootDir, rel);
      if (!safePath.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
        res.writeHead(404);
        return res.end("Not Found");
      }
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(safePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function launchChrome(browserBin, userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      browserBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--remote-debugging-port=0",
        `--user-data-dir=${userDataDir}`,
        "about:blank"
      ],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true }
    );

    let stderrBuf = "";
    const timer = setTimeout(() => {
      try { proc.kill(); } catch (_) {}
      reject(new Error(`Timeout esperando DevTools de ${browserBin}: ${stderrBuf.slice(0, 300)}`));
    }, 15000);

    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ proc, wsUrl: m[1] });
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    ws.onopen = () => {
      resolve({
        call(method, params = {}, sessionId = undefined) {
          return new Promise((res, rej) => {
            const id = nextId++;
            const msg = { id, method, params };
            if (sessionId) msg.sessionId = sessionId;
            pending.set(id, { res, rej, method });
            ws.send(JSON.stringify(msg));
          });
        },
        on(event, fn) {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        },
        close() {
          try { ws.close(); } catch (_) {}
        }
      });
    };

    ws.onmessage = (ev) => {
      let data;
      try { data = JSON.parse(ev.data); } catch (_) { return; }
      if (data.id && pending.has(data.id)) {
        const { res, rej } = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) rej(new Error(data.error.message || JSON.stringify(data.error)));
        else res(data.result || {});
      } else if (data.method && listeners.has(data.method)) {
        for (const fn of listeners.get(data.method)) {
          try { fn(data.params, data.sessionId); } catch (_) {}
        }
      }
    };

    ws.onerror = (err) => reject(err);
  });
}

function computeUiProbeHash(dir) {
  const hash = crypto.createHash("sha256");
  const uiRe = /\.(tsx|jsx|vue|svelte|css|scss|html)$/i;
  const skip = new Set(["node_modules", ".git", "dist", "build", ".next", "_archive"]);
  const files = [];
  function walk(curr, depth) {
    if (depth > 5) return;
    let ents = [];
    try { ents = fs.readdirSync(curr, { withFileTypes: true }); } catch (_) { return; }
    for (const ent of ents) {
      if (skip.has(ent.name)) continue;
      const full = path.join(curr, ent.name);
      if (ent.isDirectory()) walk(full, depth + 1);
      else if (ent.isFile() && uiRe.test(ent.name)) files.push(full);
    }
  }
  walk(dir, 0);
  files.sort();
  for (const f of files) {
    hash.update(path.relative(dir, f).replace(/\\/g, "/") + "\0");
    hash.update(fs.readFileSync(f));
    hash.update("\0");
  }
  return hash.digest("hex");
}

const IN_PAGE_PROBE_SOURCE = `
(async function runUiPhysicsProbe(maxClicks) {
  // Keep type="submit" buttons and SPA links testable without triggering hard full-page reload
  document.addEventListener('submit', (e) => {
    try { e.preventDefault(); } catch (_) {}
  }, false);
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) {
      const href = a.getAttribute('href') || '';
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
        try { e.preventDefault(); } catch (_) {}
      }
    }
  }, false);

  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

  async function sampleTrajectory(durationMs = 460, intervalMs = 60) {
    const frames = [];
    await nextFrame();
    const tStart = performance.now();
    frames.push({ dt: 16, snap: tagVisibleElements() });
    let lastSample = tStart;
    while (performance.now() - tStart < durationMs) {
      await nextFrame();
      const now = performance.now();
      if (intervalMs <= 16 || now - lastSample >= intervalMs) {
        frames.push({ dt: Math.round(now - tStart), snap: tagVisibleElements() });
        lastSample = now;
      }
    }
    frames.push({ dt: Math.round(performance.now() - tStart), snap: tagVisibleElements() });
    return frames;
  }

  let uidCounter = 1;
  function parseZ(zStr) {
    const n = parseInt(zStr, 10);
    return Number.isFinite(n) ? n : 0;
  }

  function tagVisibleElements() {
    const els = document.querySelectorAll('button, [role="button"], [role="tab"], [role="switch"], [role="dialog"], li, article, aside, .toast, .toast-slot, .card, .modal-card, .bottom-sheet, [data-persist-id], [data-motion-role], [data-testid]');
    const map = {};
    for (const el of els) {
      if (el.closest('[data-probe-ignore="true"]')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const visible = cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 2 && r.height > 2;
      if (!visible && !el.dataset.iaProbeUid) continue;
      if (!el.dataset.iaProbeUid) el.dataset.iaProbeUid = 'u' + (uidCounter++);
      const uid = el.dataset.iaProbeUid;
      const anims = typeof el.getAnimations === 'function' ? el.getAnimations().filter((a) => a.playState === 'running').length : 0;
      const tDur = parseFloat(cs.transitionDuration || '0') || 0;
      map[uid] = {
        uid,
        tag: el.tagName.toLowerCase(),
        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 50),
        text: (el.innerText || '').trim().slice(0, 40),
        persistId: el.getAttribute('data-persist-id') || null,
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        opacity: parseFloat(cs.opacity || '1'),
        pointerEvents: cs.pointerEvents,
        zIndex: parseZ(cs.zIndex),
        visible,
        animating: anims > 0 || tDur > 0.01
      };
    }
    return map;
  }

  function isSameAxisSibling(a, b) {
    const elA = document.querySelector('[data-ia-probe-uid="' + a.uid + '"]');
    const elB = document.querySelector('[data-ia-probe-uid="' + b.uid + '"]');
    if (!elA || !elB) return false;
    if (elA.contains(elB) || elB.contains(elA)) return false;
    if (elA.closest('[role="dialog"], .toast-stack, .fab-backdrop, .sheet-backdrop, .bottom-sheet') !== elB.closest('[role="dialog"], .toast-stack, .fab-backdrop, .sheet-backdrop, .bottom-sheet')) {
      return false;
    }
    return true;
  }

  function intersectionArea(a, b) {
    const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return ix * iy;
  }

  const allControls = Array.from(
    document.querySelectorAll('button:not([disabled]), [role="button"]:not([aria-disabled="true"]), [role="tab"], [role="switch"]')
  ).filter((el) => {
    if (el.closest('[data-probe-ignore="true"]')) return false;
    if (el.getAttribute('data-probe-skip') === 'true') return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 4 && r.height > 4;
  });

  const queue = [];
  for (const el of allControls) {
    if (queue.length >= maxClicks) break;
    queue.push(el);
  }
  // Second pass: repeat toast/add triggers so sibling reflow is always exercised
  for (const el of allControls) {
    if (queue.length >= maxClicks) break;
    if (el.hasAttribute('data-toast') || /add|toast|notif|crear|nuevo/i.test((el.innerText || '') + ' ' + (el.dataset.testid || ''))) {
      queue.push(el);
    }
  }

  const teleportViolations = [];
  const exitOverlapViolations = [];
  const exitMissingViolations = [];
  const restartGlitchViolations = [];
  const stallViolations = [];
  const typewriterShiftViolations = [];
  const persistenceViolations = [];
  let interactionsTested = 0;

  for (const ctrl of queue) {
    const ctrlRect = ctrl.getBoundingClientRect();
    const ctrlStyle = getComputedStyle(ctrl);
    if (ctrlStyle.display === 'none' || ctrlStyle.visibility === 'hidden' || ctrlRect.width < 2) continue;

    const ctrlLabel = (ctrl.dataset.testid || ctrl.getAttribute('aria-label') || ctrl.innerText || ctrl.tagName).trim().slice(0, 40);
    const snap0 = tagVisibleElements();

    ctrl.click();
    interactionsTested++;

    // Sample every 16ms (~60Hz requestAnimationFrame) so every animation frame is verified deterministically
    const frames = await sampleTrajectory(460, 16);
    const snap16 = frames[0].snap;
    const snapEnd = frames[frames.length - 1].snap;

    // 1. Check 0ms teleport, mid-animation restart glitch, and end-stall across trajectory
    for (const uid of Object.keys(snap0)) {
      const s0 = snap0[uid];
      if (!s0.visible) continue;
      const series = frames.map((f) => f.snap[uid]).filter(Boolean);
      const sEnd = snapEnd[uid];
      if (series.length < 3) continue;

      if (sEnd && sEnd.visible && snap16[uid]) {
        const s16 = snap16[uid];
        const dTop = Math.abs(sEnd.top - s0.top);
        const dLeft = Math.abs(sEnd.left - s0.left);
        const dW = Math.abs(sEnd.width - s0.width);
        const dH = Math.abs(sEnd.height - s0.height);
        const maxDelta = Math.max(dTop, dLeft, dW, dH);

        if (maxDelta > 6) {
          const j16Top = Math.abs(s16.top - s0.top);
          const j16Left = Math.abs(s16.left - s0.left);
          const j16W = Math.abs(s16.width - s0.width);
          const j16H = Math.abs(s16.height - s0.height);
          if (
            (dTop > 6 && j16Top >= dTop * 0.9 && !s16.animating) ||
            (dLeft > 6 && j16Left >= dLeft * 0.9 && !s16.animating) ||
            (dW > 6 && j16W >= dW * 0.9 && !s16.animating) ||
            (dH > 6 && j16H >= dH * 0.9 && !s16.animating)
          ) {
            teleportViolations.push({
              trigger: ctrlLabel,
              target: s0.tag + (s0.cls ? '.' + s0.cls.split(' ')[0] : '') + ' (' + (s0.text || uid) + ')',
              deltaPx: Math.round(maxDelta),
              detail: 'Jumped >=90% in 1 frame with 0 active animation/transition'
            });
          }
        }
      }

      // 1b. Detect mid-animation restart / reversal (e.g., height or opacity moves toward target then rebounds >30%)
      for (const prop of ['height', 'top']) {
        const startVal = s0[prop];
        const endVal = sEnd && sEnd.visible ? sEnd[prop] : 0;
        const netDelta = endVal - startVal;
        if (Math.abs(netDelta) > 16) {
          let maxProgress = 0;
          let reversed = false;
          for (const pt of series) {
            if (!pt.visible) break;
            const prog = (pt[prop] - startVal) / netDelta;
            if (prog > maxProgress) maxProgress = prog;
            // Allow modest spring overshoot at the end (prog > 1.0), but detect mid-way pullback toward 0
            if (maxProgress > 0.25 && maxProgress < 0.95 && prog < maxProgress - 0.28) {
              reversed = true;
              break;
            }
          }
          if (reversed) {
            restartGlitchViolations.push({
              trigger: ctrlLabel,
              target: s0.tag + ' (' + (s0.text || uid) + ')',
              prop,
              detail: 'Mid-animation reversal/restart detected (>28% pullback)'
            });
          }
        }
      }

      // 1c. Detect abrupt end-stall (stalled then snapped >45% in final interval with active animation gone)
      if (sEnd && sEnd.visible && frames.length >= 4) {
        const prevPt = frames[frames.length - 2].snap[uid];
        if (prevPt && prevPt.visible) {
          const totalMove = Math.max(Math.abs(sEnd.top - s0.top), Math.abs(sEnd.height - s0.height));
          const finalSnap = Math.max(Math.abs(sEnd.top - prevPt.top), Math.abs(sEnd.height - prevPt.height));
          if (totalMove > 30 && finalSnap > totalMove * 0.5 && !sEnd.animating && !prevPt.animating) {
            stallViolations.push({
              trigger: ctrlLabel,
              target: s0.tag + ' (' + (s0.text || uid) + ')',
              detail: 'Stalled mid-way and snapped ' + Math.round(finalSnap) + 'px on final frame'
            });
          }
        }
      }
    }

    // 2. Check exiting elements: (a) MUST animate across >=3 frames ([UI-EXIT-MISSING]) and (b) zIndex < sibling.zIndex & pointerEvents=none
    for (const uid of Object.keys(snap0)) {
      const s0 = snap0[uid];
      const sEnd = snapEnd[uid];
      const exited = !sEnd || !sEnd.visible || sEnd.opacity < 0.05;
      if (!s0.visible || !exited) continue;

      if (s0.width >= 24 && s0.height >= 24 && !s0.persistId) {
        const midFrames = frames.slice(0, -1).map((f) => f.snap[uid]).filter((m) => m && m.visible && m.opacity > 0.05);
        const hasAnimatedTransition = midFrames.some((m) =>
          m.animating ||
          m.opacity < s0.opacity - 0.04 ||
          Math.abs(m.height - s0.height) > 2 ||
          Math.abs(m.width - s0.width) > 2 ||
          Math.abs(m.top - s0.top) > 2 ||
          Math.abs(m.left - s0.left) > 2
        );
        if (midFrames.length < 3 || !hasAnimatedTransition) {
          exitMissingViolations.push({
            trigger: ctrlLabel,
            target: s0.tag + (s0.cls ? '.' + s0.cls.split(' ')[0] : '') + ' (' + (s0.text || uid) + ')',
            observedFrames: midFrames.length,
            detail: 'Exited in ' + midFrames.length + ' frame(s) without visible exit animation (missing <AnimatePresence> or exit prop)'
          });
        }
      }

      for (const f of frames.slice(0, -1)) {
        const exMid = f.snap[uid];
        if (!exMid || !exMid.visible || exMid.opacity <= 0.08 || exMid.width < 4 || exMid.height < 4) continue;
        for (const otherUid of Object.keys(f.snap)) {
          if (otherUid === uid) continue;
          const sib = f.snap[otherUid];
          if (!sib.visible || sib.opacity <= 0.08) continue;
          if (!isSameAxisSibling(exMid, sib)) continue;
          const area = intersectionArea(exMid, sib);
          const minArea = Math.min(exMid.width * exMid.height, sib.width * sib.height);
          if (area > 24 && (area / Math.max(1, minArea)) > 0.12) {
            const properlyBehind = exMid.zIndex < sib.zIndex && exMid.pointerEvents === 'none';
            if (!properlyBehind) {
              exitOverlapViolations.push({
                trigger: ctrlLabel,
                exiting: exMid.tag + ' (' + (exMid.text || uid) + ')',
                sibling: sib.tag + ' (' + (sib.text || otherUid) + ')',
                overlapPx2: Math.round(area),
                zCheck: 'exiting.z=' + exMid.zIndex + ', sibling.z=' + sib.zIndex + ', pe=' + exMid.pointerEvents
              });
              break;
            }
          }
        }
      }
    }

    // 3. Typewriter / text-change horizontal sibling jitter check (same parent container only)
    const changedPersistUids = Object.keys(snap0).filter((uid) => {
      const a = snap0[uid];
      const b = snapEnd[uid];
      return a && b && a.visible && b.visible && a.persistId && a.text !== b.text;
    });
    if (changedPersistUids.length > 0) {
      const changedEls = changedPersistUids
        .map((u) => document.querySelector('[data-ia-probe-uid="' + u + '"]'))
        .filter(Boolean);
      for (const uid of Object.keys(snap0)) {
        const s0 = snap0[uid];
        if (!s0.visible || s0.persistId) continue;
        const sibEl = document.querySelector('[data-ia-probe-uid="' + uid + '"]');
        if (!sibEl) continue;
        const sharesParent = changedEls.some((ce) => ce.parentElement && ce.parentElement.contains(sibEl));
        if (!sharesParent) continue;
        const lefts = frames.map((f) => f.snap[uid]?.left).filter((v) => typeof v === 'number');
        if (lefts.length >= 3) {
          const minL = Math.min(...lefts);
          const maxL = Math.max(...lefts);
          if (maxL - minL > 2.5 && Math.abs((snapEnd[uid]?.left ?? s0.left) - s0.left) < 1.5) {
            typewriterShiftViolations.push({
              trigger: ctrlLabel,
              sibling: s0.tag + ' (' + (s0.text || uid) + ')',
              jitterPx: Math.round((maxL - minL) * 10) / 10
            });
          }
        }
      }
    }

    // 4. Persistent ID uniqueness check
    const persistCounts = {};
    for (const s of Object.values(snapEnd)) {
      if (s.visible && s.persistId) {
        persistCounts[s.persistId] = (persistCounts[s.persistId] || 0) + 1;
      }
    }
    for (const [pid, cnt] of Object.entries(persistCounts)) {
      if (cnt > 1) {
        persistenceViolations.push({
          trigger: ctrlLabel,
          persistId: pid,
          detail: 'Duplicate visible nodes sharing data-persist-id=' + pid
        });
      }
    }
  }

  return {
    interactionsTested,
    controlsDiscovered: allControls.length,
    teleportViolations,
    exitOverlapViolations,
    exitMissingViolations,
    restartGlitchViolations,
    stallViolations,
    typewriterShiftViolations,
    persistenceViolations
  };
})
`;

async function main() {
  const browserBin = findBrowserBinary();
  if (!browserBin) {
    console.error("[FAIL] No se encontro Chrome/Edge/Chromium instalado para ejecutar ui-physics-probe.");
    process.exit(1);
  }

  let serverHandle = null;
  let targetUrl = targetUrlArg;

  if (!targetUrl) {
    let htmlPath = targetFileArg ? path.resolve(targetFileArg) : "";
    if (!htmlPath) {
      const distIndex = path.join(projectDir, "dist", "index.html");
      const rootIndex = path.join(projectDir, "index.html");
      if (fs.existsSync(distIndex)) htmlPath = distIndex;
      else if (fs.existsSync(rootIndex)) htmlPath = rootIndex;
    }
    if (!htmlPath || !fs.existsSync(htmlPath)) {
      console.error("[FAIL] Especifique --url <http://...> o --file <ruta.html> valido.");
      process.exit(1);
    }
    const serveRoot = path.dirname(htmlPath);
    const relName = path.basename(htmlPath);
    serverHandle = await startStaticServer(serveRoot);
    targetUrl = `http://127.0.0.1:${serverHandle.port}/${relName}`;
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-ui-probe-"));
  let proc = null;
  let cdp = null;

  try {
    const launched = await launchChrome(browserBin, userDataDir);
    proc = launched.proc;
    cdp = await createCdpClient(launched.wsUrl);

    const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });

    const consoleErrors = [];
    cdp.on("Runtime.exceptionThrown", (params) => {
      const desc = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || "Runtime exception";
      consoleErrors.push(String(desc).slice(0, 200));
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params?.type === "error") {
        const msg = (params.args || []).map((a) => a.value || a.description || "").join(" ");
        consoleErrors.push(msg.slice(0, 200));
      }
    });

    await cdp.call("Page.enable", {}, sessionId);
    await cdp.call("Runtime.enable", {}, sessionId);
    if (isMobile) {
      await cdp.call("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      }, sessionId);
    } else {
      await cdp.call("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false
      }, sessionId);
    }

    const loadPromise = new Promise((res) => {
      cdp.on("Page.loadEventFired", () => res());
      setTimeout(res, 10000);
    });
    await cdp.call("Page.navigate", { url: targetUrl }, sessionId);
    await loadPromise;
    await new Promise((r) => setTimeout(r, 600));

    let evalRes = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        evalRes = await cdp.call(
          "Runtime.evaluate",
          {
            expression: `(${IN_PAGE_PROBE_SOURCE})(${maxClicks})`,
            awaitPromise: true,
            returnByValue: true
          },
          sessionId
        );
        break;
      } catch (evalErr) {
        const msg = String(evalErr && evalErr.message ? evalErr.message : evalErr);
        if (attempt === 1 && /Inspected target navigated or closed|Execution context was destroyed/i.test(msg)) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        throw evalErr;
      }
    }

    if (evalRes.exceptionDetails) {
      throw new Error("In-page probe error: " + JSON.stringify(evalRes.exceptionDetails));
    }

    const report = evalRes.result?.value || {};
    const teleports = report.teleportViolations || [];
    const overlaps = report.exitOverlapViolations || [];
    const exitMissing = report.exitMissingViolations || [];
    const restarts = report.restartGlitchViolations || [];
    const stalls = report.stallViolations || [];
    const typeShifts = report.typewriterShiftViolations || [];
    const persistErrs = report.persistenceViolations || [];
    const totalErrors =
      consoleErrors.length +
      teleports.length +
      overlaps.length +
      exitMissing.length +
      restarts.length +
      stalls.length +
      typeShifts.length +
      persistErrs.length;

    console.log("====================================================");
    console.log("  UI PHYSICS RUNTIME PROBE (IA Factory v5.2.7 - 60Hz)");
    console.log("====================================================");
    console.log(`Target: ${targetUrl}`);
    console.log(`Controls discovered: ${report.controlsDiscovered} | Interactions tested: ${report.interactionsTested}`);
    console.log(`Console errors: ${consoleErrors.length}`);
    console.log(`[UI-TELEPORT] violations: ${teleports.length}`);
    for (const v of teleports) console.log(`  ✖ [UI-TELEPORT] trigger="${v.trigger}" target="${v.target}" delta=${v.deltaPx}px`);
    console.log(`[UI-EXIT-OVERLAP] violations: ${overlaps.length}`);
    for (const v of overlaps) console.log(`  ✖ [UI-EXIT-OVERLAP] trigger="${v.trigger}" exiting="${v.exiting}" overlapped="${v.sibling}" (${v.zCheck})`);
    console.log(`[UI-EXIT-MISSING] violations: ${exitMissing.length}`);
    for (const v of exitMissing) console.log(`  ✖ [UI-EXIT-MISSING] trigger="${v.trigger}" target="${v.target}" (${v.detail})`);
    console.log(`[UI-GLITCH-RESTART] violations: ${restarts.length}`);
    for (const v of restarts) console.log(`  ✖ [UI-GLITCH-RESTART] trigger="${v.trigger}" target="${v.target}" prop=${v.prop}`);
    console.log(`[UI-ANIMATION-STALL] violations: ${stalls.length}`);
    for (const v of stalls) console.log(`  ✖ [UI-ANIMATION-STALL] trigger="${v.trigger}" target="${v.target}" (${v.detail})`);
    console.log(`[UI-TYPEWRITER-SHIFT] violations: ${typeShifts.length}`);
    for (const v of typeShifts) console.log(`  ✖ [UI-TYPEWRITER-SHIFT] trigger="${v.trigger}" sibling="${v.sibling}" jitter=${v.jitterPx}px`);
    console.log(`[UI-PERSISTENCE] violations: ${persistErrs.length}`);
    for (const v of persistErrs) console.log(`  ✖ [UI-PERSISTENCE] trigger="${v.trigger}" id="${v.persistId}" (${v.detail})`);
    for (const ce of consoleErrors) console.log(`  ✖ [CONSOLE-ERROR] ${ce}`);

    if (writeReceipt) {
      const receipt = {
        generatedBy: "ui-physics-probe.cjs",
        status: totalErrors === 0 ? "PASS" : "FAIL",
        url: targetUrl,
        verifiedAt: new Date().toISOString(),
        frameIntervalMs: 16,
        probeHash: computeUiProbeHash(projectDir),
        consoleErrors: consoleErrors.length,
        routesChecked: ["/"],
        interactionsTested: report.interactionsTested || 0,
        teleportViolations: teleports.length,
        exitOverlapViolations: overlaps.length,
        exitMissingViolations: exitMissing.length,
        restartGlitchViolations: restarts.length,
        stallViolations: stalls.length,
        typewriterShiftViolations: typeShifts.length,
        persistenceViolations: persistErrs.length
      };
      fs.writeFileSync(path.join(projectDir, ".verify-e2e-receipt.json"), JSON.stringify(receipt, null, 2) + "\n", "utf8");
    }

    if (totalErrors > 0) {
      console.log("VERDICT: UI PHYSICS PROBE FAILED");
      process.exitCode = 1;
    } else {
      console.log("VERDICT: UI PHYSICS PROBE PASSED");
      process.exitCode = 0;
    }
  } finally {
    if (cdp) cdp.close();
    if (serverHandle) {
      try { serverHandle.server.close(); } catch (_) {}
    }
    if (proc) {
      await new Promise((resolve) => {
        proc.once("exit", resolve);
        try { proc.kill(); } catch (_) { resolve(); }
        setTimeout(resolve, 1500);
      });
    }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error("[FAIL] ui-physics-probe error:", err.message);
  process.exit(1);
});
