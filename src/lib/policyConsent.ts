import { supabase } from "@/integrations/supabase/client";
import { POLICY_VERSIONS, acceptPoliciesArgs, signupConsentMetadata } from "@/lib/legal";

const KEY = "pitchbridge:signup-consent";

// Google sign-up cannot carry the signup checkboxes, so the accepted versions are kept across the redirect and
// recorded once the new session exists (like the account type in signupRole.ts).
export const rememberSignupConsent = () => {
  try { sessionStorage.setItem(KEY, JSON.stringify(signupConsentMetadata())); } catch { /* storage unavailable */ }
};

export const forgetSignupConsent = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
};

// Records the remembered consent, if any, and only if it was given for the current versions.
export const applyPendingSignupConsent = async () => {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
  if (!raw) return;
  try {
    const saved = JSON.parse(raw) as { terms_version?: string; privacy_version?: string };
    if (saved.terms_version !== POLICY_VERSIONS.terms_of_service || saved.privacy_version !== POLICY_VERSIONS.privacy_policy) return;
  } catch {
    return;
  }
  const { error } = await supabase.rpc("accept_platform_policies", acceptPoliciesArgs());
  if (error) console.error("Could not record the accepted policies:", error.message);
};
