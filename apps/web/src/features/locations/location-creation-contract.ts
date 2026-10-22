import { z } from "zod";
import { branchChoiceSchema } from "./branch-choice-contract";

export type LocationCreationNoun = "branch" | "location";
export type LocationCreationInput = Record<string, string>;
const boundedText = (maximum: number) => z.string().min(1).refine((value) => Array.from(value).length <= maximum);
export const locationCreationDefinitions: Record<LocationCreationNoun, { title: string; resource: string; retry: string; schema: z.ZodType<LocationCreationInput>; blank: LocationCreationInput }> = {
  branch: { title: "Create branch", resource: "branches", retry: "Retry same branch creation", schema: z.object({ name: boundedText(120), code: boundedText(40) }), blank: { name: "", code: "" } },
  location: { title: "Create location", resource: "locations", retry: "Retry same location creation", schema: z.object({ branch_id: z.string().uuid(), name: boundedText(120), kind: z.enum(["shelf", "backroom", "warehouse"]) }), blank: { branch_id: "", name: "", kind: "" } },
};
const location = z.object({ id: z.string().uuid(), organization_id: z.string().uuid(), branch_id: z.string().uuid(), name: boundedText(120), kind: z.enum(["shelf", "backroom", "warehouse"]) });

export function confirmLocationCreation(noun: LocationCreationNoun, value: unknown, organizationId: string, input: LocationCreationInput) {
  const result = (noun === "branch" ? branchChoiceSchema : location).safeParse(value);
  if (!result.success || (result.data.organization_id !== undefined && result.data.organization_id !== organizationId)
    || Object.entries(input).some(([key, value]) => (result.data as Record<string, unknown>)[key] !== value)) throw new Error("Unconfirmed branch/location creation response.");
}
