import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Yalnız node modülleri: yarış testi bu dosyayı ayrı süreçlerde doğrudan çalıştırır.

/** Makinedeki render kilidi; yol modül yüklenirken alınır (render sırasında TEMP yönlendirilir). */
const RENDER_LOCK = process.env.YS_RENDER_LOCK ?? join(tmpdir(), "ys-render.lock");
const LOCK_POLL_MS = 5000;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Makinede aynı anda tek Remotion işi (render ya da kare çıkarma). İki bölüm aynı anda render'a girince yeni başlayan
 * süreç ilk saniyelerde düşüyordu ("write EOF" ya da sessizce; 30 Eki): iki Remotion aynı webpack önbelleğini, port
 * aralığını ve 8'er Chrome sekmesini paylaşıyor. Kilidin sahibi ölmüşse kilit bayattır.
 */
export async function withRenderLock<R>(fn: () => Promise<R>, onWait?: (holderPid: number) => void): Promise<R> {
  const token = (await acquireRenderLock(onWait, false))!;
  try {
    return await fn();
  } finally {
    await releaseRenderLock(token);
  }
}

/**
 * Makine boşsa kilidi alıp çalıştırır; başka bir süreç render ediyorsa beklemeden undefined döner. Yardımcı işler için
 * (3D figür önizlemesi): uzun bir bölüm render'ının bitmesini beklemek konsept aşamasını yarım saat durdururdu.
 */
export async function ifRenderFree<R>(fn: () => Promise<R>): Promise<R | undefined> {
  const token = await acquireRenderLock(undefined, true);
  if (!token) return undefined;
  try {
    return await fn();
  } finally {
    await releaseRenderLock(token);
  }
}

/** Kilidi alır ve sahiplik belirtecini döner; `skipIfBusy` iken canlı bir sahip varsa undefined. */
async function acquireRenderLock(onWait: ((holderPid: number) => void) | undefined, skipIfBusy: boolean): Promise<string | undefined> {
  const token = `${process.pid}:${randomUUID()}`;
  let waiting = false;
  let empty = 0;
  for (;;) {
    // Boş dosya: sahibi yazamamış olabilir; kısa beklenir, uzun süre boş kaldıysa sahibi yazamadan öldü.
    const holder = claim(token, empty >= 50);
    if (holder === undefined) return token;
    empty = holder ? 0 : empty + 1;
    if (holder && skipIfBusy) return undefined;
    if (!waiting && holder) onWait?.(holder);
    waiting ||= Boolean(holder);
    await new Promise((r) => setTimeout(r, holder ? LOCK_POLL_MS : 200));
  }
}

/**
 * Kilidi yazar (undefined) ya da sahibinin pid'ini döner (0: boş dosya). Ölü sahibi okumak, silmek ve yenisini yazmak
 * tek SQLite işleminde (storage/atomic.ts'teki gibi): yoksa iki kurtarıcı aynı ölü kaydı okuyup biri ötekinin yeni
 * kilidini siliyordu. Veritabanına veri yazılmaz; kilit dosyasının biçimi eskisiyle aynıdır.
 */
function claim(token: string, staleEmpty: boolean): number | undefined {
  statSync(dirname(RENDER_LOCK)); // klasör yoksa SQLite'ın genel hatası yerine ENOENT
  const db = new DatabaseSync(`${RENDER_LOCK}.sqlite`, { timeout: 5000 });
  try {
    db.exec("BEGIN IMMEDIATE");
    for (;;) {
      try {
        writeFileSync(RENDER_LOCK, token, { flag: "wx" });
        return undefined;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      let text = "";
      try {
        text = readFileSync(RENDER_LOCK, "utf8");
      } catch {
        // Sahibi arada bıraktı: boş sayılır.
      }
      const holder = Number(text.split(":")[0]) || 0;
      if (holder ? alive(holder) : !staleEmpty) return holder;
      staleEmpty = false;
      rmSync(RENDER_LOCK, { force: true });
    }
  } finally {
    // Kapatmak açık işlemi geri alır.
    db.close();
  }
}

async function releaseRenderLock(token: string): Promise<void> {
  if ((await readFile(RENDER_LOCK, "utf8").catch(() => "")) === token) await rm(RENDER_LOCK, { force: true });
}
