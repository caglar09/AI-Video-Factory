import { describe, expect, it, vi } from "vitest";
import type React from "react";

vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));

describe("character tool route", () => {
  it("links directly to the character studio instead of showing a dead-end tool spec", async () => {
    const { default: WorkKindPage } = await import("../../src/app/tools/[kind]/page.tsx");
    const page = await WorkKindPage({ params: Promise.resolve({ kind: "character" }) });
    const children = (page as React.ReactElement<{ children: React.ReactNode }>).props.children;
    const link = (children as React.ReactElement[])[2] as React.ReactElement<{ href: string }>;
    expect(link.props.href).toBe("/characters");
  });
});
