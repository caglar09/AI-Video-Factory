// Bağlantılar ekranının saf yarısı (F26): satır üretimi, uyarı kuralları, alan listesi, bugünkü denemelerden durum.
import { CONFIG_KEYS, SECRET_KEYS } from "@ys/core/config";
import { CODEX_BACKEND } from "@ys/core/models";
import type { AttemptRecord } from "@ys/pipeline/light";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  afterProbe, COMPUTER_FIELDS, configUpdate, EMPTY_DRAFT, forgetError, isConfigured, kindOfRow, probeOf, SERVICE_FIELDS, serviceRowId, serviceRows, serviceWarnings,
  type HealthMap, type ServiceHealth,
} from "../../src/lib/connections.ts";
import { agy, openAi, snapshot, withOpenAi } from "../connection-fixtures.ts";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ items: [] as { id: string; at: string; projectId?: string }[], logs: {} as Record<string, unknown>, asked: [] as string[], scanFails: false }));
vi.mock("../../src/lib/jobs-hub", () => ({ scanJobsCached: async () => { if (fake.scanFails) throw new Error("tarama bitmedi"); return { items: fake.items }; } }));
vi.mock("../../src/lib/server", () => ({ store: () => ({}) }));
vi.mock("@ys/pipeline/light", async (load) => ({
  ...(await load<object>()),
  jobLog: async (_store: unknown, id: string, projectId?: string) => {
    fake.asked.push(`${projectId ?? ""}/${id}`);
    const log = fake.logs[id];
    if (log instanceof Error) throw log;
    return log ?? null;
  },
}));
const { healthOf, isReferenceLimit, todaysHealth } = await import("../../src/lib/connection-health.ts");

afterEach(() => { Object.assign(fake, { items: [], logs: {}, asked: [], scanFails: false }); });

const T = (hour: number) => `2026-12-23T${String(hour).padStart(2, "0")}:00:00.000Z`;
const failed = (kind: NonNullable<ServiceHealth["error"]>["kind"], at = T(9)): ServiceHealth => ({ error: { at, kind, sentence: "x" } });

describe("serviceRowId", () => {
  it.each([
    ["claude", "claude"], ["claude:claude-opus", "claude"], ["fal:flux-dev", "fal"], ["fal", "fal"], ["gemini:tts", "gemini"], ["elevenlabs:stt", "elevenlabs"],
    ["openai:omni", "openai:omni"], ["openai:omni:seedream", "openai:omni"], ["openai-i2i:omni:seedream:1", "openai:omni"], ["omniroute-i2i:x", "omniroute"],
    ["cli-image:codex", "codex"], ["acp:codex", "codex"], ["acp:agy", "acp:agy"], ["local:say", "say"], ["local:whisper", "whisper"], ["comfy:t2i", "comfy"], ["comfyui", "comfy"],
  ])("%s → %s", (id, row) => expect(serviceRowId(id)).toBe(row));
  it.each(["", "openai", "openai:", "acp", "local:x", "constructor", "bilinmeyen:x"])("tanınmayan %j", (id) => expect(serviceRowId(id)).toBeUndefined());
});

describe("serviceRows", () => {
  it("boş kurulumda yalnız Claude; adresle gelinen yerleşik servis de listeye girer", () => {
    expect(serviceRows(snapshot(), [])).toEqual([{ id: "claude", kind: "claude", billing: "subscription", state: "ready" }]);
    const rows = serviceRows(snapshot(), [], {}, "fal");
    expect(rows.map((row) => row.id)).toEqual(["claude", "fal"]);
    expect(rows[1]).toMatchObject({ billing: "paid", state: "missing" });
    // Silinmiş bir servis ya da program zorla gösterilmez.
    expect(serviceRows(snapshot(), [], {}, "openai:gitti")).toHaveLength(1);
  });

  it("ayar kartları, OpenAI uyumlu servisler ve programlar tek biçimde ve sırada", () => {
    const on = { configured: true, source: "panel" } as const;
    const config = withOpenAi([openAi(), openAi({ id: "kapali", label: "", enabled: false, capabilities: { tts: true }, billing: { kind: "free" } })], {
      effectiveValues: { YS_IMAGE_CLI: "codex", YS_TTS_LOCAL: "say", COMFYUI_URL: "http://127.0.0.1:8188", YS_WHISPER: "/w" },
      secrets: { GEMINI_API_KEY: on, FAL_KEY: on, ELEVENLABS_API_KEY: on, VOYSLITY_API_KEY: { configured: false, source: "none" }, ANTHROPIC_API_KEY: on, OMNIROUTE_KEY: { configured: false, source: "none" } },
      catalog: { skipped: [], providers: ["cli-image:codex", "gemini:tts", "fal:flux", "elevenlabs:tts", "local:say"].map((id) => ({ id, local: false, billing: "paid" as const, capabilities: [] })) },
    });
    const rows = serviceRows(config, [agy, { ...CODEX_BACKEND, models: [{ id: "g", name: "G" }] }]);
    expect(rows.map((row) => [row.id, row.billing, row.state])).toEqual([
      ["claude", "paid", "ready"], ["openai:omni", "unknown", "ready"], ["openai:kapali", "free", "off"], ["codex", "subscription", "ready"],
      ["gemini", "paid", "ready"], ["fal", "paid", "ready"], ["elevenlabs", "paid", "ready"], ["say", "free", "ready"], ["whisper", "free", "missing"],
      ["comfy", "free", "missing"], ["acp:agy", "subscription", "ready"],
    ]);
    expect(rows[1]).toMatchObject({ ref: "omni", name: "OmniRoute", caps: ["image", "video", "text"] });
    expect(rows[2]).toMatchObject({ name: "kapali", caps: ["voice"] });
    expect(rows[3]!.caps).toEqual(["text", "image"]);
    expect(rows.at(-1)).toMatchObject({ ref: "agy", name: agy.label, caps: ["text"] });
  });

  it("eski OmniRoute ayarı yalnız yeni bir servis aynı adresi karşılamıyorsa görünür", () => {
    const values = { OMNIROUTE_URL: "http://localhost:20128" };
    expect(isConfigured("omniroute", snapshot({ effectiveValues: values }), [])).toBe(true);
    expect(isConfigured("omniroute", withOpenAi([openAi()], { effectiveValues: values }), [])).toBe(false);
    expect(serviceRows(snapshot({ effectiveValues: values }), [])[1]).toMatchObject({ id: "omniroute", billing: "unknown", state: "missing" });
  });

  it("Codex yalnız yazı için eklenmişse de satırdır; hazır olması modellerine bağlı", () => {
    const [, codex] = serviceRows(snapshot(), [CODEX_BACKEND]);
    expect(codex).toMatchObject({ id: "codex", caps: ["text"], state: "missing" });
    expect(serviceRows(snapshot(), [{ ...CODEX_BACKEND, models: [{ id: "g", name: "G" }] }])[1]!.state).toBe("ready");
  });

  it("durum bugünkü son sonuca bakar", () => {
    const state = (health: ServiceHealth) => serviceRows(withOpenAi([openAi()]), [], { "openai:omni": health })[1]!.state;
    expect(state({ ok: T(9) })).toBe("works");
    expect(state(failed("other"))).toBe("error");
    expect(state({ ...failed("other"), ok: T(8) })).toBe("error");
    expect(state({ ...failed("other"), ok: T(10) })).toBe("works");
    // Örnek resim reddi servisin çalışmadığı anlamına gelmez (17'de OmniRoute "Çalışıyor" yazar).
    expect(state({ ok: T(8), refs: T(9) })).toBe("works");
    expect(serviceRows(withOpenAi([openAi({ billing: { kind: "paid" } })]), [])[1]!.state).toBe("missing");
    expect(serviceRows(withOpenAi([openAi({ capabilities: {} })]), [])[1]!.state).toBe("missing");
  });
});

describe("serviceWarnings", () => {
  const kinds = (config: Parameters<typeof serviceRows>[0], health: HealthMap = {}, acp = [agy]) => serviceWarnings(config, serviceRows(config, acp, health), health).map((w) => w.id);

  it("örnek resim sınırı: yalnız reddedildiyse, örnek resim açıksa ve sınır 1 değilse", () => {
    const refs = { "openai:omni": { refs: T(9) } };
    expect(kinds(withOpenAi([openAi()]), refs)).toEqual(["refs:openai:omni"]);
    expect(kinds(withOpenAi([openAi()]))).toEqual([]);
    expect(kinds(withOpenAi([openAi({ capabilities: { t2i: true, i2i: true, i2iMaxRefs: 1 } })]), refs)).toEqual([]);
    expect(kinds(withOpenAi([openAi({ capabilities: { t2i: true } })]), refs)).toEqual([]);
  });

  it("anahtar reddi anahtara, programda yeniden girişe götürür", () => {
    const key = failed("key");
    expect(kinds(withOpenAi([openAi()]), { "openai:omni": key, claude: key, "acp:agy": key })).toEqual(["session:claude", "key:openai:omni", "session:acp:agy"]);
    const paidClaude = snapshot({ secrets: { ...snapshot().secrets, ANTHROPIC_API_KEY: { configured: true, source: "panel" } } });
    expect(kinds(paidClaude, { claude: key })).toEqual(["key:claude"]);
    expect(kinds(withOpenAi([openAi()]), { "openai:omni": { ...key, ok: T(11) } })).toEqual([]);
  });

  it("bağlanamama adresi olan serviste adrese, ötekilerde yeniden denemeye götürür; kota ve öteki hatalar uyarı olmaz", () => {
    const net = failed("network");
    const config = withOpenAi([openAi()], { secrets: { ...snapshot().secrets, FAL_KEY: { configured: true, source: "panel" } } });
    expect(kinds(config, { "openai:omni": net, fal: net, claude: net })).toEqual(["network:claude", "address:openai:omni", "network:fal"]);
    expect(kinds(config, { "openai:omni": failed("quota"), fal: failed("other") })).toEqual([]);
  });

  it("yazılmamış fiyat, eski OmniRoute ayarı ve dışarı açık Stüdyo", () => {
    expect(kinds(withOpenAi([openAi({ billing: { kind: "paid" } })]))).toEqual(["price:openai:omni"]);
    expect(kinds(withOpenAi([openAi({ billing: { kind: "paid" }, enabled: false })]))).toEqual([]);
    const old = snapshot({ effectiveValues: { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img" }, flags: { ...snapshot().flags, studioHostsConfigured: true } });
    expect(kinds(old)).toEqual(["hosts:", "migrate:omniroute"]);
  });
});

describe("alan listesi", () => {
  it("her ayar ve anahtar alanı tam bir yerdedir: servis penceresi ya da Bu bilgisayar", () => {
    const fields = [...Object.values(SERVICE_FIELDS).flatMap(({ main, more }) => [...main, ...more]), ...COMPUTER_FIELDS].map((field) => field.key);
    expect([...fields].sort()).toEqual([...CONFIG_KEYS, ...SECRET_KEYS].sort());
  });

  it("kayıt yalnız değişenleri taşır; boş anahtar kutusu kayıtlı anahtarı silmez", () => {
    expect(configUpdate(EMPTY_DRAFT)).toBeUndefined();
    expect(configUpdate({ values: {}, programs: {}, secrets: { FAL_KEY: "  " } })).toBeUndefined();
    expect(configUpdate({ values: { YS_SAY_RATE: null }, programs: { YS_MANIM: "m-0" }, secrets: { FAL_KEY: null, GEMINI_API_KEY: "k" } })).toEqual({
      values: { YS_SAY_RATE: null }, execCandidateIds: { YS_MANIM: "m-0" }, secrets: { FAL_KEY: null, GEMINI_API_KEY: "k" },
    });
  });
});

describe("deneme", () => {
  it("satırın denemesi hep ücretsiz uçtur", () => {
    expect(probeOf("openai:omni")).toEqual({ type: "openai", instanceId: "omni" });
    expect(probeOf("acp:agy")).toEqual({ type: "acp", id: "agy" });
    expect(["claude", "codex", "comfy", "omniroute"].map(probeOf)).toEqual(["anthropic", "codex", "comfyui", "omniroute"].map((target) => ({ type: "target", target })));
    expect([kindOfRow("openai:omni"), kindOfRow("fal")]).toEqual(["openai", "fal"]);
  });

  it("başarılı deneme yalnız gösterdiği şeyi düzeltir", () => {
    expect(afterProbe("fal", undefined, T(12))).toEqual({ ok: T(12) });
    expect(afterProbe("openai", failed("network"), T(12)).ok).toBe(T(12));
    expect(afterProbe("gemini", failed("key"), T(12)).ok).toBe(T(12));
    expect(afterProbe("openai", failed("key"), T(12)).ok).toBeUndefined();
    expect(afterProbe("claude", failed("quota"), T(12)).ok).toBeUndefined();
    expect(forgetError({ ...failed("key"), ok: T(8) })).toEqual({ ok: T(8) });
    expect(forgetError(undefined)).toEqual({});
  });
});

let n = 0;
const attempt = (over: Partial<AttemptRecord>): AttemptRecord => ({ id: String(++n), at: T(9), durationMs: 1, stage: "image", outcome: "failed", ...over });

describe("healthOf", () => {
  const config = withOpenAi([openAi()]);

  it("servis başına son başarı ve son hata; cümle seçili dilde ve servisin adıyla", () => {
    const attempts = [
      attempt({ at: T(10), providerId: "openai:omni:x", httpStatus: 401 }), attempt({ at: T(8), providerId: "openai:omni:x", outcome: "ok" }),
      attempt({ providerId: "claude", httpStatus: 429 }), attempt({ providerId: "fal:flux", code: "ECONNREFUSED" }), attempt({ providerId: "acp:agy", httpStatus: 503 }),
      attempt({ providerId: undefined }), attempt({ providerId: "bilinmeyen" }),
    ];
    const tr = healthOf(attempts, config, "tr");
    expect(tr["openai:omni"]).toEqual({ ok: T(8), error: { at: T(10), kind: "key", sentence: "OmniRoute anahtarı kabul etmedi" } });
    expect(Object.fromEntries(Object.entries(tr).map(([id, own]) => [id, own.error!.kind]))).toEqual({ "openai:omni": "key", claude: "quota", fal: "network", "acp:agy": "other" });
    expect(healthOf(attempts, config, "en")["openai:omni"]!.error!.sentence).toBe("OmniRoute rejected the key");
  });

  it("tarif reddi ve kendi sınırlarımız servisin hatası değildir; örnek resim reddi ayrı yazılır", () => {
    expect(healthOf([attempt({ providerId: "fal:x", code: "content_rejected" }), attempt({ providerId: "fal:x", outcome: "budget" })], config, "tr").fal).toEqual({});
    expect(healthOf([attempt({ providerId: "openai-i2i:omni:s", capability: "i2i_multiref", httpStatus: 400, message: "Too many reference images" })], config, "tr")["openai:omni"]).toEqual({ refs: T(9) });
  });

  it("örnek resim sınırını koddan, 413'ten ve servisin sözünden tanır", () => {
    const i2i = { capability: "i2i_multiref" } as const;
    expect(isReferenceLimit(attempt({ code: "reference_limit" }))).toBe(true);
    expect(isReferenceLimit(attempt({ ...i2i, httpStatus: 413 }))).toBe(true);
    expect(isReferenceLimit(attempt({ ...i2i, httpStatus: 422, raw: "image: at most 1 allowed" }))).toBe(true);
    expect(isReferenceLimit(attempt({ ...i2i, httpStatus: 400, message: "bad prompt" }))).toBe(false);
    expect(isReferenceLimit(attempt({ ...i2i, httpStatus: 500, message: "too many images" }))).toBe(false);
    expect(isReferenceLimit(attempt({ capability: "t2i", httpStatus: 413 }))).toBe(false);
  });
});

describe("todaysHealth", () => {
  const now = new Date(2026, 11, 23, 15);
  const at = (hour: number, day = 23) => new Date(2026, 11, day, hour).toISOString();

  it("yalnız bugünkü işlere ve denemelere bakar; okunamayan iş ötekileri düşürmez", async () => {
    fake.items = [{ id: "dun", at: at(10, 22) }, { id: "a", at: at(9), projectId: "p" }, { id: "bozuk", at: at(10) }, { id: "bos", at: at(11) }];
    fake.logs = {
      a: { attempts: [attempt({ at: at(8), providerId: "fal:x", outcome: "ok" }), attempt({ at: at(23, 22), providerId: "claude", httpStatus: 500 })] },
      bozuk: new Error("okunamadı"),
    };
    expect(await todaysHealth(snapshot(), "tr", now)).toEqual({ fal: { ok: at(8) } });
    expect(fake.asked.sort()).toEqual(["/bos", "/bozuk", "p/a"]);
  });

  it("en çok 40 işe bakar; tarama olmazsa ekran durumsuz açılır", async () => {
    fake.items = Array.from({ length: 50 }, (_, i) => ({ id: `i${i}`, at: at(1) }));
    await todaysHealth(snapshot(), "tr", now);
    expect(fake.asked).toHaveLength(40);
    fake.scanFails = true;
    expect(await todaysHealth(snapshot(), "tr")).toEqual({});
  });
});
