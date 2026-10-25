import { Text } from "../../i18n/text";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app";
import { ApiError, apiRequest } from "../../lib/api";
import { LoginScreen } from "./login";
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../../i18n/provider";

export function SessionGate({ children }: { children: ReactNode }) {
  const { t: tr } = useI18n();
  const client = useQueryClient();
  const { setOrganizationId } = useOrganization();
  const [knownSubject, setKnownSubject] = useState<string | null>(null);
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiRequest("/me", { signal }) });
  const session = me.data as { subject?: unknown } | null | undefined;
  const subject = typeof session?.subject === "string" && session.subject.trim() ? session.subject : "";
  const denied = me.error instanceof ApiError && [401, 403].includes(me.error.status);
  const recoverable = me.isError && !denied;
  const signedOut = !me.isPending && !recoverable && (denied || !subject);
  const subjectChanged = !me.isError && knownSubject !== null && subject !== knownSubject;
  useEffect(() => {
    if (me.isPending || recoverable) return;
    if (signedOut || subjectChanged) {
      setOrganizationId("");
      void client.cancelQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      client.getMutationCache().clear();
    }
    setKnownSubject(subject || null);
  }, [client, signedOut, subjectChanged, subject, setOrganizationId, me.isPending, recoverable]);
  if (me.isPending) return <main className="login-page" role="status" aria-label={tr("Checking secure session…")}><LoaderCircle className="session-loading-icon" aria-hidden="true" size={32} /></main>;
  if (recoverable) return <main className="login-page"><section className="panel" role="alert"><p><Text value="Unable to check your session. Try again to continue." /></p><button type="button" className="button" disabled={me.isFetching} onClick={() => void me.refetch()}><Text value="Retry session check" /></button></section></main>;
  if (signedOut) return <LoginScreen />;
  if (subjectChanged) return <main className="login-page" role="status"><Text value="Refreshing account context…" /></main>;
  return children;
}
