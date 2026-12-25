import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Stüdyo `@ys/pipeline/service`'i sunucu katmanında derler; orada React ve Remotion yoktur. Zincire çizim ya da render
 * kodu giren tek bir statik import Stüdyo'yu açılışta düşürür (25 Aralık, tarayıcı denetimi), testlerin geri kalanı
 * bunu görmez.
 */
const PACKAGES = resolve(import.meta.dirname, "../..");
const BROWSER_ONLY = /^(react|react-dom|remotion|@remotion\/.+|paper|paper\/.+|pixi\.js|three|three\/.+|gsap)$/;
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^;"]*?\sfrom\s+)?"([^"]+)"/gm;

function resolveSpecifier(from: string, spec: string): string | undefined {
  if (spec.startsWith(".")) return join(dirname(from), spec);
  const [, name, sub] = /^@ys\/([^/]+)(\/.+)?$/.exec(spec) ?? [];
  if (!name) return undefined;
  const root = join(PACKAGES, name);
  const exports = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).exports as Record<string, string>;
  return join(root, exports[sub ? `.${sub}` : "."]!);
}

function reaches(entry: string): string[] {
  const seen = new Set<string>(), found: string[] = [];
  const walk = (file: string, path: string[]) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      if (BROWSER_ONLY.test(spec!)) found.push([...path, spec].join(" -> "));
      const next = resolveSpecifier(file, spec!);
      if (next) walk(next, [...path, next.slice(PACKAGES.length + 1)]);
    }
  };
  walk(entry, ["pipeline/src/service.ts"]);
  return found;
}

describe("Stüdyo sunucusunun import zinciri", () => {
  it("service statik olarak React, Remotion ya da çizim kitaplıklarına ulaşmaz", () => {
    expect(reaches(join(PACKAGES, "pipeline/src/service.ts"))).toEqual([]);
  });
});
