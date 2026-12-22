import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FsAssetStore } from "@ys/storage";
import { backupStore, tarEntry } from "../src/backup.ts";

/** Arşiv standart tar'dır: sistemdeki `tar` ile açılıp dosyalar bayt bayt karşılaştırılır. */
describe("backupStore", () => {
  let dir: string;
  let store: FsAssetStore;
  const bytes = (text: string) => new TextEncoder().encode(text);
  const extract = (file: string) => {
    const out = mkdtempSync(join(dir, "out-"));
    execFileSync("tar", ["-xzf", file, "-C", out]);
    return out;
  };
  const listed = (out: string) => readdirSync(out, { recursive: true, encoding: "utf8" }).filter((name) => statSync(join(out, name)).isFile()).sort();

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ys-yedek-"));
    store = new FsAssetStore(join(dir, "assets"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("kayıtları alır; gizli dosyaları, medyayı, kilit ve yarım dosyaları almaz", async () => {
    // Ustar adı 100, öneki 155 baytı geçen yollar PAX kaydıyla yazılır.
    const long = `projects/p1/${"uzun-ad-".repeat(20)}son.json`;
    const prefixed = `projects/${"a".repeat(60)}/${"b".repeat(60)}/state.json`;
    const kept = ["episodes/e1/state.json", "gallery/index.json", "library/characters/mina/character.json", long, prefixed, "projects/p1/project.json", "settings/routing.json"].sort();
    for (const key of kept) await store.put(key, bytes(`içerik ${key}`));
    for (const key of ["settings/secrets.json", "settings/.env", "settings/.env.local", "projects/p1/works/w1/model.glb", "gallery/items/g1.PNG", "projects/p1/lock", "episodes/e1/run.lock.json", "projects/.migrations/phase7.lock", "projects/.links.lock", "settings/a.json.part", "settings/b.tmp", "assets/disarida.json"]) {
      await store.put(key, bytes("x"));
    }
    const result = await backupStore(store, join(dir, "backups"), new Date("2026-12-22T10:20:30.456Z"));
    expect(result).toMatchObject({ file: join(dir, "backups", "2026-12-22T10-20-30-456Z.tar.gz"), files: kept.length, excludedMedia: 2, excludedSecrets: 3 });
    expect(result.bytes).toBe(statSync(result.file).size);
    expect(statSync(result.file).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(dir, "backups"))).toEqual(["2026-12-22T10-20-30-456Z.tar.gz"]);
    const out = extract(result.file);
    expect(listed(out)).toEqual(kept);
    for (const key of kept) expect(readFileSync(join(out, key), "utf8")).toBe(`içerik ${key}`);
    expect(gunzipSync(readFileSync(result.file)).includes("secrets.json")).toBe(false);
  });

  it("listelendikten sonra silinen dosyayı atlar; boş kökte boş arşiv üretir", async () => {
    await store.put("settings/a.json", bytes("{}"));
    await store.put("settings/giden.json", bytes("{}"));
    const get = store.get.bind(store);
    store.get = async (key: string) => (key.endsWith("giden.json") ? null : get(key));
    expect(await backupStore(store, join(dir, "backups"))).toMatchObject({ files: 1 });
    const empty = await backupStore(new FsAssetStore(join(dir, "bos")), join(dir, "bos-yedek"));
    expect(empty.files).toBe(0);
    expect(listed(extract(empty.file))).toEqual([]);
  });

  it("okuma hatasında yarım arşiv bırakmaz", async () => {
    await store.put("settings/a.json", bytes("{}"));
    store.get = async () => {
      throw new Error("okunamadı");
    };
    await expect(backupStore(store, join(dir, "backups"))).rejects.toThrow("okunamadı");
    expect(readdirSync(join(dir, "backups"))).toEqual([]);
  });

  it("tarEntry 512 baytlık bloklar yazar", () => {
    expect(tarEntry("a.json", bytes("x"), 0).length).toBe(1024);
    expect(tarEntry(`x/${"y".repeat(200)}`, new Uint8Array(0), 0).length).toBe(1536);
  });
});
