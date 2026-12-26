// @vitest-environment happy-dom
// Yeni bölüm formunda yapay zekâ: istek kutusu, bekleme, vazgeçme, hata ve öneri listesi. Sahte uç; gerçek çağrı yok.
import type { DialogueAssistRequest, DialogueSuggestion } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, renderHook, screen, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiyalogYardimcisi } from "../../src/app/studio/dialogue-assist.tsx";
import { useAssist } from "../../src/app/studio/dialogue-proposal.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { EMPTY_DIALOGUE, type DialogueChoices, type DialogueDraft } from "../../src/lib/dialogue-draft.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const choices: DialogueChoices = { cast: [], series: [] };
const two = [{ characterId: "", name: "Ada" }, { characterId: "", name: "Bo" }];

let bodies: DialogueAssistRequest[];
let answer: (body: DialogueAssistRequest, signal: AbortSignal) => Promise<Response>;
const result = (suggestions: DialogueSuggestion[], elements: unknown[] = []) => async () => json({ mode: "revise", suggestions, elements, seconds: 21, costUsd: 0.01 });

beforeEach(() => {
  bodies = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as DialogueAssistRequest;
    bodies.push(body);
    return answer(body, init.signal!);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let value: DialogueDraft;
function Harness({ start }: { start: DialogueDraft }) {
  const [draft, setDraft] = useState(start);
  value = draft;
  return (
    <>
      <textarea aria-label="taslak" value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
      <DiyalogYardimcisi value={draft} onChange={setDraft} choices={choices} />
    </>
  );
}
const show = (over: Partial<DialogueDraft> = {}) => renderIn(<Harness start={{ ...EMPTY_DIALOGUE, cast: two, ...over }} />);
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const write = (label: string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const request = (mode: "compose" | "revise") => tr(`dialogue-assist.request.${mode}`);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-part=oneri-satiri]")];
const panel = () => document.querySelector<HTMLElement>("[data-part=oneri]");

async function ask(mode: "compose" | "revise", text: string) {
  await press(tr(`dialogue-assist.${mode}`));
  write(request(mode), text);
  await press(tr("dialogue-assist.send"));
}

const composed: DialogueSuggestion[] = [
  { kind: "added", line: { id: "l1", speaker: "sp1", text: "Merhaba." }, reason: "açılış" },
  { kind: "added", line: { id: "l2", speaker: "sp2", text: "Selam.", note: "kısa" }, reason: "" },
];

describe("boş taslak", () => {
  it("yazdırılan ilk taslak da önce öneridir: tek tek ya da hepsi kabul edilir, geri alınır, kapatılır", async () => {
    answer = result(composed, [{ id: "e1", kind: "list", text: "Gündem", items: ["a", "b"] }]);
    show();
    await press(tr("dialogue-assist.compose"));
    expect(document.activeElement).toBe(screen.getByLabelText(request("compose")));
    expect(button(tr("dialogue-assist.send")).disabled).toBe(true);
    write(request("compose"), "selamlaşsınlar");
    write(tr("dialogue-assist.seconds"), "4");
    expect(screen.getByText(tr("dialogue-assist.need.seconds"))).toBeTruthy();
    expect(button(tr("dialogue-assist.send")).disabled).toBe(true);
    write(tr("dialogue-assist.seconds"), "20");
    await press(tr("dialogue-assist.send"));
    expect(bodies[0]).toMatchObject({ mode: "compose", request: "selamlaşsınlar", targetSec: 20, noteLang: "tr" });

    expect(value.text).toBe("");
    expect(document.activeElement!.textContent).toBe(tr("dialogue-assist.title"));
    expect(panel()!.textContent).toContain(tr("dialogue-assist.lengthFirst", { sec: 21 }));
    expect(panel()!.textContent).toContain("açılış");
    expect(panel()!.textContent).toContain("kısa");
    expect(rows().map((r) => r.dataset.kind)).toEqual(["added", "added", "element"]);

    const first = `${tr("dialogue-assist.line", { n: 1 })} · Ada`;
    await press(tr("dialogue-assist.acceptNamed", { what: first }));
    expect(value.text).toBe("Ada: Merhaba.");
    await press(tr("dialogue-assist.undoNamed", { what: first }));
    expect(value.text).toBe("");
    await press(tr("dialogue-assist.acceptNamed", { what: "Gündem" }));
    expect(value.elements).toHaveLength(1);
    await press(tr("dialogue-assist.undoNamed", { what: "Gündem" }));
    expect(value.elements).toHaveLength(0);

    await press(tr("dialogue-assist.acceptAll"));
    expect(value.text).toBe("Ada: Merhaba.\nBo: Selam.");
    expect(value.elements).toHaveLength(1);
    expect(panel()!.textContent).toContain(tr("dialogue-assist.length", { sec: 21, now: 5 }));
    expect(button(tr("dialogue-assist.acceptAll")).disabled).toBe(true);
    await press(tr("dialogue-assist.close"));
    expect(panel()).toBeNull();
    expect(value.text).toBe("Ada: Merhaba.\nBo: Selam.");
  });

  it("konuşan seçilmeden kullanılamaz; nedeni yazar", () => {
    show({ cast: [{ characterId: "", name: "" }] });
    expect(button(tr("dialogue-assist.compose")).disabled).toBe(true);
    expect(screen.getByText(tr("dialogue-assist.need.speakers"))).toBeTruthy();
  });
});

describe("yazılmış diyalog", () => {
  const start = { text: "Ada: Bir.\nBo: İki.\nAda: Üç." };
  const revised: DialogueSuggestion[] = [
    { kind: "changed", line: { id: "l1", speaker: "sp1", text: "Yeni bir." }, oldText: "Bir.", reason: "daha esprili" },
    { kind: "note", line: { id: "l2", speaker: "sp2", text: "İki.", note: "anlamı" }, reason: "" },
    { kind: "removed", line: { id: "l3", speaker: "sp1", text: "Üç." }, reason: "tekrar" },
  ];

  it("seçilen replikler sorulur; eski ve yeni yan yana; elle değişen satırın üstüne yazılmaz; vazgeçince taslak durur", async () => {
    answer = result(revised);
    show({ ...start, notes: { "Bo: İki.#1": "eski not" } });
    await press(tr("dialogue-assist.revise"));
    write(request("revise"), "kısalt");
    // "Seçtiklerim" seçilince en az bir replik gerekir.
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: tr("dialogue-assist.scope.some") })));
    expect(screen.getByText(tr("dialogue-assist.need.selection"))).toBeTruthy();
    expect(button(tr("dialogue-assist.send")).disabled).toBe(true);
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    fireEvent.click(boxes[1]!);
    await press(tr("dialogue-assist.send"));
    expect(bodies[0]).toMatchObject({ mode: "revise", selectedIds: ["l1"], targetSec: 5 });

    expect(value.text).toBe(start.text);
    expect(rows().map((r) => r.dataset.kind)).toEqual(["changed", "note", "removed"]);
    expect(rows()[0]!.textContent).toContain(`${tr("dialogue-assist.old")}: Bir.`);
    expect(rows()[0]!.textContent).toContain(`${tr("dialogue-assist.new")}: Yeni bir.`);
    expect(rows()[1]!.textContent).toContain(`${tr("dialogue-assist.oldNote")}: eski not`);
    expect(rows()[1]!.textContent).toContain("anlamı");

    // Elle değişen satır: öneri uygulanamaz.
    write("taslak", "Ada: Bir!\nBo: İki.\nAda: Üç.");
    expect(within(rows()[0]!).getByText(tr("dialogue-assist.stale"))).toBeTruthy();
    expect((within(rows()[0]!).getByRole("button") as HTMLButtonElement).disabled).toBe(true);
    await press(tr("dialogue-assist.acceptAll"));
    expect(value.text).toBe("Ada: Bir!\nBo: İki.");
    expect(value.notes).toEqual({ "Bo: İki.#1": "anlamı" });
    await press(tr("dialogue-assist.undoNamed", { what: `${tr("dialogue-assist.line", { n: 3 })} · Ada` }));
    expect(value.text).toBe("Ada: Bir!\nBo: İki.\nAda: Üç.");
    await press(tr("dialogue-assist.close"));
    expect(value.text).toBe("Ada: Bir!\nBo: İki.\nAda: Üç.");
  });

  it("eklenen repliğin yeri adında yazar: en başa ya da bir replikten sonra", async () => {
    answer = result([
      { kind: "added", line: { id: "l2", speaker: "sp2", text: "Önce." }, reason: "" },
      { kind: "unchanged", line: { id: "l1", speaker: "sp1", text: "Bir." } },
      { kind: "added", line: { id: "l3", speaker: "sp2", text: "Sonra." }, reason: "" },
    ]);
    show({ text: "Ada: Bir." });
    await ask("revise", "ekle");
    expect(button(tr("dialogue-assist.acceptNamed", { what: `${tr("dialogue-assist.atStart")} · Bo` }))).toBeTruthy();
    await press(tr("dialogue-assist.acceptNamed", { what: `${tr("dialogue-assist.after", { n: 1 })} · Bo` }));
    expect(value.text).toBe("Ada: Bir.\nBo: Sonra.");
  });

  it("değişiklik yoksa söyler; hiçbiri kabul edilmeden vazgeçilir", async () => {
    answer = result([{ kind: "unchanged", line: { id: "l1", speaker: "sp1", text: "Bir." } }]);
    show({ text: "Ada: Bir." });
    await ask("revise", "bak");
    expect(panel()!.textContent).toContain(tr("dialogue-assist.none"));
    expect(screen.queryByRole("button", { name: tr("dialogue-assist.acceptAll") })).toBeNull();
    await press(tr("dialogue-assist.close"));
    answer = result(revised.slice(0, 1));
    await ask("revise", "bak");
    await press(tr("dialogue-assist.discard"));
    expect(value.text).toBe("Ada: Bir.");
  });
});

describe("bekleme ve hata", () => {
  it("beklerken ikinci istek gitmez; vazgeçince gelen cevap yok sayılır", async () => {
    let finish!: (response: Response) => void;
    answer = () => new Promise((resolve) => { finish = resolve; });
    show();
    await ask("compose", "x");
    expect(screen.getByText(tr("dialogue-assist.waiting"))).toBeTruthy();
    expect(button(tr("dialogue-assist.send")).disabled).toBe(true);
    await press(tr("common.cancel"));
    await act(async () => finish(json({ suggestions: composed, elements: [], seconds: 1 })));
    expect(panel()).toBeNull();
    expect(screen.queryByText(tr("dialogue-assist.waiting"))).toBeNull();
    expect(bodies).toHaveLength(1);
  });

  it("sunucunun nedenini, yoksa genel hatayı gösterir ve yeniden denenir", async () => {
    answer = async () => json({ error: "Kullanılamadı." }, 400);
    show();
    await ask("compose", "x");
    expect(screen.getByRole("alert").textContent).toBe("Kullanılamadı.");
    for (const failing of [async () => new Response("bozuk", { status: 500 }), async () => json({}), async () => { throw new TypeError("ağ"); }]) {
      answer = failing;
      await press(tr("dialogue-assist.send"));
      expect(screen.getByRole("alert").textContent).toBe(tr("dialogue-assist.failed"));
    }
    answer = result(composed);
    await press(tr("dialogue-assist.send"));
    expect(panel()).toBeTruthy();
  });

  it("istek aynı anda iki kez gitmez; iptal edilen ağ hatası ve kapanan ekran sessizdir", async () => {
    const seen: AbortSignal[] = [];
    answer = (_body, signal) => {
      seen.push(signal);
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("abort"))));
    };
    const hook = renderHook(() => useAssist(), { wrapper: ({ children }: { children: ReactNode }) => <LocaleProvider locale="tr">{children}</LocaleProvider> });
    const body = { mode: "compose", request: "x", noteLang: "tr", targetSec: 30 } as DialogueAssistRequest;
    let first!: Promise<unknown>;
    await act(async () => {
      first = hook.result.current.ask(body);
      await expect(hook.result.current.ask(body)).resolves.toBeUndefined();
    });
    expect(bodies).toHaveLength(1);
    await act(async () => hook.result.current.cancel());
    await expect(first).resolves.toBeUndefined();
    expect(hook.result.current.error).toBe("");
    act(() => void hook.result.current.ask(body));
    hook.unmount();
    expect(seen.map((signal) => signal.aborted)).toEqual([true, true]);
  });
});
