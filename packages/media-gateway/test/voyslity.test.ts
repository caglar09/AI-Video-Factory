import { describe, expect, it } from "vitest";
import { trText, type Text } from "@ys/core";
import {
  ContentRejectedError,
  createProvidersFromEnv,
  InMemoryLedger,
  MediaGateway,
  probeProvider,
  rankProviders,
  SubmittedJobError,
  UnknownResultError,
  VOYSLITY_MODELS,
  VoysLityError,
  VoysLityTtsAdapter,
  voyslityUsdPer1k,
  withUnknownRetry,
  type GenerationRequest,
  type ProviderAdapter,
  type VoysLityTiming,
} from "../src/index.ts";
import { MemStore } from "../../pipeline/test/pipeline-harness.ts";

const URL_ = "https://api.voyslity.com/api.php";
const KEY = "VL-GIZLI-ANAHTAR";
const NARRATION = "Gizli anlatım cümlesi.";

type Step = Response | Error | "hang" | ((signal: AbortSignal) => Promise<Response>);

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  redirect?: string;
  body?: Record<string, unknown>;
}

/** Sıradaki adımı döndürür; son adım tekrarlanır. */
function fakeFetch(...steps: Step[]) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: init?.headers as Record<string, string>,
      redirect: init?.redirect,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const step = steps[Math.min(calls.length, steps.length) - 1]!;
    if (step instanceof Error) throw step;
    if (typeof step === "function") return step(init!.signal!);
    if (step === "hang") {
      return new Promise<Response>((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true }));
    }
    return step.clone();
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const accepted = (job = "job-1") => reply({ status: "processing", job_id: job, char_count: 5 }, 202);
const AUDIO = Buffer.from([1, 2, 3]).toString("base64");
const done = (extra: Record<string, unknown> = {}) => reply({ status: "success", data: { audio_base64: AUDIO, download_url: "https://voyslity.com/x.mp3", ...extra } });
const processing = (late = false) => reply({ status: "processing", job_id: "job-1", elapsed: 3, late });
const failed = (message: unknown, status = 200) => reply({ status: "error", message }, status);

const FAST: VoysLityTiming = { intervalMs: 1, timeoutMs: 40, busyMs: 1, attempts: 3 };
const adapter = (timing: VoysLityTiming = FAST) => new VoysLityTtsAdapter(KEY, "eleven_v4", 0.068, timing);
const request: GenerationRequest = { capability: "tts", quality: "standard", text: NARRATION, voiceId: "ses-1", language: "pt-BR" };

const message = (error: unknown) => trText((error as { text: Text }).text);
const caught = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => Promise.reject(new Error("hata bekleniyordu")),
    (e: unknown) => e,
  );
  // Anahtar ve servisin geri yazdığı metin hiçbir iletiye girmez.
  const shown = `${message(error)} ${(error as Error).message} ${JSON.stringify(error)}`;
  expect(shown).not.toContain(KEY);
  expect(shown).not.toContain(NARRATION);
  return error as Error & { jobId?: string; status?: number; code?: string; cause?: unknown };
};

describe("VoysLity adaptörü", () => {
  it("başlatır, sorar ve sesi döndürür; indirme adresine gidilmez", async () => {
    const { fetch, calls } = fakeFetch(accepted(), processing(), done({ remaining_credits: 90 }));
    const progress: string[] = [];
    const res = await adapter().generate(request, { fetch, onProgress: (m) => progress.push(m) });
    expect(res).toEqual({ files: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/mpeg" }], providerMeta: { requestId: "job-1" } });
    expect(calls.map((c) => [c.method, c.url])).toEqual([["POST", URL_], ["GET", `${URL_}?action=status&job_id=job-1`], ["GET", `${URL_}?action=status&job_id=job-1`]]);
    expect(calls[0]!.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${KEY}` });
    expect(calls[0]!.redirect).toBe("error");
    expect(calls[0]!.body).toEqual({ text: NARRATION, voice_id: "ses-1", model_id: "eleven_v4", language_code: "pt", async: true });
    expect(progress).toEqual(["iş kabul edildi: job-1", "kalan kredi: 90"]);
  });

  it("dil ve ilerleme dinleyicisi yoksa da çalışır; durdurma sinyali isteklere bağlanır", async () => {
    const { fetch, calls } = fakeFetch(accepted(), done());
    const { language: _language, ...plain } = request;
    await new VoysLityTtsAdapter(KEY, "eleven_v3").resume("job-1", { fetch: fakeFetch(done()).fetch });
    await adapter().generate(plain, { fetch, signal: new AbortController().signal });
    expect(calls[0]!.body).not.toHaveProperty("language_code");
  });

  it("kimliği, kalitesi ve fiyatı modele göre; doğrulanmamıştır", () => {
    const all = VOYSLITY_MODELS.map((model) => new VoysLityTtsAdapter(KEY, model));
    expect(all.map((a) => a.id)).toEqual(VOYSLITY_MODELS.map((model) => `voyslity:${model}`));
    expect(all.every((a) => a.qualityPrior < 0.9 && a.qualityPrior >= 0.75 && !a.verified && !a.local && a.limits.requiresVoiceId)).toBe(true);
    expect(all.every((a) => a.capabilities.join() === "tts")).toBe(true);
    expect(all[0]!.price).toEqual({ unit: "per_1k_chars", usd: 0.068 });
    expect([undefined, "", "0", "-1", "abc", "0,05", " 0.04 "].map(voyslityUsdPer1k)).toEqual([0.068, 0.068, 0.068, 0.068, 0.068, 0.05, 0.04]);
  });

  it("ses, metin ya da uzunluk uygun değilse istek atmaz ve metni kesmez", async () => {
    const { fetch, calls } = fakeFetch(accepted(), done());
    for (const bad of [{ ...request, voiceId: undefined }, { ...request, text: undefined }, { ...request, text: "  " }]) {
      expect(message(await caught(adapter().generate(bad, { fetch })))).toContain("voiceId ve text gerekli");
    }
    expect(message(await caught(adapter().generate({ ...request, text: "a".repeat(5001) }, { fetch })))).toContain("en çok 5000 karakter okur; bu metin 5001");
    expect(calls).toHaveLength(0);
    await adapter().generate({ ...request, text: "a".repeat(5000) }, { fetch });
    expect((calls[0]!.body!.text as string).length).toBe(5000);
  });

  it("429'da kredi alınmadığı için yeniden gönderir: Retry-After'a uyar, yoksa bekleme uzar", async () => {
    const { fetch, calls } = fakeFetch(reply("{}", 429, { "retry-after": "0" }), reply("{}", 429), accepted(), done());
    await adapter().generate(request, { fetch });
    expect(calls.map((c) => c.method)).toEqual(["POST", "POST", "POST", "GET"]);
  });

  it("429 sürerse bırakır; sıradan hatadır", async () => {
    const { fetch, calls } = fakeFetch(reply("{}", 429, { "retry-after": "0" }));
    const error = await caught(adapter().generate(request, { fetch }));
    expect(error).not.toBeInstanceOf(SubmittedJobError);
    expect(error.status).toBe(429);
    expect(calls).toHaveLength(3);
  });

  it("429 beklerken durdurulursa gönderilmiş iş sayılmaz", async () => {
    const stop = new AbortController();
    const { fetch } = fakeFetch(async () => {
      setTimeout(() => stop.abort(new Error("durduruldu")), 5);
      return reply("{}", 429);
    });
    // Varsayılan bekleme (6 sn) ve deneme sayısı.
    await expect(new VoysLityTtsAdapter(KEY, "eleven_v4").generate(request, { fetch, signal: stop.signal })).rejects.toThrow("durduruldu");
  });

  it("gönderimden önce durdurulduysa istek atmaz", async () => {
    const { fetch, calls } = fakeFetch(accepted());
    await expect(adapter().generate(request, { fetch, signal: AbortSignal.abort(new Error("durduruldu")) })).rejects.toThrow("durduruldu");
    expect(calls).toHaveLength(0);
  });

  it("açık retler sıradan hatadır ve tekrarlanmaz; servisin gövdesi iletiye girmez", async () => {
    for (const [status, text] of [[400, "istek kabul edilmedi"], [401, "anahtar eksik"], [403, "kredi yetersiz"], [404, "iş bulunamadı"], [413, "istek kabul edilmedi"], [503, "boş kaynak yok"]] as const) {
      const { fetch, calls } = fakeFetch(reply({ status: "error", message: `${NARRATION} ${KEY}` }, status));
      const error = await caught(adapter().generate(request, { fetch }));
      expect(error).toBeInstanceOf(VoysLityError);
      expect(error.status).toBe(status);
      expect(message(error)).toContain(text);
      expect(message(error)).toContain(`HTTP ${status}`);
      expect(calls).toHaveLength(1);
    }
  });

  it("belirsiz yanıtlı gönderim asla tekrarlanmaz: 5xx, zaman aşımı, kopan bağlantı, anlaşılmayan yanıt", async () => {
    const cases: [Step, string, string?][] = [
      [reply("<html>", 502), "sunucu hatası (HTTP 502)"],
      [reply("{}", 504), "HTTP 504"],
      [reply("{}", 500), "HTTP 500"],
      [reply("{}", 408), "HTTP 408"],
      [reply("bozuk", 202), "yanıt anlaşılamadı"],
      [reply("null", 200), "yanıt anlaşılamadı"],
      [reply({ status: "processing" }, 202), "yanıt anlaşılamadı"],
      [reply({ status: "processing", job_id: "a b?c" }, 202), "yanıt anlaşılamadı"],
      [Object.assign(new TypeError(`fetch failed ${KEY}`), { cause: { code: "ECONNRESET" } }), "bağlantı kurulamadı", "ECONNRESET"],
      [Object.assign(new Error("x"), { code: "EPIPE" }), "bağlantı kurulamadı", "EPIPE"],
      [new Error(`x ${NARRATION}`), "bağlantı kurulamadı"],
    ];
    for (const [step, text, code] of cases) {
      const { fetch, calls } = fakeFetch(step);
      const error = await caught(adapter().generate(request, { fetch }));
      expect(error).toBeInstanceOf(SubmittedJobError);
      expect(error.jobId).toBeUndefined();
      expect(message(error)).toContain("iş başlamış ve ücretlenmiş olabilir");
      expect(message(error)).toContain(text);
      expect((error.cause as { code?: string }).code).toBe(code);
      expect(calls).toHaveLength(1);
    }
  });

  it("yanıtı gelmeyen gönderim süre dolunca belirsiz sayılır", async () => {
    const { fetch, calls } = fakeFetch("hang");
    const error = await caught(adapter({ requestMs: 5 }).generate(request, { fetch }));
    expect(error).toBeInstanceOf(SubmittedJobError);
    expect(message(error)).toContain("yanıt süresi doldu");
    expect((error.cause as { code?: string }).code).toBe("ETIMEDOUT");
    expect(calls).toHaveLength(1);
  });

  it("HTTP 200 ile gelen hata sıradan hatadır; nedeni kendi sözümüzle söylenir", async () => {
    const wrapped = (why: string) => `İşleminiz tamamlanamadı ve bakiyeniz iade edildi. (Hata: ${why})`;
    for (const [sent, text] of [
      [wrapped("Metin kurallara aykırı bulundu (şiddet)"), "içerik kurallarına takıldı"],
      [wrapped("⏳ Sistem şu an yoğun"), "servis yoğun"],
      [wrapped("Geçersiz parametre veya Voice ID"), "ses ya da model kabul edilmedi"],
      [wrapped(`bilinmeyen ${NARRATION}`), "seslendirme yapılamadı"],
      [undefined, "seslendirme yapılamadı"],
    ] as const) {
      for (const steps of [[failed(sent)], [accepted(), failed(sent)]] as const) {
        const error = await caught(adapter().generate(request, { fetch: fakeFetch(...steps).fetch }));
        expect(error).not.toBeInstanceOf(SubmittedJobError);
        expect(message(error)).toContain(text);
      }
    }
    const content = await caught(adapter().generate(request, { fetch: fakeFetch(failed(wrapped("küfür"))).fetch }));
    expect(content).toBeInstanceOf(ContentRejectedError);
    expect((content as ContentRejectedError).billed).toBe(false);
    const late = await caught(adapter().generate(request, { fetch: fakeFetch(accepted(), failed("x", 400)).fetch }));
    expect(late.status).toBe(400);
  });

  it("kabulden sonraki her belirsizlik iş kimliğini taşır", async () => {
    const cases: [Step, string][] = [
      [processing(), "iş hâlâ sürüyor"],
      [processing(true), "iş gecikti"],
      [reply({ status: "success" }), "ses verisi boş"],
      [reply({ status: "success", data: { audio_base64: "" } }), "ses verisi boş"],
      [reply({ status: "error", message: "x" }, 404), "iş bulunamadı"],
      [reply("{}", 401), "anahtar eksik"],
      [reply("{}", 403), "kredi yetersiz"],
      // Geçici hatalarda beklenir; süre dolunca son neden söylenir.
      [reply({ status: "error", message: "veritabanı" }, 500), "sunucu hatası (HTTP 500)"],
      [reply("{}", 429), "servis yoğun"],
      [new Error("koptu"), "bağlantı kurulamadı"],
      [reply({ status: "bekliyor" }), "iş hâlâ sürüyor"],
    ];
    for (const [step, text] of cases) {
      const { fetch, calls } = fakeFetch(accepted(), step);
      const error = await caught(adapter().generate(request, { fetch }));
      expect(error).toBeInstanceOf(SubmittedJobError);
      expect(error.jobId).toBe("job-1");
      expect(message(error)).toContain("gönderilmiş iş başarısız (job-1)");
      expect(message(error)).toContain(text);
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    }
  });

  it("geçici hata düzelince sonuç alınır", async () => {
    const { fetch } = fakeFetch(accepted(), reply("{}", 502), new Error("koptu"), done());
    await expect(adapter().generate(request, { fetch })).resolves.toMatchObject({ providerMeta: { requestId: "job-1" } });
  });

  it("sorgu sırasında ya da beklerken durdurulursa iş kimliğiyle bildirilir", async () => {
    for (const during of [true, false]) {
      const stop = new AbortController();
      const { fetch } = fakeFetch(accepted(), async () => {
        if (during) {
          stop.abort(new Error("durduruldu"));
          throw stop.signal.reason;
        }
        setTimeout(() => stop.abort(new Error("durduruldu")), 5);
        return processing();
      });
      const error = await caught(adapter({ intervalMs: 10_000 }).generate(request, { fetch, signal: stop.signal }));
      expect(error).toBeInstanceOf(SubmittedJobError);
      expect(error.jobId).toBe("job-1");
    }
  });

  it("yarım kalan iş yalnız sorulur: sonuç, iade ya da bilinmeyen iş", async () => {
    const ok = fakeFetch(processing(), done());
    await expect(adapter().resume("job-1", { fetch: ok.fetch })).resolves.toMatchObject({ providerMeta: { requestId: "job-1" } });
    expect(ok.calls.every((c) => c.method === "GET")).toBe(true);
    await expect(adapter().resume("job-1", { fetch: fakeFetch(failed("x")).fetch })).resolves.toBeUndefined();
    await expect(adapter().resume("job-1", { fetch: fakeFetch(reply("{}", 404)).fetch })).resolves.toBeUndefined();
    await expect(adapter().resume("job-1", { fetch: fakeFetch(processing(true)).fetch })).rejects.toThrow("gecikti");
  });
});

const run = { policy: { tier: "standard" as const }, episodeId: "e1", stage: "voice", refId: "s1", budgetCapMicros: 1_000_000, holdUnknown: true };
const MARK = "unknown/e1/voice~s1.json";

function setup(steps: Step[], extra: ProviderAdapter[] = []) {
  const net = fakeFetch(...steps);
  const store = new MemStore();
  const ledger = new InMemoryLedger();
  const events: string[] = [];
  const gateway = new MediaGateway({ providers: [adapter(), ...extra], store, ledger, fetch: net.fetch, onEvent: (e) => events.push(`${e.type}:${"costMicros" in e ? e.costMicros : ""}`) });
  const posts = () => net.calls.filter((c) => c.method === "POST").length;
  const spent = () => ledger.spent("e1");
  return { ...net, store, ledger, events, gateway, posts, spent };
}

const req: GenerationRequest = { ...request, providerId: "voyslity:eleven_v4" };
const retry = <T>(fn: () => Promise<T>) => withUnknownRetry(true, fn);

describe("yarım kalan VoysLity işi", () => {
  /** İlk deneme: iş kabul edilir, sonuç gelmeden süre dolar. */
  async function leftOver(after: Step[]) {
    const s = setup([accepted(), processing(true), ...after]);
    const first = await caught(s.gateway.generate(req, run));
    expect(first).toBeInstanceOf(UnknownResultError);
    expect(message(first)).toContain("sonuç henüz alınamadı (iş job-1");
    expect(message(first)).toContain("iş gecikti");
    expect(s.store.json(MARK)).toMatchObject({ jobId: "job-1", providerId: "voyslity:eleven_v4", requestHash: expect.any(String) });
    return s;
  }

  it("açık istek olmadan sorulmaz; açık istekte ikinci ücretli istek gönderilmeden sonuç alınır", async () => {
    const s = await leftOver([done({ remaining_credits: 7 })]);
    const cost = await s.spent();
    const held = await caught(s.gateway.generate(req, run));
    expect(message(held)).toContain("henüz yeniden sorulmadı");
    expect(s.calls).toHaveLength(2);

    const asset = await retry(() => s.gateway.generate(req, run));
    expect(asset).toMatchObject({ providerId: "voyslity:eleven_v4", costMicros: 0, cacheHit: false });
    expect(await s.store.get(asset.files[0]!.key)).toEqual(new Uint8Array([1, 2, 3]));
    expect(s.posts()).toBe(1);
    expect(await s.spent()).toBe(cost);
    expect(await s.store.list("unknown/e1/")).toEqual([]);
    expect(s.events.at(-1)).toBe("success:0");
    await expect(s.gateway.generate(req, run)).resolves.toMatchObject({ cacheHit: true });
  });

  it("iş hâlâ sürüyorsa ya da sorulamıyorsa kayıt durur, yeni istek gitmez", async () => {
    for (const step of [processing(true), reply("{}", 403)]) {
      const s = await leftOver([step]);
      const error = await caught(retry(() => s.gateway.generate(req, run)));
      expect(error).toBeInstanceOf(UnknownResultError);
      expect(message(error)).toContain("sonuç henüz alınamadı (iş job-1");
      expect(s.posts()).toBe(1);
      expect(s.store.map.has(MARK)).toBe(true);
      expect(s.events.at(-1)).toBe("failure:0");
    }
  });

  it("sorarken durdurulursa durdurma yukarı çıkar ve kayıt durur", async () => {
    const stop = new AbortController();
    const s = await leftOver([
      async () => {
        stop.abort(new Error("durduruldu"));
        throw stop.signal.reason;
      },
    ]);
    await expect(retry(() => s.gateway.generate(req, { ...run, signal: stop.signal }))).rejects.toThrow("durduruldu");
    expect(s.store.map.has(MARK)).toBe(true);
    expect(s.posts()).toBe(1);
  });

  it("servis hata ya da iş yok derse kayıt silinir ve yeni istek gönderilir", async () => {
    for (const step of [failed("x"), reply("{}", 404)]) {
      const s = await leftOver([step, accepted("job-2"), done()]);
      await expect(retry(() => s.gateway.generate(req, run))).resolves.toMatchObject({ providerId: "voyslity:eleven_v4" });
      expect(s.posts()).toBe(2);
      expect(s.store.map.has(MARK)).toBe(false);
    }
  });

  it("iade edilen işten sonra harcama onayı gerekiyorsa kayıt kalmaz: onaydan sonra üretim sürer", async () => {
    const s = await leftOver([failed("x")]);
    await expect(retry(() => s.gateway.generate(req, { ...run, budgetCapMicros: undefined }))).rejects.toThrow();
    expect(s.store.map.has(MARK)).toBe(false);
    expect(s.posts()).toBe(1);
  });

  it("metni ya da seçilen servisi değişen istek başka bir istektir", async () => {
    const changed = await leftOver([accepted("job-2"), done()]);
    await retry(() => changed.gateway.generate({ ...req, text: "Başka metin." }, run));
    expect(changed.calls[2]!.method).toBe("POST");

    // Kayıt aynı isteğin, ama istek artık o servisi kullanamıyor (yönlendirme değişti).
    const other: ProviderAdapter = { ...localTts, id: "local:other" };
    const moved = setup([accepted(), processing(true)], [other]);
    const open: GenerationRequest = request;
    await caught(moved.gateway.generate(open, { ...run, policy: { ...run.policy, order: ["voyslity:eleven_v4"] } }));
    await expect(retry(() => moved.gateway.generate(open, { ...run, policy: { ...run.policy, order: ["local:other"] } }))).resolves.toMatchObject({ providerId: "local:other" });
    expect(moved.calls).toHaveLength(2);
  });

  it("servisin bağlantısı kaldırıldıysa kayıt eski anlamında kalır", async () => {
    const s = await leftOver([]);
    const paid: ProviderAdapter = { ...localTts, id: "paid:other", local: false, price: { unit: "per_output", usd: 0.001 } };
    const without = new MediaGateway({ providers: [paid], store: s.store, ledger: s.ledger });
    const open = { ...req, providerId: undefined };
    const held = await caught(without.generate(open, run));
    expect(held).toBeInstanceOf(UnknownResultError);
    expect(message(held)).toContain("yeni ücretli istek");
    expect(message(held)).not.toContain("henüz yeniden sorulmadı");
    await expect(retry(() => without.generate(open, run))).resolves.toMatchObject({ providerId: "paid:other" });
  });

  it("belirsiz gönderimde iş kimliği yoktur: kayıt eski biçimindedir ve açık istek yeniden gönderir", async () => {
    const s = setup([reply("{}", 502), accepted(), done()]);
    const first = await caught(s.gateway.generate(req, run));
    expect(message(first)).toContain("iş ?");
    expect(s.store.json(MARK)).toEqual({ stage: "voice", refId: "s1", at: expect.any(String) });
    await retry(() => s.gateway.generate(req, run));
    expect(s.posts()).toBe(2);
  });

  it("sorulabilen serviste nedeni ayrıca taşımayan hata da söylenir", async () => {
    const plain: ProviderAdapter = {
      ...localTts,
      id: "paid:later",
      local: false,
      price: { unit: "per_output", usd: 0.001 },
      resume: async () => undefined,
      generate: async () => {
        throw new SubmittedJobError("sonuç yok", "job-9");
      },
    };
    const gateway = new MediaGateway({ providers: [plain], store: new MemStore(), ledger: new InMemoryLedger() });
    const error = await caught(gateway.generate(request, run));
    expect(message(error)).toContain("(iş job-9");
    expect(message(error)).toContain("sonuç yok");
  });

  it("aşama ve öğe adı olmayan işte de sorulur; kayıt tutulmayan çağrıda sorulmaz", async () => {
    const bare = { policy: run.policy, episodeId: "e2", budgetCapMicros: 1_000_000, holdUnknown: true };
    const s = setup([accepted(), processing(true), done()]);
    await caught(s.gateway.generate(req, bare));
    await expect(retry(() => s.gateway.generate(req, bare))).resolves.toMatchObject({ costMicros: 0 });

    const free = setup([accepted(), processing(true), accepted("job-2"), done()]);
    const unheld = { ...run, holdUnknown: false };
    const error = await caught(free.gateway.generate(req, unheld));
    expect(error).not.toBeInstanceOf(UnknownResultError);
    await retry(() => free.gateway.generate(req, unheld));
    expect(free.posts()).toBe(2);
  });
});

const localTts: ProviderAdapter = {
  id: "local:say",
  local: true,
  capabilities: ["tts"],
  limits: {},
  qualityPrior: 0.6,
  price: { unit: "free" },
  generate: async () => ({ files: [{ bytes: new Uint8Array([9]), mimeType: "audio/wav" }] }),
};

describe("VoysLity kayıt, yönlendirme ve deneme", () => {
  it("anahtar yoksa atlanır; anahtarla altı model ve paket fiyatı", () => {
    const none = createProvidersFromEnv({});
    expect(none.providers.some((p) => p.id.startsWith("voyslity:"))).toBe(false);
    expect(none.skipped.map((m) => trText(m))).toContain("voyslity:* (VOYSLITY_API_KEY yok)");
    const built = createProvidersFromEnv({ VOYSLITY_API_KEY: KEY, VOYSLITY_USD_PER_1K_CHARS: "0,05" }).providers.filter((p) => p.id.startsWith("voyslity:"));
    expect(built.map((p) => p.id)).toEqual(VOYSLITY_MODELS.map((m) => `voyslity:${m}`));
    expect(built.every((p) => p.price.unit === "per_1k_chars" && p.price.usd === 0.05)).toBe(true);
  });

  it("ücretli yedek kapalıyken yedek olarak kullanılmaz", () => {
    const primary: ProviderAdapter = { ...localTts, id: "local:first", local: false, price: { unit: "per_output", usd: 0.001 }, qualityPrior: 0.95 };
    const ids = (paidFallback: boolean) =>
      rankProviders([primary, adapter()], { ...request, providerId: undefined }, { tier: "standard", paidFallback }).map((r) => r.adapter.id);
    expect(ids(true)).toEqual(["local:first", "voyslity:eleven_v4"]);
    expect(ids(false)).toEqual(["local:first"]);
  });

  it("deneme ücretsiz ses listesidir ve gövdesini göstermez", async () => {
    expect(await probeProvider("voyslity", {}, {})).toMatchObject({ ok: false, message: { key: "gw.skip.noKey" } });
    const env = { VOYSLITY_API_KEY: KEY };
    const ok = fakeFetch(reply({ status: "success", data: { voices: [] } }));
    expect(await probeProvider("voyslity", env, { fetchFn: ok.fetch })).toMatchObject({ ok: true, message: { key: "probe.voyslityOk" } });
    expect(ok.calls[0]).toMatchObject({ method: "GET", url: `${URL_}?action=voices&language=tr&page_size=1`, headers: { Authorization: `Bearer ${KEY}` } });
    for (const [status, detail] of [[200, "HTTP 200, status != success"], [403, "HTTP 403"]] as const) {
      // Gövdesi iptal edilen yanıt kopyalanmaz: kopyanın iptali öteki dal okunana dek dönmez.
      const result = await probeProvider("voyslity", env, { fetchFn: fakeFetch(async () => reply({ status: "error", message: KEY }, status)).fetch });
      expect(result).toMatchObject({ ok: false, message: { key: "probe.httpFail", params: { detail } } });
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });
});
