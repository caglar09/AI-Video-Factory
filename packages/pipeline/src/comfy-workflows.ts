import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LocalizedError, msg, type Capability } from "@ys/core";
import { DEFAULT_COMFY_DIR, type ComfyWorkflowSpec } from "@ys/media-gateway";

export const MAX_COMFY_WORKFLOW_BYTES = 2 * 1024 * 1024;

export interface ComfyWorkflowSlotStatus {
  id: string;
  file: string;
  capabilities: Capability[];
  installed: boolean;
  source: "user" | "bundled" | "missing";
  expectedPlaceholders: string[];
  missingPlaceholders: string[];
}

export const defaultUserComfyDir = (rootDir: string) => join(rootDir, ".data", "comfy-workflows");

function readManifest(manifestDir: string): ComfyWorkflowSpec[] {
  const manifestPath = join(manifestDir, "manifest.json");
  if (!existsSync(manifestPath)) return [];
  try {
    return JSON.parse(readFileSync(manifestPath, "utf8")) as ComfyWorkflowSpec[];
  } catch {
    return [];
  }
}

/** Verilen workflow yuvası için ComfyUI API grafiğinde beklenen `{{...}}` yer tutucularını döndürür. */
export function expectedPlaceholdersFor(spec: ComfyWorkflowSpec): string[] {
  const out = ["prompt"];
  if ((spec.limits?.maxRefs ?? 0) > 0) out.push("image_1");
  if (spec.capabilities.includes("i2v")) out.push("frames");
  return out;
}

function collectPlaceholders(rawJson: string): Set<string> {
  const found = new Set<string>();
  for (const m of rawJson.matchAll(/\{\{(\w+)\}\}/g)) found.add(m[1]!);
  return found;
}

function slotStatus(
  spec: ComfyWorkflowSpec,
  userDir: string,
  manifestDir: string,
): ComfyWorkflowSlotStatus {
  const userFile = join(userDir, spec.file);
  const bundledFile = join(manifestDir, spec.file);
  const source: ComfyWorkflowSlotStatus["source"] = existsSync(userFile)
    ? "user"
    : existsSync(bundledFile)
      ? "bundled"
      : "missing";
  const expectedPlaceholders = expectedPlaceholdersFor(spec);
  let missingPlaceholders: string[] = [];
  if (source !== "missing") {
    const file = source === "user" ? userFile : bundledFile;
    const found = collectPlaceholders(readFileSync(file, "utf8"));
    missingPlaceholders = expectedPlaceholders.filter((p) => !found.has(p));
  }
  return {
    id: spec.id,
    file: spec.file,
    capabilities: spec.capabilities,
    installed: source !== "missing",
    source,
    expectedPlaceholders,
    missingPlaceholders,
  };
}

/** `manifest.json` içindeki bütün ComfyUI workflow yuvalarının kurulum ve yer tutucu durumunu listeler. */
export function listComfyWorkflowSlots(
  rootDir: string,
  userDir = defaultUserComfyDir(rootDir),
  manifestDir = DEFAULT_COMFY_DIR,
): ComfyWorkflowSlotStatus[] {
  return readManifest(manifestDir).map((spec) => slotStatus(spec, userDir, manifestDir));
}

/** ComfyUI `Export (API)` grafiğini doğrular; geçersizse yerelleştirilmiş hata fırlatır. */
export function parseComfyWorkflowGraph(rawText: string): Record<string, { class_type: string; inputs: Record<string, unknown> }> {
  if (Buffer.byteLength(rawText, "utf8") > MAX_COMFY_WORKFLOW_BYTES) {
    throw new LocalizedError(msg("api.config.comfyTooLarge"));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new LocalizedError(msg("api.config.comfyBadJson"));
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new LocalizedError(msg("api.config.comfyBadJson"));
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) throw new LocalizedError(msg("api.config.comfyBadJson"));
  for (const [, node] of entries) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      throw new LocalizedError(msg("api.config.comfyBadJson"));
    }
    const candidate = node as { class_type?: unknown; inputs?: unknown };
    if (
      typeof candidate.class_type !== "string" ||
      !candidate.class_type.trim() ||
      !candidate.inputs ||
      typeof candidate.inputs !== "object" ||
      Array.isArray(candidate.inputs)
    ) {
      throw new LocalizedError(msg("api.config.comfyBadJson"));
    }
  }
  return parsed as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
}

/** Doğrulanmış ComfyUI workflow JSON dosyasını kullanıcı klasörüne atomik olarak kaydeder. */
export function saveComfyWorkflowSlot(
  rootDir: string,
  slotId: string,
  rawText: string,
  userDir = defaultUserComfyDir(rootDir),
  manifestDir = DEFAULT_COMFY_DIR,
): ComfyWorkflowSlotStatus {
  const spec = readManifest(manifestDir).find((s) => s.id === slotId);
  if (!spec) throw new LocalizedError(msg("api.config.comfyUnknownSlot", { id: slotId }));
  const graph = parseComfyWorkflowGraph(rawText);
  mkdirSync(userDir, { recursive: true });
  const target = join(userDir, spec.file);
  const tmp = join(userDir, `${spec.file}.tmp-${randomUUID()}`);
  writeFileSync(tmp, JSON.stringify(graph, null, 2), "utf8");
  renameSync(tmp, target);
  return slotStatus(spec, userDir, manifestDir);
}

/** Kullanıcı tarafından yüklenmiş ComfyUI workflow JSON dosyasını kaldırır. */
export function deleteComfyWorkflowSlot(
  rootDir: string,
  slotId: string,
  userDir = defaultUserComfyDir(rootDir),
  manifestDir = DEFAULT_COMFY_DIR,
): ComfyWorkflowSlotStatus {
  const spec = readManifest(manifestDir).find((s) => s.id === slotId);
  if (!spec) throw new LocalizedError(msg("api.config.comfyUnknownSlot", { id: slotId }));
  rmSync(join(userDir, spec.file), { force: true });
  return slotStatus(spec, userDir, manifestDir);
}
