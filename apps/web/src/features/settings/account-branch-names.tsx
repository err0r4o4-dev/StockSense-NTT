import { apiRequest } from "../../lib/api";
import { readBranchChoicePage } from "../locations/branch-choice-contract";
import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";

const pageSize = 21;
const maximumOffset = 100_000;

export async function resolveAccountBranchNames(organizationId: string, branchIds: string[], signal: AbortSignal) {
  const names = new Map<string, string>();
  for (let offset = 0; offset <= maximumOffset && branchIds.some((id) => !names.has(id)); offset += pageSize) {
    const page = readBranchChoicePage(await apiRequest<unknown>(`/branches?limit=${pageSize}&offset=${offset}`, { organizationId, signal }), organizationId);
    if (page.items.length > pageSize) throw new Error("Invalid branch page.");
    for (const branch of page.items) {
      if (names.has(branch.id)) throw new Error("Invalid branch pagination.");
      names.set(branch.id, branch.name);
    }
    if (page.items.length < pageSize) break;
  }
  return Object.fromEntries(branchIds.filter((id) => names.has(id)).map((id) => [id, names.get(id)!]));
}

/** Displays a branch's current tenant-owned name, or a truthful unavailable label. */
export function BranchIdentity({ id }: { id: string }) {
  const { organizationId } = useOrganization();
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["branch-identity", organizationId, id],
    enabled: Boolean(organizationId && id), retry: false,
    queryFn: ({ signal }) => resolveAccountBranchNames(organizationId, [id], signal),
  });
  if (!query.isSuccess || query.fetchStatus !== "idle" || !query.data[id]) return <>{t("Branch name unavailable")}</>;
  return <>{query.data[id]}</>;
}
