import { describe, expect, it } from "vitest";
import { nextStep, type NextStepData } from "../../src/lib/next-step.ts";

const now = Date.parse("2026-12-23T00:00:00Z");
const base: NextStepData = { projectId: "p1", pending: false, works: 0, characters: [], videos: [], photos: [] };
const character = { id: "mira", name: "Mira", incomplete: true };
const video = { id: "v1", finishedAt: "2026-12-22T00:00:00Z", hasShort: false, series: "History" };
describe("nextStep", () => {
  it("suppresses suggestions for waiting or failed work", () => expect(nextStep({ ...base, pending: true }, now)).toBeUndefined());
  it("proposes the first video for an empty project", () => expect(nextStep(base, now)).toEqual({ kind: "first", href: "/?tool=video&project=p1" }));
  it("counts an unused photo as something the project already made", () => expect(nextStep({ ...base, photos: [{ id: "photo", used: false }] }, now)?.kind).toBe("photo"));
  it("uses a character before offering an unrelated video", () => expect(nextStep({ ...base, characters: [character] }, now)).toEqual({ kind: "character", name: "Mira", href: "/?tool=video&project=p1&characterId=mira" }));
  it("prefers a short, then a recent series, then an unused photo, then incomplete views", () => {
    const data = { ...base, works: 2, characters: [character], videos: [video], photos: [{ id: "photo", used: false }] };
    expect(nextStep(data, now)).toEqual({ kind: "short", href: "/videos/v1/done" });
    data.videos[0] = { ...video, hasShort: true };
    expect(nextStep(data, now)).toEqual({ kind: "series", href: "/?tool=video&project=p1&series=History" });
    data.videos[0] = { ...video, hasShort: true, finishedAt: "2026-01-01T00:00:00Z" };
    expect(nextStep(data, now)).toEqual({ kind: "photo", href: "/?tool=video&project=p1&ref=photo" });
    data.photos[0]!.used = true;
    expect(nextStep(data, now)).toEqual({ kind: "views", name: "Mira", href: "/characters/mira/build" });
    data.characters = [];
    expect(nextStep(data, now)).toBeUndefined();
  });
  it("does not treat future videos as recent or unfinished ones as short candidates", () => {
    expect(nextStep({ ...base, works: 1, videos: [{ ...video, finishedAt: "2026-12-24T00:00:00Z", hasShort: true }, { ...video, finishedAt: undefined }] }, now)).toBeUndefined();
  });
});
