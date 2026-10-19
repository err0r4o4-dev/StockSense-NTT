import { useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import { LoginScreen } from "./login";

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { setOrganizationId } = useOrganization();
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest("/me", { signal }) });
  const signedOut = !me.isPending && (me.isError || !me.data);
  useEffect(() => {
    if (!signedOut) return;
    setOrganizationId("");
    void client.cancelQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    client.getMutationCache().clear();
  }, [client, signedOut, setOrganizationId]);
  if (me.isPending) return <main className="login-page">Checking secure session…</main>;
  if (signedOut) return <LoginScreen />;
  return children;
}
