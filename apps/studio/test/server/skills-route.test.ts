import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const r = tempRoot();
  process.env.YS_ROOT = r;
  return r;
});

const route = await import("../../src/app/skills/[...path]/route.ts");
const get = (path: string[]) => route.GET(new Request("http://localhost:3100/skills/" + path.join("/")), { params: Promise.resolve({ path }) });

describe("/skills", () => {
  it("bilinen skill dosyalarını markdown olarak sunar", async () => {
    mkdirSync(join(root, "skills", "ai-video-factory"), { recursive: true });
    writeFileSync(join(root, "skills", "ai-video-factory", "SKILL.md"), "# skill");
    writeFileSync(join(root, "skills", "ALL-IN-ONE.md"), "# all");
    const res = await get(["ai-video-factory", "SKILL.md"]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    expect(await res.text()).toBe("# skill");
    expect(await (await get(["ALL-IN-ONE.md"])).text()).toBe("# all");
  });

  it("izinli olmayan yola ve olmayan dosyaya 404 verir", async () => {
    expect((await get(["..", "package.json"])).status).toBe(404);
    expect((await get(["ai-video-factory", "..", "x.md"])).status).toBe(404);
    expect((await get(["yok", "SKILL.md"])).status).toBe(404);
  });

  it("okuma hatasını (ENOENT dışı) yukarı atar", async () => {
    mkdirSync(join(root, "skills", "bozuk", "SKILL.md"), { recursive: true });
    await expect(get(["bozuk", "SKILL.md"])).rejects.toThrow();
  });
});
