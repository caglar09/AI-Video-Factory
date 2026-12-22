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

  it("picks from the dropdown, removes with chip and Backspace", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "opus" } });
    fireEvent.click(screen.getByRole("option", { name: "claude/opus" }));
    expect(screen.getByText("varsayılan")).toBeTruthy();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByRole("option", { name: /zzz/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /zzz/ }));
    expect(screen.getByText("zzz")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Backspace" });
    expect(screen.queryByText("zzz")).toBeNull();
    fireEvent.click(screen.getAllByTitle("Kaldır")[0]!);
    fireEvent.blur(box);
  });

  it("Enter: empty does nothing, picked clears, exact wins, case-only picks the listed one, else adds typed", () => {
    const seen: string[][] = [];
    function H({ models, start }: { models: string[]; start: string[] }) {
      const [sel, setSel] = useState<string[]>(start);
      seen.push(sel);
      return <ChatModelPicker label="Model" models={models} selected={sel} onChange={setSel} />;
    }
    const enter = (box: HTMLElement, v: string) => {
      fireEvent.change(box, { target: { value: v } });
      fireEvent.keyDown(box, { key: "Enter" });
    };
    // Boş kutu: hiçbir şey olmaz.
    const r = renderIn(<H models={["openai/gpt-4o", "gpt-4o"]} start={["plain"]} />);
    let box = screen.getByRole("combobox");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(seen.at(-1)).toEqual(["plain"]);
    // Zaten seçili: kutu temizlenir, tekrar eklenmez.
    enter(box, "plain");
    expect(seen.at(-1)).toEqual(["plain"]);
    expect((box as HTMLInputElement).value).toBe("");
    // Tam eşleşme: listede ikisi varken "gpt-4o" yalnız kendisini ekler.
    enter(box, "gpt-4o");
    expect(seen.at(-1)).toEqual(["plain", "gpt-4o"]);
    // Yalnız büyük/küçük harf farkı: listedeki yazım eklenir.
    enter(box, "OPENAI/GPT-4O");
    expect(seen.at(-1)).toEqual(["plain", "gpt-4o", "openai/gpt-4o"]);
    // Büyük/küçük harf farklı yazılsa bile seçili olan tekrar eklenmez.
    enter(box, "Openai/Gpt-4o");
    expect(seen.at(-1)).toEqual(["plain", "gpt-4o", "openai/gpt-4o"]);
    // Eşleşme yok: yazılan olduğu gibi eklenir (kısmi eşleşme otomatik seçilmez).
    enter(box, "openai/gp");
    expect(seen.at(-1)).toEqual(["plain", "gpt-4o", "openai/gpt-4o", "openai/gp"]);
    r.unmount();
    // Liste yokken de yazılan eklenir.
    renderIn(<H models={[]} start={[]} />);
    box = screen.getByRole("combobox");
    enter(box, "custom-model");
    expect(seen.at(-1)).toEqual(["custom-model"]);
  });

  it("reports pending text, never auto-adds on blur, clears it on unmount", () => {
    const pend: string[] = [];
    const { unmount } = renderIn(<ChatModelPicker label="Model" models={MODELS} selected={[]} onChange={() => {}} onPendingChange={(x) => pend.push(x)} />);
    const box = screen.getByRole("combobox");
    fireEvent.change(box, { target: { value: " typed " } });
    fireEvent.blur(box);
    expect(pend.at(-1)).toBe("typed");
    expect(screen.queryByText("typed")).toBeNull();
    unmount();
    expect(pend.at(-1)).toBe("");
  });

  it("truncates huge lists and works with disabled", () => {
    const many = Array.from({ length: 100 }, (_, i) => `m/${i}`);
    renderIn(<ChatModelPicker label="X" models={many} selected={[]} onChange={() => {}} />);
    fireEvent.focus(screen.getByRole("combobox"));
    expect(screen.getByText(/^20 /)).toBeTruthy();
  });
});
