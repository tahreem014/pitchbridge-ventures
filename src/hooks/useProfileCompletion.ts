import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { loadMyProfileCompletion, ProfileCompletion } from "@/lib/profileCompletion";

export type ProfileCompletionState = {
  loading: boolean;
  // Set when the answer could not be read; the database still enforces the publishing rule on its own.
  error: string | null;
  completion: ProfileCompletion;
  reload: () => Promise<void>;
};

const UNKNOWN: ProfileCompletion = { complete: false, missing: [] };

// Whether the signed-in entrepreneur's profile and identity form is complete enough to publish.
// Pass enabled = false where it is not needed (editing an existing pitch), so nothing is asked.
export function useProfileCompletion(enabled = true): ProfileCompletionState {
  const { user } = useAuth();
  const userId = user?.id;
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [completion, setCompletion] = useState<ProfileCompletion>(UNKNOWN);

  const reload = useCallback(async () => {
    if (!enabled || !userId) { setLoading(false); return; }
    setLoading(true);
    try {
      setCompletion(await loadMyProfileCompletion());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check your profile.");
    } finally {
      setLoading(false);
    }
  }, [enabled, userId]);

  useEffect(() => { void reload(); }, [reload]);

  return { loading, error, completion, reload };
}
