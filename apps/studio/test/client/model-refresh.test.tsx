// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AGY_BACKEND } from "@ys/core/models";
import { ModelRefresh } from "../../src/app/models/model-refresh.tsx";
import { en, json, renderIn } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const result = { report: [], acp: { backends: [{ ...AGY_BACKEND, models: [{ id: "a", name: "A" }], refreshedAt: "2026-12-21T10:00:00Z" }] }, models: {}, claude: { models: [{ id: "claude-x-1", name: "claude-x-1" }], refreshedAt: "2026-12-21T10:00:00Z" } };

describe("CLI model yenileme paneli", () => {
  it("durumları gösterir; yenileyince sonucu üst bileşene verir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(result)));
    const onRefreshed = vi.fn();
    renderIn(<ModelRefresh claude={{ models: [] }} backends={[{ ...AGY_BACKEND, refreshError: "spawn agy ENOENT" }]} onRefreshed={onRefreshed} />, "en");
    expect(screen.getByText(en("models.refresh.builtin"))).toBeTruthy();
    expect(screen.getByText(/spawn agy ENOENT/).textContent).toContain("last known");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.refresh.button") })));
    expect(onRefreshed).toHaveBeenCalledWith(result);
  });

  it("canlı çekilen ve hata veren Claude durumu; sunucu hatası gösterilir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "nope" }, 500)));
    renderIn(<ModelRefresh claude={{ models: [{ id: "c", name: "c" }], refreshedAt: "2026-12-21T10:00:00Z" }} backends={[AGY_BACKEND]} onRefreshed={vi.fn()} />, "en");
    expect(screen.getByText(/up to date/)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.refresh.button") })));
    expect(screen.getByRole("alert").textContent).toContain("nope");
  });

  it("Claude çekilemedi ve liste yoksa yerleşik yedek uyarısı", () => {
    renderIn(<ModelRefresh claude={{ models: [], error: "not logged in" }} backends={[]} onRefreshed={vi.fn()} />, "en");
    expect(screen.getByRole("alert").textContent).toContain("built-in");
  });

  it("kaldırılan seçimleri uyarı olarak gösterir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...result, report: [{ id: "agy", label: "A", ok: true, source: "live", count: 1, removed: ["acp:agy:eski"] }, { id: "claude", label: "C", ok: true, source: "live", count: 1 }] })));
    renderIn(<ModelRefresh claude={{ models: [] }} backends={[]} onRefreshed={vi.fn()} />, "en");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.refresh.button") })));
    expect(screen.getByRole("status").textContent).toContain("acp:agy:eski");
  });
});

describe("CLI model yenileme paneli: eksik yanıtlar", () => {
  const click = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.refresh.button") })));

  it("zamanı olmayan canlı listeyi gösterir; gövdesiz hatada durum kodunu yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502 })));
    const onRefreshed = vi.fn();
    renderIn(<ModelRefresh claude={{ models: [{ id: "c", name: "c" }] }} backends={[]} onRefreshed={onRefreshed} />, "en");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(en("models.refresh.builtin"))).toBeNull();
    await click();
    expect(screen.getByRole("alert").textContent).toContain("502");
    expect(onRefreshed).not.toHaveBeenCalled();
  });

  it("raporu olmayan yanıt da uygulanır ve kaldırılan seçim uyarısı çıkmaz", async () => {
    const { report: _report, ...bare } = result;
    vi.stubGlobal("fetch", vi.fn(async () => json(bare)));
    const onRefreshed = vi.fn();
    renderIn(<ModelRefresh claude={{ models: [] }} backends={[]} onRefreshed={onRefreshed} />, "en");
    await click();
    expect(onRefreshed).toHaveBeenCalledWith(bare);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
