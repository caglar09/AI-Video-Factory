import { describe, expect, it } from "vitest";
import { plainRoleName } from "../../src/lib/role-name.ts";

describe("plainRoleName", () => {
  it("rolü açıklamasının iki noktadan önceki kısmıyla adlandırır", () => {
    expect(plainRoleName("art-director", () => "Sanat yönetmeni: görsel stil")).toBe("Sanat yönetmeni");
  });
});
