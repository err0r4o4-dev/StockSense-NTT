import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { z } from "zod";
import { apiRequest } from "../../lib/api";

const membership = z.object({
  id: z.string().uuid().optional(), organization_id: z.string().uuid(), name: z.string().min(1),
  role: z.enum(["organization_admin", "purchasing_manager", "branch_manager", "inventory_operator", "viewer"]),
  branch_ids: z.array(z.string().uuid()).max(500),
});
const snapshot = z.object({ subject: z.string().refine((value) => Boolean(value.trim())), memberships: z.array(membership).max(500) }).refine((value) =>
  new Set(value.memberships.map((item) => item.organization_id)).size === value.memberships.length
  && value.memberships.every((item) => (!item.id || item.id === item.organization_id) && new Set(item.branch_ids).size === item.branch_ids.length));

export function useLocationCreationAccess(organizationId: string) {
  const client = useQueryClient();
  const refreshSequence = useRef(0);
  const denialKey = ["location-creation-access-denied", organizationId];
  const denial = useQuery({ queryKey: denialKey, queryFn: () => 0, initialData: 0, enabled: false, gcTime: Infinity });
  const query = useQuery({ queryKey: ["me"], enabled: Boolean(organizationId), retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => apiRequest<unknown>("/me", { signal }), select: (value) => snapshot.parse(value) });
  const current = () => {
    if (!organizationId || (client.getQueryData<number>(denialKey) ?? 0) > 0) return undefined;
    const state = client.getQueryState(["me"]);
    if (state?.status !== "success" || state.fetchStatus !== "idle") return undefined;
    const result = snapshot.safeParse(state.data);
    if (!result.success) return undefined;
    const membership = result.data.memberships.find((item) => item.organization_id === organizationId);
    return membership?.role === "organization_admin" ? { subject: result.data.subject, branches: membership.branch_ids } : undefined;
  };
  const canSubmit = (branchID?: string, subject?: string) => {
    const access = current();
    return Boolean(access && (!subject || subject === access.subject) && (!branchID || access.branches.length === 0 || access.branches.includes(branchID)));
  };
  return {
    current, canSubmit, allowed: Boolean(current()), denied: denial.data > 0, checking: query.isPending || query.fetchStatus !== "idle", error: query.isError,
    deny: () => { client.setQueryData<number>(denialKey, (value = 0) => value + 1); },
    refresh: async () => {
      const sequence = ++refreshSequence.current;
      const generation = client.getQueryData<number>(denialKey);
      const before = snapshot.safeParse(client.getQueryData(["me"]));
      try {
        // Read authority directly so a transient permission-refresh failure cannot
        // put SessionGate's shared identity query into an error state.
        const fresh = await apiRequest<unknown>("/me");
        const parsed = snapshot.safeParse(fresh);
        const live = snapshot.safeParse(client.getQueryData(["me"]));
        if (parsed.success
          && parsed.data.memberships.some((item) => item.organization_id === organizationId && item.role === "organization_admin")
          && sequence === refreshSequence.current
          && client.getQueryData<number>(denialKey) === generation
          && (!before.success || before.data.subject === parsed.data.subject)
          && (!live.success || live.data.subject === parsed.data.subject)) {
          client.setQueryData(["me"], fresh);
          client.setQueryData(denialKey, 0);
        }
      } catch { /* Failed or ambiguous access reads retain denial and the original attempt. */ }
    },
  };
}
