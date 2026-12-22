#!/usr/bin/env node
// Tasarım ↔ uygulama karşılaştırması. Kurulu Chrome'u ekransız açar (Node'un kendi WebSocket'i + CDP, bağımlılık yok).
//   node scripts/ui-compare.mjs 01                      tasarım 01 ile uygulama yan yana; fark varsa çıkış kodu 1
//   node scripts/ui-compare.mjs 01 --self               tasarımı kendisiyle karşılaştırır (0 fark beklenir)
//   node scripts/ui-compare.mjs --shot /jobs --width 390 --out jobs.png    yalnız ekran görüntüsü
// Çıkış kodu: 0 aynı · 1 fark var · 2 çalıştırılamadı (Chrome yok, adres kapalı, liste hatalı).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DESIGN = join(REPO, "docs", "yeni-arayuz");
const DEFAULT_HEIGHT = 900;
const LOAD_MS = 30_000;
/** Aynı anda karşılaştırılan ekran sayısı ("hepsi" 23 görünümdür). */
const PARALLEL = 4;

/** Parçaların yerini ve ölçüsünü karşılaştırır (Chrome'suz, saf). Kutular {x, y, width, height}; bulunamayan parça null. */
export function compareParts(parts, design, app, tolerance = 4) {
  return parts.map((part) => {
    const limit = part.tolerance ?? tolerance;
    const a = relative(design, part, part.name);
    const b = relative(app, part, part.name);
    if (!a || !b) return { name: part.name, ok: false, reason: a ? "missing-app" : "missing-design" };
    const delta = { x: diff(b.x, a.x), y: diff(b.y, a.y), width: diff(b.width, a.width), height: diff(b.height, a.height) };
    const over = Object.keys(delta).filter((key) => !(part.ignore ?? []).includes(key) && Math.abs(delta[key]) > limit);
    return { name: part.name, ok: over.length === 0, ...(over.length ? { reason: "moved", over } : {}), delta };
  });
}

const diff = (a, b) => Math.round((a - b) * 10) / 10;
/** `relativeTo` verilen parçanın yeri, o parçanın sol üst köşesinden ölçülür (04'te beş panel yan yana duruyor). */
function relative(boxes, part, name) {
  const box = boxes[name];
  if (!box) return null;
  if (!part.relativeTo) return box;
  const origin = boxes[part.relativeTo];
  return origin ? { ...box, x: box.x - origin.x, y: box.y - origin.y } : null;
}

/** "04" hem "04" hem "04-video" gibi alt görünümleri seçer; "hepsi" bütün listeyi. */
export function pickScreens(list, id) {
  const keys = Object.keys(list.screens).sort();
  const found = id === "hepsi" ? keys : keys.filter((key) => key === id || key.startsWith(`${id}-`));
  if (!found.length) throw new Error(`Ekran bulunamadı: ${id}. Listede olanlar: ${keys.join(", ")}`);
  return found;
}

const FLAGS = new Set(["self"]);
const VALUES = new Set(["app", "path", "out", "width", "height", "lang", "parts", "tolerance", "shot"]);

/** Komut satırı: bir ekran adı ya da --shot. Tanınmayan seçenek hatadır (yazım yanlışı sessizce geçmesin). */
export function parseArgs(argv) {
  const opts = { width: 1440, height: DEFAULT_HEIGHT, lang: "tr", app: "http://127.0.0.1:3100" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      if (opts.screen) throw new Error(`Tek ekran yaz: ${opts.screen}, ${arg}`);
      opts.screen = arg;
      continue;
    }
    const name = arg.slice(2);
    if (FLAGS.has(name)) opts[name] = true;
    else if (VALUES.has(name)) {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) throw new Error(`--${name} bir değer ister`);
      opts[name] = value;
    } else throw new Error(`Bilinmeyen seçenek: ${arg}`);
  }
  for (const key of ["width", "height", "tolerance"]) {
    if (opts[key] === undefined) continue;
    opts[key] = Number(opts[key]);
    if (!Number.isFinite(opts[key]) || opts[key] < 0) throw new Error(`--${key} sayı olmalı`);
  }
  if (!["tr", "en"].includes(opts.lang)) throw new Error("--lang tr ya da en olmalı");
  if (Boolean(opts.screen) === Boolean(opts.shot)) throw new Error("Kullanım: node scripts/ui-compare.mjs <ekran|hepsi> [--app adres] [--path yol] [--parts a,b] [--lang tr|en] [--out klasör] [--self]\n     ya da: node scripts/ui-compare.mjs --shot <yol|adres> [--width 390] [--out dosya.png]");
  return opts;
}

/** Kurulu Chrome'un yolu: önce YS_CHROME, sonra bilinen yerler. */
export function findChrome(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.YS_CHROME) {
    if (exists(env.YS_CHROME)) return env.YS_CHROME;
    throw new Error(`YS_CHROME yolunda Chrome yok: ${env.YS_CHROME}`);
  }
  const places = {
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", join(homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), "/Applications/Chromium.app/Contents/MacOS/Chromium"],
    win32: [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean).map((base) => join(base, "Google", "Chrome", "Application", "chrome.exe")),
  }[platform] ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  const found = places.find((path) => exists(path));
  if (!found) throw new Error("Chrome bulunamadı. Google Chrome'u kur ya da yolunu YS_CHROME ile ver.");
  return found;
}

// ---------------- Chrome (CDP) ----------------

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/** Söz süre içinde bitmezse undefined; bekleyen zamanlayıcı süreci açık tutmaz. */
const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((done) => { timer = setTimeout(done, ms); })]).finally(() => clearTimeout(timer));
};

/** Yüklü makinede Chrome ilk açılışta düşebiliyor; bir kez daha denenir. */
async function openChrome() {
  const chrome = findChrome();
  return launch(chrome).catch(() => launch(chrome));
}

async function launch(chrome) {
  const profile = mkdtempSync(join(tmpdir(), "ys-ui-compare-"));
  // --disable-gpu: ekran kartıyla çizilen resimler çekimden çekime birkaç renk tonu oynuyor, yazılımla çizilenler hep aynı.
  const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--force-color-profile=srgb", "--disable-extensions", "about:blank"], { stdio: "ignore" });
  const exited = new Promise((done) => child.once("exit", done));
  let failed;
  child.once("error", (error) => { failed = error; });
  const cleanup = async () => {
    child.kill();
    await within(exited, 3_000);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const portFile = join(profile, "DevToolsActivePort");
    let socketUrl;
    for (const until = Date.now() + 20_000; !socketUrl && Date.now() < until && child.exitCode === null && !failed; await pause(50)) {
      const [port, path] = existsSync(portFile) ? readFileSync(portFile, "utf8").split("\n") : [];
      if (port && path) socketUrl = `ws://127.0.0.1:${port}${path}`;
    }
    if (!socketUrl) throw new Error(`Chrome açılmadı (${chrome})${failed ? `: ${failed.message}` : ""}. Başka bir Chrome için YS_CHROME ile yolunu ver.`);
    const socket = new WebSocket(socketUrl);
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = () => fail(new Error("Chrome'a bağlanılamadı"));
    });
    let next = 0;
    const waiting = new Map();
    const listeners = new Set();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (!message.id) return void listeners.forEach((listener) => listener(message));
      const { done, fail } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) fail(new Error(`Chrome: ${message.error.message}`));
      else done(message.result);
    };
    socket.onclose = () => {
      for (const { fail } of waiting.values()) fail(new Error("Chrome beklenmedik biçimde kapandı"));
      waiting.clear();
    };
    const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
      waiting.set(++next, { done, fail });
      socket.send(JSON.stringify({ id: next, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    return { send, listeners, close: async () => { await send("Browser.close").catch(() => {}); socket.close(); await cleanup(); } };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** Sayfayı açar; yazı tipleri, resimler ve yerleşim oturunca döner. */
async function openPage(chrome, url, { width, height, lang }) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`Sayfada hata: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };
  // İstemcinin sunucudan beklediği veri: gelmeden ölçülmez.
  const pending = new Set();
  const network = ({ sessionId: from, method, params }) => {
    if (from !== sessionId) return;
    if (method === "Network.requestWillBeSent") pending.add(params.requestId);
    if (method === "Network.loadingFinished" || method === "Network.loadingFailed") pending.delete(params.requestId);
  };
  chrome.listeners.add(network);
  await send("Page.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  if (/^https?:/.test(url)) await send("Network.setCookie", { name: "ys-lang", value: lang, url: new URL(url).origin });
  const loaded = new Promise((done) => {
    const listener = (message) => {
      if (message.sessionId !== sessionId || message.method !== "Page.loadEventFired") return;
      chrome.listeners.delete(listener);
      done(true);
    };
    chrome.listeners.add(listener);
  });
  const { errorText } = await send("Page.navigate", { url });
  if (errorText) throw new Error(`Sayfa açılamadı: ${url} (${errorText}). Stüdyo çalışıyor mu? Adresi --app ile ver.`);
  if (!(await within(loaded, LOAD_MS))) throw new Error(`Sayfa ${LOAD_MS / 1000} saniyede yüklenmedi: ${url}`);
  const page = {
    send, evaluate, pending,
    close: () => {
      chrome.listeners.delete(network);
      return chrome.send("Target.closeTarget", { targetId });
    },
  };
  await settle(page);
  return page;
}

/** Yazı tipleri hazır, resimler inmiş, bekleyen istek yok ve yerleşim art arda beş ölçümde aynıysa sayfa durulmuştur; en çok 15 sn beklenir. */
async function settle({ evaluate, pending }) {
  await evaluate("document.fonts.ready.then(() => true)");
  let last = "", same = 0;
  for (const until = Date.now() + 15_000; same < 5 && Date.now() < until; await pause(100)) {
    const now = await evaluate(SIGN);
    same = now === last && now.endsWith(",0") && pending.size === 0 ? same + 1 : 0;
    last = now;
  }
}
// Ekranın altında kalan "lazy" resimler de görüntüye girer; beklemeden indirtilir.
const SIGN = `(() => {
  const images = [...document.images];
  for (const image of images) if (image.loading === "lazy") image.loading = "eager";
  return [document.body.innerHTML.length, document.documentElement.scrollHeight, images.filter((i) => !i.complete).length].join();
})()`;

const boxesOf = (page, selectors) => page.evaluate(`(() => {
  const out = {};
  for (const [name, selector] of ${JSON.stringify(Object.entries(selectors))}) {
    const el = document.querySelector(selector);
    const r = el?.getBoundingClientRect();
    out[name] = r && (r.width || r.height) ? { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } : null;
  }
  return out;
})()`);

/**
 * Art arda iki çekim birebir aynı olana kadar yeniden çeker (en çok 5 kez): Chrome büyük resimleri önce kaba,
 * sonra net çiziyor; çekim sırasında yeni içerik gelip sayfa uzayabiliyor.
 */
async function screenshot(page, width) {
  for (let last = "", tries = 1; ; tries++) {
    const height = await page.evaluate("Math.max(document.documentElement.scrollHeight, innerHeight)");
    const { data } = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    if (data === last || tries === 5) return { data, height };
    last = data;
    await pause(150);
  }
}

/** Uygulamada pencere açmak gibi bir adım gerekiyorsa seçiciye basar. */
async function clickOn(page, selector) {
  const hit = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el?.click(); return Boolean(el); })()`);
  if (hit) await settle(page);
  return hit;
}

/** İki görüntüyü Chrome'un kendisine yan yana dizdirir; farklı parçalar kırmızı, aynı olanlar yeşil çerçeveli. */
async function sideBySide(chrome, title, sides) {
  const total = sides[0].width + 24 + sides[1].width;
  const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const column = ({ label, width, shot, boxes, results }) => `<figure style="width:${width}px"><figcaption>${escape(label)}</figcaption><div style="position:relative;height:${shot.height}px"><img src="data:image/png;base64,${shot.data}">${results.filter((r) => boxes[r.name]).map((r) => {
    const b = boxes[r.name];
    return `<i style="left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;border-color:${r.ok ? "#4fbf7a" : "#f0405a"}"><b style="background:${r.ok ? "#4fbf7a" : "#f0405a"}">${escape(r.name)}</b></i>`;
  }).join("")}</div></figure>`;
  const html = `<!doctype html><meta charset="utf-8"><title>${escape(title)}</title><style>body{margin:0;background:#fff;display:flex;gap:24px;font:600 20px/32px system-ui}figure{margin:0;flex:none}figcaption{padding:8px 16px}img{display:block}i{position:absolute;box-sizing:border-box;border:2px dashed}b{position:absolute;right:0;top:0;font:600 12px/16px system-ui;padding:0 4px;color:#111}</style>${sides.map(column).join("")}`;
  const page = await openPage(chrome, "about:blank", { width: total, height: DEFAULT_HEIGHT, lang: "tr" });
  const { frameTree } = await page.send("Page.getFrameTree");
  await page.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  await page.evaluate("Promise.all([...document.images].map((i) => i.decode()))");
  const shot = await screenshot(page, total);
  await page.close();
  return Buffer.from(shot.data, "base64");
}

const REASONS = { "missing-app": "uygulamada yok", "missing-design": "tasarımda yok" };
const AXES = { x: "sol", y: "üst", width: "genişlik", height: "yükseklik" };
/** Sonucun tek satırı: "✗ arac-rayi: genişlik +12, üst −3". */
export function describeResult(result) {
  if (result.ok) return `✓ ${result.name}`;
  if (result.reason !== "moved") return `✗ ${result.name}: ${REASONS[result.reason]}`;
  return `✗ ${result.name}: ${result.over.map((key) => `${AXES[key]} ${result.delta[key] > 0 ? "+" : "−"}${Math.abs(result.delta[key])}`).join(", ")}`;
}

async function compareScreen(chrome, list, key, opts, outDir) {
  const screen = list.screens[key];
  const wanted = opts.parts?.split(",");
  const unknown = wanted?.find((name) => !screen.parts.some((part) => part.name === name));
  if (unknown) throw new Error(`${key} ekranında böyle bir parça yok: ${unknown}`);
  const parts = wanted ? screen.parts.filter((part) => wanted.includes(part.name)) : screen.parts;
  // Yalnız bazı parçalar istense de yerleri ölçülecek köken parçası da okunur.
  const measured = screen.parts.filter((part) => parts.includes(part) || parts.some((p) => p.relativeTo === part.name));
  const { width } = opts;
  const inDesign = Object.fromEntries(measured.map((part) => [part.name, part.selector]));
  const inApp = Object.fromEntries(measured.map((part) => [part.name, `[data-part="${part.name}"]`]));
  const designUrl = pathToFileURL(join(DESIGN, "html", screen.html)).href;
  // Tasarım sayfası daha geniş olabilir (04 beş paneli yan yana 2080 px'te gösterir).
  const designWidth = screen.designWidth ?? width;
  const side = async (url, selectors, label, viewWidth, click) => {
    const page = await openPage(chrome, url, { width: viewWidth, height: opts.height, lang: opts.lang });
    if (click) await clickOn(page, click);
    const result = { label, width: viewWidth, boxes: await boxesOf(page, selectors), shot: await screenshot(page, viewWidth) };
    await page.close();
    return result;
  };
  const appUrl = opts.self ? designUrl : new URL(opts.path ?? screen.path, opts.app).href;
  const [design, app] = await Promise.all([
    side(designUrl, inDesign, `Tasarım ${key}`, designWidth),
    side(appUrl, opts.self ? inDesign : inApp, opts.self ? `Tasarım ${key} (aynısı)` : `Uygulama ${opts.path ?? screen.path}`, opts.self ? designWidth : width, opts.self ? undefined : screen.click),
  ]);
  const broken = measured.filter((part) => !design.boxes[part.name]).map((part) => part.name);
  if (broken.length) throw new Error(`parcalar.json ${key}: seçici tasarımda bir şey bulmuyor: ${broken.join(", ")}`);
  const results = compareParts(parts, design.boxes, app.boxes, opts.tolerance ?? list.tolerance);
  const file = join(outDir, `${key}${opts.self ? "-kendisi" : ""}-${opts.lang}.png`);
  writeFileSync(file, await sideBySide(chrome, key, [design, app].map((s) => ({ ...s, results }))));
  const bad = results.filter((r) => !r.ok).length;
  return { bad, text: [`${key} · ${screen.name}: ${bad ? `${bad} fark` : "fark yok"} (${results.length} parça)`, ...results.map(describeResult), file].join("\n  ") };
}

async function main(argv) {
  const opts = parseArgs(argv);
  const chrome = await openChrome();
  try {
    if (opts.shot) {
      const file = resolve(opts.out ?? "ekran.png");
      const page = await openPage(chrome, new URL(opts.shot, opts.app).href, opts);
      const { data } = await screenshot(page, opts.width);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(data, "base64"));
      console.log(file);
      return 0;
    }
    const list = JSON.parse(readFileSync(join(DESIGN, "parcalar.json"), "utf8"));
    const outDir = resolve(opts.out ?? join(REPO, ".temp_files", "ui-compare"));
    mkdirSync(outDir, { recursive: true });
    const keys = pickScreens(list, opts.screen);
    let differences = 0;
    for (let i = 0; i < keys.length; i += PARALLEL) {
      const done = await Promise.all(keys.slice(i, i + PARALLEL).map((key) => compareScreen(chrome, list, key, opts, outDir)));
      for (const { bad, text } of done) {
        differences += bad;
        console.log(`\n${text}`);
      }
    }
    return differences ? 1 : 0;
  } finally {
    await chrome.close();
  }
}

if (process.argv[1] && basename(process.argv[1]) === "ui-compare.mjs") {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => {
      console.error(error.message);
      process.exitCode = 2;
    },
  );
}
