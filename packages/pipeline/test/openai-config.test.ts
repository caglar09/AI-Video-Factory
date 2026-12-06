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
  loadModelSettings,
  patchConfigSettings,
  patchLocalSecrets,
  pruneOpenAiInstanceSecrets,
  resolveEffectiveEnv,
  resolveEffectiveEnvSync,
  resolveEffectiveOpenAiProviders,
  saveAcpSettings,
  saveConfigSettings,
  saveModelSettings,
  saveOpenAiProviders,
  secretsFilePath,
  validateSecretPatch,
} from "../src/light.ts";
import { EpisodePipeline } from "../src/pipeline.ts";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-openai-cfg-"));
  dirs.push(d);
  return d;
};

const errKey = (fn: () => unknown): string => {
  try {
    fn();
    throw new Error("expected LocalizedError");
  } catch (e) {
    expect(isLocalizedError(e)).toBe(true);
    return (e as { text: { key: string } }).text.key;
  }
};

afterEach(() => {
  resetRuntimeEnv();
  setRedactedSecrets([]);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("OpenAI-compatible pipeline config, secrets, redaction and unified resolver", () => {
  it("rejects unknown OPENAI_COMPAT_KEY__* instances, stores known keys, prunes on delete and redacts", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const key1 = openaiSecretKey("ollama");
    const key2 = openaiSecretKey("openrouter");
    const secretVal1 = "or_custom_secret_token_9911";
    const secretVal2 = "local_ollama_secret_8822";

    // Bilinmeyen örnek anahtarı reddedilir; knownOpenAiInstanceIds olmadan validateSecretPatch biçimi kabul eder.
    expect(validateSecretPatch({ [key1]: secretVal1 })).toEqual({ [key1]: secretVal1 });
    expect(errKey(() => patchLocalSecrets(dir, { [key1]: secretVal1 }))).toBe("api.config.unknownKey");
    expect(errKey(() => validateSecretPatch({ [key1]: secretVal1 }, true, ["other"]))).toBe("api.config.unknownKey");
    expect(errKey(() => validateSecretPatch({ [key1]: secretVal1 }, true, new Set(["other"])))).toBe(
      "api.config.unknownKey",
    );

    // Bozuk/geçersiz openaiProviders girdileri olan config.json'da readKnownOpenAiIdsSync sadece geçerli kimlikleri toplar.
    mkdirSync(join(dir, ".data", "assets", "settings"), { recursive: true });
    writeFileSync(
      join(dir, ".data", "assets", "settings", "config.json"),
      JSON.stringify({ values: {}, openaiProviders: [null, { id: "Bad_Id" }] }),
    );
    expect(errKey(() => patchLocalSecrets(dir, { [key1]: secretVal1 }))).toBe("api.config.unknownKey");

    // Örnekler kaydedildikten sonra dinamik anahtarlar kabul edilir.
    await saveOpenAiProviders(store, dir, [
      {
        id: "ollama",
        label: "Ollama",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen2.5:7b"] },
      },
      {
        id: "openrouter",
        label: "OpenRouter",
        baseUrl: "https://openrouter.ai/api",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["openai/gpt-4o"] },
      },
    ]);

    patchLocalSecrets(dir, { [key1]: secretVal1, [key2]: secretVal2, FAL_KEY: "fal_keep" });
    expect(loadLocalSecretsSync(dir)).toEqual({
      [key1]: secretVal1,
      [key2]: secretVal2,
      FAL_KEY: "fal_keep",
    });

    // Etkin ortam çözülürken dinamik anahtarlar da redaksiyon havuzuna girer.
    resolveEffectiveEnvSync({ rootDir: dir, baseEnv: {} });
    expect(redactSecrets(`Auth error ${secretVal1}`)).toBe("Auth error [gizli]");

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

    await saveModelSettings(store, { director: openaiChoice("openrouter", "openai/gpt-4o"), screenwriter: "claude-haiku-5-5" }, { rootDir: dir });
    expect(await loadModelSettings(store, { rootDir: dir })).toEqual({
      director: "openai:openrouter:openai/gpt-4o",
      screenwriter: "claude-haiku-5-5",
    });

    // openrouter listeden çıkarıldığında hem gizli anahtarı hem model seçimi temizlenir.
    await saveOpenAiProviders(store, dir, []);
    expect(loadLocalSecretsSync(dir)).toEqual({ FAL_KEY: "fal_keep" });
    expect(await loadAgentSettings(store, { rootDir: dir })).toMatchObject({
      models: { screenwriter: "claude-haiku-5-5" },
    });

    pruneOpenAiInstanceSecrets(dir, []);
  });

  it("emits warnings for dropped instances without silently pruning secrets", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const remoteProviders = [
      {
        id: "custom-remote",
        label: "Custom Remote",
        baseUrl: "https://custom.internal.llm",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["m1"] },
      },
      {
        id: "local-ok",
        label: "Local",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama3"] },
      },
    ];
    await saveOpenAiProviders(store, dir, remoteProviders, { allowRemoteUrls: true });
    patchLocalSecrets(dir, {
      OPENAI_COMPAT_KEY__CUSTOM_REMOTE: "secret-keep-me",
      OPENAI_COMPAT_KEY__LOCAL_OK: "local-secret",
    });

    // YS_ALLOW_REMOTE_URLS=0 ile çözüldüğünde custom-remote düşer, uyarı verir, ama anahtarı secrets.json'dan silinmez!
    const restricted = await resolveEffectiveEnv({ store, rootDir: dir, baseEnv: {} });
    expect(restricted.openaiProviders.map((p) => p.id)).toEqual(["local-ok"]);
    expect(restricted.openaiProviderWarnings).toHaveLength(1);
    expect(restricted.openaiProviderWarnings[0]?.id).toBe("custom-remote");
    expect(restricted.openaiProviderWarnings[0]?.reason.key).toBe("api.config.openaiRemoteHostNotAllowed");
    expect(loadLocalSecretsSync(dir).OPENAI_COMPAT_KEY__CUSTOM_REMOTE).toBe("secret-keep-me");
  });

  it("uses one resolver with shell > panel > dotenv precedence and strict URL rules across config and settings", async () => {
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
    const providerShell = [
      {
        id: "shell-groq",
        label: "Groq Shell",
        baseUrl: "https://api.groq.com/openai",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama-3.3-70b"] },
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

    // 1. Panelde kayıt yokken .env geçerlidir; YS_ALLOWED_REMOTE_HOSTS .env'den asla gelmez.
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

    // 2. Panel kaydı yapıldığında panel > .env olur ve patchConfigSettings openaiProviders'ı korur.
    await saveOpenAiProviders(store, dir, providerPanel);
    await patchConfigSettings(store, { YS_SAY_RATE: "180" });
    patchLocalSecrets(dir, { OPENAI_COMPAT_KEY__OLLAMA: "panel-secret" });

    const cfgLoaded = await loadConfigSettings(store);
    expect(cfgLoaded.openaiProviders?.[0]?.label).toBe("Ollama Panel");
    expect(cfgLoaded.values.YS_SAY_RATE).toBe("180");

    // Studio runtime meta ile settings.ts tek resolver üzerinden paneli .env'nin önünde tutar.
    setRuntimeEnv(dotenvRes.env, { ...procEnv }, { rootDir: dir, dotenv, dotenvLoadedKeys: loadedKeys });
    expect(
      await saveModelSettings(
        store,
        {
          director: "openai:ollama:qwen2.5:7b",
          screenwriter: "openai:ollama:llama3",
        },
        { baseEnv: procEnv },
      ),
    ).toEqual({ director: "openai:ollama:qwen2.5:7b" });
    resetRuntimeEnv();

    // 3. Terminal (shell) YS_OPENAI_PROVIDERS hem paneli hem .env'yi ezer — settings.ts dahil!
    const shellBaseEnv = { YS_OPENAI_PROVIDERS: JSON.stringify(providerShell) };
    const resolvedBySingle = await resolveEffectiveOpenAiProviders({ store, rootDir: dir, baseEnv: shellBaseEnv });
    expect(resolvedBySingle.source).toBe("shell");
    expect(resolvedBySingle.providers.map((p) => p.id)).toEqual(["shell-groq"]);

    const savedInShell = await saveModelSettings(
      store,
      {
        director: "openai:shell-groq:llama-3.3-70b",
        screenwriter: "openai:ollama:qwen2.5:7b",
      },
      { rootDir: dir, baseEnv: shellBaseEnv },
    );
    expect(savedInShell).toEqual({ director: "openai:shell-groq:llama-3.3-70b" });

    // 4. settings.ts allowRemoteUrls:true bypass'ı yapmaz: uzak HTTP/izinsiz host reddedilir.
    await saveConfigSettings(store, {
      values: {},
      openaiProviders: [
        {
          id: "unsafe",
          label: "Unsafe",
          baseUrl: "http://evil.example.com",
          enabled: true,
          capabilities: { chat: true },
          models: { chat: ["m1"] },
        },
      ],
    }, { allowRemoteUrls: true });
    expect(
      await saveModelSettings(store, { director: "openai:unsafe:m1" }, { rootDir: dir, baseEnv: {} }),
    ).toEqual({});

    // Studio childEnv simülasyonu: dotenvLoadedKeys silinince çocuk kendi .env'sini yükler ve panel kazanır.
    await saveOpenAiProviders(store, dir, providerPanel);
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

    // Başlangıç shell env paneli ezer ve YS_ALLOWED_REMOTE_HOSTS yalnızca shell'den kabul edilir.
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

  it("handles malformed secrets.json, saveAcpSettings preservation, and unreadable config sync", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    await saveOpenAiProviders(store, dir, [
      {
        id: "groq",
        label: "Groq",
        baseUrl: "https://api.groq.com/openai",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama-3.3-70b"] },
      },
    ]);

    await saveModelSettings(store, { "asset-gate": "openai:groq:llama-3.3-70b" }, { rootDir: dir });
    await saveAcpSettings(store, { backends: [] }, { rootDir: dir });
    expect(await loadAgentSettings(store, { rootDir: dir })).toEqual({
      models: { "asset-gate": "openai:groq:llama-3.3-70b" },
      acp: [],
    });

    // Bozuk config.json senkron okumada güvenli boş config döner ve readKnownOpenAiIdsSync çökmez.
    writeFileSync(join(dir, ".data", "assets", "settings", "config.json"), "{bad");
    expect(resolveEffectiveEnvSync({ rootDir: dir, baseEnv: {} }).openaiProviders).toEqual([]);
    expect(errKey(() => patchLocalSecrets(dir, { OPENAI_COMPAT_KEY__BAD: "val" }))).toBe("api.config.unknownKey");

    // process.env.YS_OPENAI_PROVIDERS içindeki örnek kimlikleri patchLocalSecrets tarafından tanınır.
    const prevEnv = process.env.YS_OPENAI_PROVIDERS;
    process.env.YS_OPENAI_PROVIDERS = JSON.stringify([
      { id: "env-id", label: "Env", baseUrl: "http://localhost:11434" },
    ]);
    try {
      expect(patchLocalSecrets(dir, { OPENAI_COMPAT_KEY__ENV_ID: "env-secret" })).toEqual({
        OPENAI_COMPAT_KEY__ENV_ID: "env-secret",
      });
    } finally {
      if (prevEnv === undefined) delete process.env.YS_OPENAI_PROVIDERS;
      else process.env.YS_OPENAI_PROVIDERS = prevEnv;
    }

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
