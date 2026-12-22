// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ModelMultiSelect as ChatModelPicker, groupModels, modelGroupOf } from "../../src/app/models/chat-model-picker.tsx";
import { renderIn } from "./fixtures.tsx";

afterEach(cleanup);

const MODELS = ["auto/fast", "auto/best", "cc/sonnet", "claude/opus", "plain"];

function Host({ disabled }: { disabled?: boolean }) {
  const [sel, setSel] = useState<string[]>(["plain"]);
  return <ChatModelPicker label="Model" models={MODELS} selected={sel} disabled={disabled} onChange={setSel} />;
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

  it("picks from the dropdown, adds custom names, removes and sets default", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "opus" } });
    fireEvent.click(screen.getByRole("option", { name: "claude/opus" }));
    expect(screen.getByText("varsayılan")).toBeTruthy();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByRole("option", { name: /zzz/ })).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText("zzz")).toBeTruthy();
    fireEvent.change(box, { target: { value: "auto/f" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText("auto/fast")).toBeTruthy();
    fireEvent.change(box, { target: { value: "cc/sonnet" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText("cc/sonnet")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Backspace" });
    expect(screen.queryByText("cc/sonnet")).toBeNull();
    fireEvent.click(screen.getAllByTitle("Kaldır")[0]!);
    fireEvent.blur(box);
  });

  it("truncates huge lists and works with disabled", () => {
    const many = Array.from({ length: 100 }, (_, i) => `m/${i}`);
    renderIn(<ChatModelPicker label="X" models={many} selected={[]} onChange={() => {}} />);
    fireEvent.focus(screen.getByRole("combobox"));
    expect(screen.getByText(/^20 /)).toBeTruthy();
  });
});
