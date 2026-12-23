import type { AgentRole } from "@ys/core";
import type { MessageKey } from "./i18n";

/** Rolün kısa adı: "models.role.<rol>" metninin iki noktadan önceki kısmı. */
export function plainRoleName(role: AgentRole, t: (key: MessageKey) => string): string {
  return t(`models.role.${role}` as MessageKey).split(":")[0]!.trim();
}
