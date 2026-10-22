import { Text } from "../../i18n/text";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import { LoginScreen } from "./login";

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { setOrganizationId } = useOrganization();
  const [knownSubject, setKnownSubject] = useState<string | null>(null);
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest("/me", { signal }) });
  const session = me.data as { subject?: unknown } | null | undefined;
  const subject = typeof session?.subject === "string" && session.subject.trim() ? session.subject : "";
  const signedOut = !me.isPending && (me.isError || !subject);
  const subjectChanged = knownSubject !== null && subject !== knownSubject;
  useEffect(() => {
    if (signedOut || subjectChanged) {
      setOrganizationId("");
      void client.cancelQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      client.getMutationCache().clear();
    }
    setKnownSubject(subject || null);
  }, [client, signedOut, subjectChanged, subject, setOrganizationId]);
  if (me.isPending) return <main className="login-page"><Text value="Checking secure session…" /></main>;
  if (signedOut) return <LoginScreen />;
  if (subjectChanged) return <main className="login-page" role="status"><Text value="Refreshing account context…" /></main>;
  return children;
}
