import type { AcpBackend } from "./models.ts";
import { acpChoice, MODEL_CHOICES, openaiChoice } from "./models.ts";
import { openaiUsable, type OpenAiProviderConfig } from "./openai-providers.ts";
import type { Capability } from "./schemas.ts";
import { llmBilling, type Billing } from "./model-tasks.ts";

/**
 * Model kataloğu: sağlayıcılar → modeller. Görev yönlendirmesi ve araç formlarındaki seçiciler
 * yalnız bu listeden seçer (tek kaynak). Saf fonksiyon; Stüdyo sunucusu girdileri toplar.
 */
export type ProviderKind = "claude" | "acp" | "openai" | "media";

export interface CatalogProvider {
  /** Sağlayıcı grubu kimliği (ör. "claude", "acp:agy", "openai:omni", "fal"). */
  id: string;
  label: string;
  kind: ProviderKind;
  billing: Billing;
  local: boolean;
  /** Kullanıma hazır (anahtar/oturum tamam ve açık). */
  ready: boolean;
  enabled: boolean;
  capabilities: string[];
  modelCount: number;
  /** Yoklama hedefi (`/api/settings/test`) ya da OpenAI uyumlu örnek kimliği; yoksa test düğmesi çıkmaz. */
  probe?: { type: "target"; target: string } | { type: "openai"; instanceId: string };
}

export interface CatalogModel {
  /** Yönlendirmeye yazılan değer: LLM için model seçimi, medya için sağlayıcı kimliği. */
  id: string;
  /** Okunur model adı. */
  name: string;
  providerId: string;
  providerLabel: string;
  /** "llm" | "vision" | üretim yetenekleri. */
  capabilities: string[];
  billing: Billing;
}

export interface ModelCatalog {
  providers: CatalogProvider[];
  models: CatalogModel[];
}

export interface MediaProviderInput {
  id: string;
  capabilities: readonly Capability[];
  billing: Billing;
  local: boolean;
}

const MEDIA_GROUPS: Record<string, { label: string; probe?: string }> = {
  fal: { label: "fal.ai" },
  gemini: { label: "Google Gemini" },
  elevenlabs: { label: "ElevenLabs", probe: "elevenlabs" },
  voyslity: { label: "VoysLity", probe: "voyslity" },
  local: { label: "Yerel (macOS say)", probe: "say" },
  "cli-image": { label: "Codex CLI", probe: "codex" },
  comfy: { label: "ComfyUI", probe: "comfyui" },
  omniroute: { label: "OmniRoute", probe: "omniroute" },
  whisper: { label: "whisper.cpp", probe: "whisper" },
};

/** Medya sağlayıcı kimliğini (ör. `fal:flux-dev`) sağlayıcı grubuna ve model adına böler. */
export function splitMediaId(id: string, openai: readonly OpenAiProviderConfig[] = []): { group: string; label: string; name: string; instanceId?: string } {
  const m = /^(?:openai|openai-i2i):([^:]+):(.+)$/.exec(id);
  if (m) {
    const inst = openai.find((p) => p.id === m[1]);
    return { group: `openai:${m[1]!}`, label: inst?.label ?? m[1]!, name: m[2]!, instanceId: m[1]! };
  }
  const cut = id.indexOf(":");
  const head = cut < 0 ? id : id.slice(0, cut);
  const known = MEDIA_GROUPS[head];
  return { group: head, label: known?.label ?? head, name: cut < 0 ? id : id.slice(cut + 1) };
}

export function buildModelCatalog(input: {
  acp: readonly AcpBackend[];
  openaiProviders: readonly OpenAiProviderConfig[];
  media: readonly MediaProviderInput[];
  /** Claude Code'dan canlı çekilen modeller; verilmezse yerleşik yedek liste (`MODEL_CHOICES`). */
  claude?: readonly { id: string; name: string }[];
}): ModelCatalog {
  const providers = new Map<string, CatalogProvider>();
  const models: CatalogModel[] = [];

  const claude = input.claude?.length ? input.claude : MODEL_CHOICES.map((id) => ({ id, name: id }));
  providers.set("claude", {
    id: "claude", label: "Claude (Claude Code)", kind: "claude", billing: "subscription", local: true, ready: true, enabled: true,
    capabilities: ["llm", "vision"], modelCount: claude.length,
  });
  for (const m of claude) {
    models.push({ id: m.id, name: m.name, providerId: "claude", providerLabel: "Claude (Claude Code)", capabilities: ["llm", "vision"], billing: "subscription" });
  }

  for (const b of input.acp) {
    const id = `acp:${b.id}`;
    providers.set(id, {
      id, label: b.label, kind: "acp", billing: "subscription", local: true, ready: b.models.length > 0, enabled: true,
      capabilities: ["llm", ...(b.models.length ? ["vision"] : [])], modelCount: b.models.length,
    });
    for (const m of b.models) {
      models.push({ id: acpChoice(b.id, m.id), name: m.name, providerId: id, providerLabel: b.label, capabilities: ["llm", "vision"], billing: "subscription" });
    }
  }

  for (const p of input.openaiProviders) {
    const id = `openai:${p.id}`;
    const caps = (["chat", "t2i", "i2i", "tts", "video"] as const).filter((c) => p.capabilities[c]);
    const llm = p.models.chat ?? [];
    providers.set(id, {
      id, label: p.label, kind: "openai", billing: p.billing.kind, local: /^https?:\/\/(localhost|127\.|\[::1\])/.test(p.baseUrl),
      ready: openaiUsable(p), enabled: openaiUsable(p),
      capabilities: caps.map((c) => (c === "chat" ? "llm" : c === "i2i" ? "i2i_multiref" : c === "video" ? "i2v" : c)),
      modelCount: 0, probe: { type: "openai", instanceId: p.id },
    });
    if (openaiUsable(p) && p.capabilities.chat) {
      for (const m of llm) {
        models.push({ id: openaiChoice(p.id, m), name: m, providerId: id, providerLabel: p.label, capabilities: ["llm"], billing: llmBilling(openaiChoice(p.id, m), input.openaiProviders) });
      }
    }
  }

  for (const mp of input.media) {
    const s = splitMediaId(mp.id, input.openaiProviders);
    let group = providers.get(s.group);
    if (!group) {
      group = {
        id: s.group, label: s.label, kind: "media", billing: mp.billing, local: mp.local, ready: true, enabled: true, capabilities: [], modelCount: 0,
        ...(MEDIA_GROUPS[s.group]?.probe ? { probe: { type: "target" as const, target: MEDIA_GROUPS[s.group]!.probe! } } : {}),
      };
      providers.set(s.group, group);
    }
    for (const c of mp.capabilities) if (!group.capabilities.includes(c)) group.capabilities.push(c);
    models.push({ id: mp.id, name: s.name, providerId: s.group, providerLabel: s.label, capabilities: [...mp.capabilities], billing: mp.billing });
  }

  for (const p of providers.values()) p.modelCount = models.filter((m) => m.providerId === p.id).length;
  return { providers: [...providers.values()], models };
}

/** Bir yeteneğe uyan katalog modelleri (LLM için "llm"/"vision", medya için üretim yeteneği). */
export const modelsFor = (catalog: ModelCatalog, capability: string): CatalogModel[] =>
  catalog.models.filter((m) => m.capabilities.includes(capability));
