import { useEffect, useRef } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../../lib/api";
import { useLocationCreationAccess } from "./location-creation-access";
import { confirmLocationCreation, locationCreationDefinitions, type LocationCreationInput, type LocationCreationNoun } from "./location-creation-contract";

type Attempt = { input: LocationCreationInput; subject: string; key: string; uncertain: boolean };

export function useLocationCreationRecovery(organizationId: string, noun: LocationCreationNoun, access: ReturnType<typeof useLocationCreationAccess>, onConfirmed: () => void) {
  const client = useQueryClient();
  const attemptKey = ["location-creation-attempt", organizationId, noun];
  const mutationKey = ["location-creation", organizationId, noun];
  const recovery = useQuery<Attempt | null>({ queryKey: attemptKey, queryFn: () => null, initialData: null, enabled: false, gcTime: Infinity });
  const pending = useIsMutating({ mutationKey, exact: true });
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const permitted = (attempt: Attempt) => access.canSubmit(noun === "location" ? attempt.input.branch_id : undefined, attempt.subject);
  const clear = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, null); };
  const retain = (attempt: Attempt) => { if (client.getQueryData<Attempt | null>(attemptKey)?.key === attempt.key) client.setQueryData(attemptKey, { ...attempt, uncertain: true }); };
  const mutation = useMutation({
    mutationKey, retry: false,
    mutationFn: async (attempt: Attempt) => {
      if (!permitted(attempt)) throw new Error("Current branch/location creation permission is required.");
      const saved = await apiRequest<unknown>(`/${locationCreationDefinitions[noun].resource}`, { method: "POST", body: attempt.input, organizationId, idempotencyKey: attempt.key });
      confirmLocationCreation(noun, saved, organizationId, attempt.input);
    },
    onSuccess: (_result, attempt) => {
      inFlight.current = false;
      if (mounted.current && permitted(attempt)) { clear(attempt); onConfirmed(); } else retain(attempt);
      void client.invalidateQueries({ queryKey: [locationCreationDefinitions[noun].resource, organizationId] });
    },
    onError: (error, attempt) => {
      inFlight.current = false;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) access.deny();
      const cached = client.getQueryData<Attempt | null>(attemptKey);
      const uncertain = attempt.uncertain || (cached?.key === attempt.key && cached.uncertain);
      const rejected = !uncertain && error instanceof ApiError && ((error.status === 409 && error.code === "conflict") || (error.status === 422 && error.code === "validation_error"));
      if (rejected) clear(attempt); else retain(attempt);
    },
  });
  const send = (attempt: Attempt) => {
    if (!mounted.current || inFlight.current || !permitted(attempt) || client.isMutating({ mutationKey, exact: true }) > 0) return;
    const cached = client.getQueryData<Attempt | null>(attemptKey);
    if (cached && cached.key !== attempt.key) return;
    const current = { ...attempt, uncertain: attempt.uncertain || Boolean(cached?.uncertain) };
    inFlight.current = true;
    client.setQueryData(attemptKey, current);
    mutation.mutate(current);
  };
  const working = mutation.isPending || pending > 0;
  return {
    attempt: recovery.data, working, locked: Boolean(recovery.data) || working,
    uncertain: Boolean(recovery.data) && !working, rejected: mutation.isError && !recovery.data, confirmed: mutation.isSuccess && !recovery.data,
    retryAllowed: Boolean(recovery.data && permitted(recovery.data)),
    submit: (input: LocationCreationInput) => {
      const authority = access.current();
      if (authority && !client.getQueryData(attemptKey)) send({ input: { ...input }, subject: authority.subject, key: crypto.randomUUID(), uncertain: false });
    },
    retry: () => { const attempt = client.getQueryData<Attempt | null>(attemptKey); if (attempt) send({ ...attempt, uncertain: true }); },
  };
}
