import { z } from "zod";

const boundedText = (maximum: number) => z.string().min(1).refine((value) => Array.from(value).length <= maximum);
// Current branch GET rows omit organization_id; validate it if supplied, never invent it.
export const branchChoiceSchema = z.object({ id: z.string().uuid(), name: boundedText(120), code: boundedText(40), organization_id: z.string().uuid().optional() });
const page = z.object({ items: z.array(branchChoiceSchema).max(21) });

export function readBranchChoicePage(value: unknown, organizationId: string) {
  const result = page.safeParse(value);
  if (!result.success || result.data.items.some((item) => item.organization_id !== undefined && item.organization_id !== organizationId)
    || new Set(result.data.items.map((item) => item.id)).size !== result.data.items.length) throw new Error("Invalid branch choices.");
  return result.data;
}
