import { describe, expect, it } from "vitest";
import config from "../../next.config";

type Rule = Awaited<ReturnType<NonNullable<typeof config.redirects>>>[number];

/**
 * Next'in yönlendirme eşlemesinin küçük bir benzeri (plan §9.2): kaynaktaki `:ad` parçaları, `has`/`missing` sorgu
 * koşulları, adlandırılmış yakalama grupları ve gelen sorgunun hedefe eklenmesi. Üretim derlemesinde aynı adresler
 * tarayıcıyla da denenir.
 */
function follow(rules: Rule[], address: string): { status: number; location: string } | undefined {
  const url = new URL(address, "http://studio.test");
  for (const rule of rules) {
    const match = new RegExp(`^${rule.source.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`).exec(url.pathname);
    if (!match) continue;
    const params: Record<string, string> = { ...match.groups };
    const held = (rule.has ?? []).every((condition) => {
      const value = url.searchParams.get((condition as { key: string }).key);
      const found = value === null ? null : new RegExp(`^${(condition as { value?: string }).value ?? ".*"}$`).exec(value);
      Object.assign(params, found?.groups);
      return Boolean(found);
    });
    if (!held || (rule.missing ?? []).some((condition) => url.searchParams.has((condition as { key: string }).key))) continue;
    const target = new URL(rule.destination.replace(/:(\w+)/g, (_, name: string) => params[name]!), "http://studio.test");
    url.searchParams.forEach((value, key) => { if (!target.searchParams.has(key)) target.searchParams.append(key, value); });
    return { status: rule.permanent ? 308 : 307, location: `${target.pathname}${target.search}` };
  }
  return undefined;
}

describe("eski adresler (plan §9.2)", () => {
  it.each([
    ["/create", "/"],
    ["/create/photo", "/?tool=photo"],
    ["/create/video", "/?tool=video"],
    ["/create/video?kind=footage", "/?tool=video&source=footage&kind=footage"],
    ["/create/character?project=p1", "/?tool=character&project=p1"],
    ["/create/game-asset", "/?tool=game-asset"],
    ["/create/model3d", "/?tool=model3d"],
    ["/tools", "/"],
    ["/tools/video?kind=youtube", "/?tool=video&source=youtube&kind=youtube"],
    ["/tools/photo", "/?tool=photo"],
    ["/tools/character", "/?tool=character"],
    ["/tools/game-asset", "/?tool=game-asset"],
    ["/tools/model3d", "/?tool=model3d"],
    ["/tools/model3d/p1/w1", "/projects/p1/works/w1?detail=1"],
    ["/episodes/new", "/?tool=video&source=topic"],
    ["/episodes/new?kind=motion", "/?tool=video&kind=motion"],
    ["/episodes/e1", "/videos/e1"],
    ["/videos", "/library?kind=video"],
    ["/videos?q=kule&series=Bilim&status=error&stylePack=noir", "/library?kind=video&q=kule&series=Bilim&status=error&stylePack=noir"],
    ["/?series=Bilim", "/library?kind=video&series=Bilim"],
    ["/?q=kule", "/library?kind=video&q=kule"],
    ["/projects/p1/videos", "/projects/p1?kind=video"],
    ["/projects/p1/photos", "/projects/p1?kind=photo"],
    ["/projects/p1/characters", "/projects/p1?kind=character"],
    ["/projects/p1/game-assets", "/projects/p1?kind=game-asset"],
    ["/projects/p1/models", "/projects/p1?kind=model3d"],
    ["/projects/p1/library", "/library?project=p1"],
    ["/projects/p1?view=library&characterId=c1", "/library?project=p1&view=library&characterId=c1"],
    ["/projects/projesiz/library", "/library?project=none"],
    ["/projects/projesiz?view=library", "/library?project=none&view=library"],
    ["/settings", "/settings/connections"],
    ["/settings/agents", "/settings/connections"],
    ["/gallery", "/library"],
    ["/models", "/settings/models"],
    ["/pricing", "/settings/pricing"],
    ["/prices", "/settings/pricing"],
    ["/rules", "/settings/rules"],
    ["/lessons", "/settings/lessons"],
    ["/costs", "/settings/costs"],
    ["/dev-tools", "/settings/dev-tools"],
  ])("%s tek adımda ve kalıcı (308) yönlenir: %s", async (from, to) => {
    const rules = await config.redirects!();
    expect(follow(rules, from)).toEqual({ status: 308, location: to });
    expect(follow(rules, to)).toBeUndefined();
  });

  it("Stüdyo ve proje adresleri kendi sorgularıyla yönlenmez", async () => {
    const rules = await config.redirects!();
    for (const address of ["/", "/?tool=video&series=Bilim", "/projects/p1", "/projects/p1?kind=photo", "/library?project=p1", "/videos/e1", "/projects/p1/works/w1"]) {
      expect(follow(rules, address)).toBeUndefined();
    }
  });
});
