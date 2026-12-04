// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyState, OutputCard, ToolForm, WorkShell } from "../../src/ui/work-shell.tsx";
import { ProjectPicker } from "../../src/ui/project-picker.tsx";
import { StatusChip, type WorkStatus } from "../../src/ui/status-chip.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("shared studio UI", () => {
  it("creates a project with Enter without submitting the surrounding tool form", async () => {
    const submit = vi.fn();
    const onCreated = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => json({ project: { id: "p2", name: "New" } }, 201)));
    renderIn(<ToolForm onSubmit={submit}><ProjectPicker projects={[]} value="" onChange={vi.fn()} onCreated={onCreated} /></ToolForm>);
    const input = screen.getByLabelText("Proje adı");
    expect((document.querySelector('label[for="project-picker"]') as HTMLLabelElement | null)?.htmlFor).toBe(input.id);
    fireEvent.change(input, { target: { value: "New" } });
    const otherKey = new KeyboardEvent("keydown", { key: "n", bubbles: true, cancelable: true });
    input.dispatchEvent(otherKey);
    expect(otherKey.defaultPrevented).toBe(false);
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "p2", name: "New" }));
    expect(submit).not.toHaveBeenCalled();
  });

  it("creates a project inline, selects it and can return to the list", async () => {
    const onChange = vi.fn();
    const onCreated = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => json({ project: { id: "p2", name: "New" } }, 201)));
    const view = renderIn(<ProjectPicker projects={[{ id: "p1", name: "Existing" }]} value="p1" onChange={onChange} onCreated={onCreated} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeni proje" }));
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "p2", name: "New" }));
    expect(onChange).toHaveBeenCalledWith("p2");
    expect(screen.getByRole("combobox").textContent).toContain("Existing");
    fireEvent.click(screen.getByRole("button", { name: "Yeni proje" }));
    fireEvent.click(screen.getByRole("button", { name: "İptal" }));
    view.unmount();
  });

  it("starts with inline creation when empty and reports API and network errors", async () => {
    const onChange = vi.fn();
    const onCreated = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "rejected" }, 400)));
    renderIn(<ProjectPicker projects={[]} value="" onChange={onChange} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "No" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("rejected");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    cleanup();
    renderIn(<ProjectPicker projects={[]} value="" onChange={onChange} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "No" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
  });

  it("uses the localized fallback when the create response has no project", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 201)));
    renderIn(<ProjectPicker projects={[]} value="" onChange={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "No" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
  });

  it("renders shared shell pieces and every status chip state", () => {
    renderIn(<WorkShell><ToolForm aria-label="Tool"><button>Submit</button></ToolForm><OutputCard>Output</OutputCard><EmptyState action={<button>New</button>}>Empty</EmptyState>{(["draft", "running", "waiting", "error", "stalled", "done"] as WorkStatus[]).map((status) => <StatusChip key={status} status={status} />)}</WorkShell>);
    expect(screen.getByRole("main")).toBeTruthy();
    expect(screen.getByRole("form", { name: "Tool" })).toBeTruthy();
    expect(screen.getByText("Output")).toBeTruthy();
    expect(screen.getByText("Empty")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();
    for (const status of ["Taslak", "Çalışıyor", "Onay bekliyor", "Hata", "Durdu", "Tamamlandı"]) expect(screen.getByText(status)).toBeTruthy();
  });
});
