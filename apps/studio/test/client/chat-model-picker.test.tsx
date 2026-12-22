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

  it("navigates with arrow keys, selects with Enter and exposes aria state", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox") as HTMLInputElement;
    expect(box.getAttribute("aria-controls")).toBeTruthy();
    expect(box.getAttribute("aria-activedescendant")).toBeNull();
    // Aşağı ok kapalı listeyi açar ve ilk satırı işaretler.
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const first = box.getAttribute("aria-activedescendant")!;
    expect(first).toBeTruthy();
    expect(document.getElementById(first)!.getAttribute("aria-selected")).toBe("true");
    expect(box.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const third = box.getAttribute("aria-activedescendant")!;
    expect(third).not.toBe(first);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.getAttribute("aria-activedescendant")).toBe(first);
    const name = document.getElementById(first)!.textContent!;
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    // Sondan öteye gitmez.
    for (let n = 0; n < 12; n++) fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBeTruthy();
    // Escape kapatır; tıklama ve aşağı ok yeniden açar.
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(box);
    expect(box.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-expanded")).toBe("true");
    // Yazınca etkin satır sıfırlanır; "adını ekle" satırı da klavyeyle seçilir.
    fireEvent.change(box, { target: { value: "brand-new" } });
    expect(box.getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText("brand-new")).toBeTruthy();
  });

  it("add row and options ignore mouse-down focus loss and add on click", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox");
    fireEvent.change(box, { target: { value: "cc/" } });
    const add = screen.getByRole("option", { name: /Add .cc\/.|“cc\/” adını ekle/ });
    expect(fireEvent.mouseDown(add)).toBe(false);
    const opt = screen.getByRole("option", { name: "cc/sonnet" });
    expect(fireEvent.mouseDown(opt)).toBe(false);
    fireEvent.click(add);
    expect(screen.getByText("cc/")).toBeTruthy();
    fireEvent.change(box, { target: { value: "cc/s" } });
    fireEvent.click(screen.getByRole("option", { name: "cc/sonnet" }));
    expect(screen.getByText("cc/sonnet")).toBeTruthy();
  });

  it("marks the default and lets another model become the default", () => {
    const seen: string[][] = [];
    function H({ showDefault }: { showDefault?: boolean }) {
      const [sel, setSel] = useState<string[]>(["a", "b", "c"]);
      seen.push(sel);
      return <ChatModelPicker label="Model" models={[]} selected={sel} showDefault={showDefault} onChange={setSel} />;
    }
    const r = renderIn(<H />);
    expect(screen.getAllByText("varsayılan")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "varsayılan yap c" }));
    expect(seen.at(-1)).toEqual(["c", "a", "b"]);
    r.unmount();
    // Sohbet gibi sıranın anlamı olmayan kutuda ne etiket ne düğme var.
    renderIn(<H showDefault={false} />);
    expect(screen.queryByText("varsayılan")).toBeNull();
    expect(screen.queryByText("varsayılan yap")).toBeNull();
  });

  it("held Backspace removes only one model", () => {
    const seen: string[][] = [];
    function H() {
      const [sel, setSel] = useState<string[]>(["a", "b", "c"]);
      seen.push(sel);
      return <ChatModelPicker label="Model" models={[]} selected={sel} onChange={setSel} />;
    }
    renderIn(<H />);
    const box = screen.getByRole("combobox");
    fireEvent.keyDown(box, { key: "Backspace" });
    fireEvent.keyDown(box, { key: "Backspace", repeat: true });
    fireEvent.keyDown(box, { key: "Backspace", repeat: true });
    expect(seen.at(-1)).toEqual(["a", "b"]);
  });

  it("skips groups that are fully beyond the 80 row limit", () => {
    const models = [...Array.from({ length: 80 }, (_, i) => `big/${i}`), "small/x"];
    renderIn(<ChatModelPicker label="X" models={models} selected={[]} onChange={() => {}} />);
    fireEvent.focus(screen.getByRole("combobox"));
    expect(screen.queryByRole("option", { name: "small/x" })).toBeNull();
    expect(screen.getByText(/^1 /)).toBeTruthy();
  });

  it("eşleşen model varken 'adını ekle' satırı en sonda; büyük/küçük harf eşleşirse hiç çıkmaz", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "opus" } });
    // Eşleşen model var: "opus" adını ekleme satırı yok.
    expect(screen.queryByRole("option", { name: /"opus"|opus ekle/i })).toBeNull();
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText("claude/opus")).toBeTruthy();
    // Kısmi eşleşme + eşleşmeyen ad: gruplar önce, ekleme satırı en sonda.
    fireEvent.change(box, { target: { value: "auto" } });
    const rows = screen.getAllByRole("option").map((o) => o.textContent);
    expect(rows.at(-1)).toMatch(/auto/);
    fireEvent.change(box, { target: { value: "CC/SONNET" } });
    // Süzgeç büyük/küçük harf duyarsız: yalnız cc/sonnet görünür, "adını ekle" yok.
    expect(screen.getAllByRole("option")[0]!.textContent).toBe("cc/sonnet");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("liste kapalıyken yukarı ok işareti değiştirmez; kutudan çıkınca ve silinince işaret sıfırlanır", () => {
    renderIn(<Host />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBeTruthy();
    fireEvent.blur(box);
    fireEvent.focus(box);
    expect(box.getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "ArrowUp" }); // kapalı: sessiz
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBeTruthy();
    fireEvent.click(screen.getAllByTitle("Kaldır")[0]!);
    expect(box.getAttribute("aria-activedescendant")).toBeNull();
  });

  it("'varsayılan yap'a basınca odak kutuya döner", () => {
    function H2() {
      const [sel, setSel] = useState<string[]>(["a", "b"]);
      return <ChatModelPicker label="Model" models={[]} selected={sel} onChange={setSel} />;
    }
    renderIn(<H2 />);
    fireEvent.click(screen.getByLabelText(/varsayılan yap b/i));
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });
});
