import { z } from "zod";

const membershipsSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), role: z.string().optional() })).max(500) });

export function stockAccess(snapshot: unknown, organizationId: string) {
  const parsed = membershipsSchema.safeParse(snapshot);
  if (!parsed.success || new Set(parsed.data.items.map((item) => item.id)).size !== parsed.data.items.length) return false;
  const role = parsed.data.items.find((item) => item.id === organizationId)?.role;
  return Boolean(role && ["organization_admin", "branch_manager", "inventory_operator"].includes(role));
}
