// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ChatModelPicker, groupModels, modelGroupOf } from "../../src/app/models/chat-model-picker.tsx";
import { renderIn } from "./fixtures.tsx";

afterEach(cleanup);

const MODELS = ["auto/fast", "auto/best", "cc/sonnet", "claude/opus", "plain"];

function Host({ disabled }: { disabled?: boolean }) {
  const [sel, setSel] = useState<string[]>(["plain"]);
  return <ChatModelPicker models={MODELS} selected={sel} disabled={disabled} onChange={setSel} />;
}

describe("ChatModelPicker", () => {
  it("groups by prefix, biggest first, unprefixed last", () => {
    expect(modelGroupOf("auto/x")).toBe("auto");
    expect(modelGroupOf("/x")).toBe("");
    const groups = groupModels(MODELS, "");
    expect(groups.map((g) => g.name)).toEqual(["auto", "cc", "claude", ""]);
    expect(groups[0]!.models).toEqual(["auto/best", "auto/fast"]);
    expect(groupModels(["z", "a/x", "b/y", "b/z"], "").map((g) => g.name)).toEqual(["b", "a", ""]);
    expect(groupModels(["a/x", "z"], "ZZ")).toEqual([]);
  });

  it("collapses groups, searches, selects and clears", () => {
    renderIn(<Host />);
    expect(screen.queryByLabelText("auto/fast")).toBeNull();
    fireEvent.click(screen.getByText(/^▸ auto/));
    fireEvent.click(screen.getByLabelText("auto/fast"));
    expect(screen.getAllByText("auto/fast").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByLabelText("auto/fast"));
    fireEvent.click(screen.getByText(/^▾ auto/));
    expect(screen.queryByLabelText("auto/fast")).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "opus" } });
    expect(screen.getByLabelText("claude/opus")).toBeTruthy();
    expect(screen.queryByLabelText("cc/sonnet")).toBeNull();
    fireEvent.click(screen.getByText("Görünenleri seç"));
    expect((screen.getByLabelText("claude/opus") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByText("Görünenleri temizle"));
    expect((screen.getByLabelText("claude/opus") as HTMLInputElement).checked).toBe(false);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("Aramaya uyan model yok.")).toBeTruthy();
  });

  it("removes a pinned selection and shows the empty state", () => {
    renderIn(<Host />);
    fireEvent.click(screen.getByTitle("Kaldır"));
    expect(screen.getByText("Henüz seçili model yok.")).toBeTruthy();
  });
});
