import { existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acquireLockForKey, ProjectRepo, queryGallery, workStatus } from "../packages/pipeline/src/light.ts";
import { FsAssetStore } from "../packages/storage/src/index.ts";
import { buildFixture, FIXTURE, FIXTURE_MARKER, fixtureRoot, holdRunning, jpegSize, LINKED } from "./ui-fixture.ts";

let dir: string;
beforeAll(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "ys-ornek-"))); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("fixtureRoot", () => {
  it("gerçek veri olabilecek yere yazmaz", () => {
    expect(() => fixtureRoot(undefined)).toThrow("klasörünü yaz");
    expect(() => fixtureRoot(join(dir, ".data"))).toThrow("gerçek veri");
    expect(() => fixtureRoot(join(dir, ".data", "ic"))).toThrow("gerçek veri");
    const full = join(dir, "dolu");
    mkdirSync(full);
    writeFileSync(join(full, "not.txt"), "x");
    expect(() => fixtureRoot(full)).toThrow("boş değil");
    expect(() => fixtureRoot(join(full, "not.txt"))).toThrow("Klasör değil");
    // Adı masum bir bağ gerçek .data'ya gidiyorsa da durur.
    mkdirSync(join(dir, ".data"));
    symlinkSync(join(dir, ".data"), join(dir, "bag"));
    expect(() => fixtureRoot(join(dir, "bag"))).toThrow("gerçek veri");
    const linked = join(dir, "bagli");
    mkdirSync(linked);
    writeFileSync(join(linked, FIXTURE_MARKER), "");
    symlinkSync(join(dir, ".data"), join(linked, ".data"));
    expect(() => fixtureRoot(linked)).toThrow(".data bir bağ");
    expect(fixtureRoot(join(dir, "yeni"))).toBe(join(dir, "yeni"));
  });
});

describe("jpegSize", () => {
  it("bozuk dosyada durur", () => {
    expect(() => jpegSize(new Uint8Array(20))).toThrow("okunamadı");
  });
});

describe("buildFixture", () => {
  const now = new Date("2026-12-22T09:00:00Z");
  it("kayıtları uygulamanın kendi okuyucularıyla açılır, anahtar dosyaları bağlanmaz", async () => {
    const root = await buildFixture(join(dir, "kok"), now);
    // İkinci çalıştırma aynı klasöre yeniden yazabilir.
    expect(await buildFixture(root, now)).toBe(root);
    for (const name of LINKED) expect(lstatSync(join(root, name)).isSymbolicLink(), name).toBe(true);
    expect([".env", "secrets.json", ".data/secrets.json"].filter((name) => existsSync(join(root, name)))).toEqual([]);

    const store = new FsAssetStore(join(root, ".data", "assets"));
    const repo = new ProjectRepo(store);
    expect((await repo.list()).map((project) => project.id).sort()).toEqual(Object.values(FIXTURE.projects).sort());
    const works = (await Promise.all(Object.values(FIXTURE.projects).map((id) => repo.listWorks(id)))).flat();
    expect(works.map((work) => work.id).sort()).toEqual(Object.values(FIXTURE.works).sort());

    const { items } = await queryGallery(store, { limit: 100 });
    expect(items.map((item) => item.id).sort()).toEqual(Object.values(FIXTURE.items).flat().sort());
    for (const item of items) expect(existsSync(join(root, ".data", "assets", item.key)), item.id).toBe(true);

    const galata = () => repo.getWork(FIXTURE.projects.evliya, FIXTURE.works.galata);
    expect(workStatus((await galata())!).status).toBe("stalled");
    // Tutulunca kilit başkasına verilmez ve canlılık kaydı tazelenir; bırakınca kilit açılır.
    const lock = () => acquireLockForKey(store, "deneme", `projects/${FIXTURE.projects.evliya}/works/${FIXTURE.works.galata}/lock`);
    const release = await holdRunning(root);
    expect(workStatus((await galata())!, { locked: true }).status).toBe("running");
    await expect(lock()).rejects.toThrow();
    await release();
    await (await lock())();
    expect(JSON.parse(readFileSync(join(root, ".data/assets/projects", FIXTURE.projects.evliya, "project.json"), "utf8"))).toMatchObject({ createdAt: "2026-12-20T09:00:00.000Z" });
  });
});
