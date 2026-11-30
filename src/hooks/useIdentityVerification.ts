import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { isVerifiedEntrepreneur, loadMyVerification, MyVerification, NOT_SUBMITTED } from "@/lib/identityVerification";

export type MyVerificationState = {
  loading: boolean;
  // Set when the status could not be read; the database still enforces the publishing rule on its own.
  error: string | null;
  verification: MyVerification;
  reload: () => Promise<void>;
};

// The signed-in entrepreneur's own verification status.
export function useMyVerification(): MyVerificationState {
  const { user } = useAuth();
  const userId = user?.id;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<MyVerification>(NOT_SUBMITTED);

  const reload = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    try {
      setVerification(await loadMyVerification(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your verification status.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void reload(); }, [reload]);

  return { loading, error, verification, reload };
}

// Whether this entrepreneur currently has the public Verified badge. False while loading or when unknown.
export function useVerifiedEntrepreneur(userId: string | null | undefined): boolean {
  const [verified, setVerified] = useState(false);
  useEffect(() => {
    setVerified(false);
    if (!userId) return;
    let cancel = false;
    isVerifiedEntrepreneur(userId).then(v => { if (!cancel) setVerified(v); }, () => {});
    return () => { cancel = true; };
  }, [userId]);
  return verified;
}
