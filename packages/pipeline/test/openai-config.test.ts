import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  isLocalizedError,
  msg,
  openaiChoice,
  openaiSecretKey,
  redactSecrets,
  resetRuntimeEnv,
  setRedactedSecrets,
  setRuntimeEnv,
} from "@ys/core";
import { InMemoryLedger, MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import {
  configValidationFromEnv,
  deleteOpenAiInstanceSecret,
  loadAgentSettings,
  loadConfigSettings,
  loadDotenvInto,
  loadLocalSecretsSync,
  patchConfigSettings,
  patchLocalSecrets,
  pruneOpenAiInstanceSecrets,
  resolveEffectiveEnv,
  resolveEffectiveEnvSync,
  saveAcpSettings,
  saveConfigSettings,
  saveModelSettings,
  saveOpenAiProviders,
  secretsFilePath,
} from "../src/light.ts";
import { EpisodePipeline } from "../src/pipeline.ts";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-openai-cfg-"));
  dirs.push(d);
  return d;
};

afterEach(() => {
  resetRuntimeEnv();
  setRedactedSecrets([]);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("OpenAI-compatible pipeline config, secrets, redaction and precedence", () => {
  it("stores, deletes, prunes and redacts dynamic OPENAI_COMPAT_KEY__ secrets", async () => {
    const dir = tempDir();
    const key1 = openaiSecretKey("ollama");
    const key2 = openaiSecretKey("openrouter");
    const secretVal1 = "or_custom_secret_token_9911";
    const secretVal2 = "local_ollama_secret_8822";

    patchLocalSecrets(dir, { [key1]: secretVal1, [key2]: secretVal2, FAL_KEY: "fal_keep" });
    expect(loadLocalSecretsSync(dir)).toEqual({
      [key1]: secretVal1,
      [key2]: secretVal2,
      FAL_KEY: "fal_keep",
    });

    // Etkin ortam çözülürken dinamik anahtarlar da redaksiyon havuzuna girer.
    resolveEffectiveEnvSync({ rootDir: dir, baseEnv: {} });
    expect(redactSecrets(`Auth error ${secretVal1}`)).toBe("Auth error [gizli]");

    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const ledger = new InMemoryLedger();
    const logged: string[] = [];
    const pipeline = new EpisodePipeline({
      workDir: dir,
      gateway: new MediaGateway({ providers: [], store, ledger }),
      store,
      ledger,
      log: (m) => logged.push(m),
    });
    (pipeline as unknown as { log: (t: unknown) => void }).log(`OpenRouter err ${secretVal2}`);
    expect(logged.join("\n")).not.toContain(secretVal2);
    expect(logged.join("\n")).toContain("[gizli]");

    // Tekil silme: yoksa yazmaz, varsa siler.
    deleteOpenAiInstanceSecret(dir, "nonexistent");
    deleteOpenAiInstanceSecret(dir, "ollama");
    expect(loadLocalSecretsSync(dir)).toEqual({ [key2]: secretVal2, FAL_KEY: "fal_keep" });

    // Örnek listesi kaydedilince kaldırılan örneğin anahtarı ve model seçimi temizlenir.
    await saveOpenAiProviders(store, dir, [
      {
        id: "openrouter",
        label: "OpenRouter",
        baseUrl: "https://openrouter.ai/api",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["openai/gpt-4o"] },
      },
    ]);
    await saveModelSettings(store, { director: openaiChoice("openrouter", "openai/gpt-4o"), screenwriter: "claude-haiku-5-5" });
    expect(await loadAgentSettings(store)).toMatchObject({
      models: { director: "openai:openrouter:openai/gpt-4o", screenwriter: "claude-haiku-5-5" },
    });

    // openrouter kaldırıldığında hem gizli anahtarı hem model seçimi temizlenir.
    await saveOpenAiProviders(store, dir, []);
    expect(loadLocalSecretsSync(dir)).toEqual({ FAL_KEY: "fal_keep" });
    expect(await loadAgentSettings(store)).toMatchObject({
      models: { screenwriter: "claude-haiku-5-5" },
    });

    // prune doğrudan çağrılınca değişiklik yoksa dosyaya dokunmaz.
    pruneOpenAiInstanceSecrets(dir, []);
  });

  it("preserves openaiProviders during patchConfigSettings and resolves shell > panel > dotenv precedence", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const providerPanel = [
      {
        id: "ollama",
        label: "Ollama Panel",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen2.5:7b"] },
      },
    ];
    const providerDotenv = [
      {
        id: "ollama",
        label: "Ollama Dotenv",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama3"] },
      },
    ];

    const envPath = join(dir, ".env");
    writeFileSync(
      envPath,
      [
        `YS_OPENAI_PROVIDERS=${JSON.stringify(providerDotenv)}`,
        "OPENAI_COMPAT_KEY__OLLAMA=dotenv-secret",
        "YS_ALLOWED_REMOTE_HOSTS=evil.dotenv.example",
      ].join("\n"),
    );

    // 1. Henüz panelde openaiProviders yoksa .env geçerlidir, ancak YS_ALLOWED_REMOTE_HOSTS .env'den asla gelmez!
    const procEnv: Record<string, string | undefined> = {};
    const { dotenv, loadedKeys } = loadDotenvInto(envPath, procEnv);
    expect(configValidationFromEnv(procEnv, dir, loadedKeys).allowedRemoteHosts).toBeUndefined();
    expect(configValidationFromEnv({ YS_ALLOWED_REMOTE_HOSTS: "custom.host.org" }, dir).allowedRemoteHosts).toEqual([
      "custom.host.org",
    ]);

    const dotenvRes = await resolveEffectiveEnv({
      store,
      rootDir: dir,
      baseEnv: procEnv,
      dotenv,
      dotenvLoadedKeys: loadedKeys,
    });
    expect(dotenvRes.sources.YS_OPENAI_PROVIDERS).toBe("dotenv");
    expect(dotenvRes.openaiProviders[0]?.label).toBe("Ollama Dotenv");
    expect(dotenvRes.env.OPENAI_COMPAT_KEY__OLLAMA).toBe("dotenv-secret");
    expect(dotenvRes.sources.YS_ALLOWED_REMOTE_HOSTS).toBe("none");
    expect(dotenvRes.env.YS_ALLOWED_REMOTE_HOSTS).toBeUndefined();

    // 2. Panelde kayıt yapıldığında ve patchConfigSettings çağrıldığında panel > .env olur ve openaiProviders korunur.
    await saveOpenAiProviders(store, dir, providerPanel);
    await patchConfigSettings(store, { YS_SAY_RATE: "180" });
    patchLocalSecrets(dir, { OPENAI_COMPAT_KEY__OLLAMA: "panel-secret" });

    const cfgLoaded = await loadConfigSettings(store);
    expect(cfgLoaded.openaiProviders?.[0]?.label).toBe("Ollama Panel");
    expect(cfgLoaded.values.YS_SAY_RATE).toBe("180");

    // Studio childEnv simülasyonu: dotenvLoadedKeys silinince çocuk kendi .env'sini yükler ve panel kazanır.
    const childEnv: Record<string, string | undefined> = { ...procEnv };
    for (const k of loadedKeys) delete childEnv[k];
    const childLoaded = loadDotenvInto(envPath, childEnv);
    const childRes = await resolveEffectiveEnv({
      store,
      rootDir: dir,
      baseEnv: childEnv,
      dotenv: childLoaded.dotenv,
      dotenvLoadedKeys: childLoaded.loadedKeys,
    });
    expect(childRes.sources.YS_OPENAI_PROVIDERS).toBe("panel");
    expect(childRes.openaiProviders[0]?.label).toBe("Ollama Panel");
    expect(childRes.env.OPENAI_COMPAT_KEY__OLLAMA).toBe("panel-secret");
    expect(childRes.sources.OPENAI_COMPAT_KEY__OLLAMA).toBe("panel");

    // 3. Başlangıç shell env paneli ezer ve YS_ALLOWED_REMOTE_HOSTS yalnızca shell'den kabul edilir.
    const shellRes = resolveEffectiveEnvSync({
      rootDir: dir,
      baseEnv: {
        OPENAI_COMPAT_KEY__OLLAMA: "shell-secret",
        YS_ALLOWED_REMOTE_HOSTS: "llm.company.internal",
      },
    });
    expect(shellRes.env.OPENAI_COMPAT_KEY__OLLAMA).toBe("shell-secret");
    expect(shellRes.sources.OPENAI_COMPAT_KEY__OLLAMA).toBe("shell");
    expect(shellRes.sources.YS_ALLOWED_REMOTE_HOSTS).toBe("shell");
  });

  it("preserves valid OpenAI model selections across saveAcpSettings and runtime env fallback", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    setRuntimeEnv({
      YS_OPENAI_PROVIDERS: JSON.stringify([
        {
          id: "groq",
          label: "Groq",
          baseUrl: "https://api.groq.com/openai",
          enabled: true,
          capabilities: { chat: true },
          models: { chat: ["llama-3.3-70b"] },
        },
      ]),
    });

    await saveModelSettings(store, { "asset-gate": "openai:groq:llama-3.3-70b" });
    await saveAcpSettings(store, { backends: [] });
    expect(await loadAgentSettings(store)).toEqual({
      models: { "asset-gate": "openai:groq:llama-3.3-70b" },
      acp: [],
    });

    // Bozuk secret dosyası, bilinmeyen/boş anahtarlar ve remote host reddi güvenli işlenir.
    mkdirSync(join(dir, ".data"), { recursive: true });
    writeFileSync(
      secretsFilePath(dir),
      JSON.stringify({
        values: {
          UNKNOWN_IGNORE: "val",
          OPENAI_COMPAT_KEY__EMPTY: "   ",
          OPENAI_COMPAT_KEY__NUM: 123,
          OPENAI_COMPAT_KEY__OK: "  ok-val  ",
        },
      }),
    );
    expect(loadLocalSecretsSync(dir)).toEqual({ OPENAI_COMPAT_KEY__OK: "ok-val" });
    writeFileSync(secretsFilePath(dir), "{bad");
    expect(loadLocalSecretsSync(dir)).toEqual({});
    try {
      await saveOpenAiProviders(store, dir, [
        { id: "bad-remote", label: "Evil", baseUrl: "https://evil.example.com" },
      ]);
      throw new Error("expected error");
    } catch (e) {
      expect(isLocalizedError(e)).toBe(true);
      expect((e as { text: { key: string } }).text.key).toBe("api.config.openaiRemoteHostNotAllowed");
    }
    expect(msg("api.config.openaiRedirectBlocked").key).toBe("api.config.openaiRedirectBlocked");
  });
});
