import { ReactNode, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { PolicyConsentFields } from "@/components/legal/PolicyConsentFields";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { PolicyConsent, acceptPoliciesArgs, fullConsent, hasAcceptedCurrent, noConsent } from "@/lib/legal";
import { applyPendingSignupConsent } from "@/lib/policyConsent";

// Accounts that have accepted the current versions, so moving between pages does not ask the database again.
const accepted = new Set<string>();

type Status = "checking" | "accepted" | "needed";

// Signup records both acceptances. Accounts without them (Google signups that skipped the boxes, accounts made before
// the documents existed, or after a document changed) are asked once here before using the app. If the check itself
// fails (for example the database is unreachable), the app is not blocked: this is a consent prompt, the data rules
// are enforced by the database either way.
export const PolicyGate = ({ children }: { children: ReactNode }) => {
  const { user, signOut } = useAuth();
  const userId = user?.id;
  const [status, setStatus] = useState<Status>(userId && accepted.has(userId) ? "accepted" : "checking");
  const [consent, setConsent] = useState<PolicyConsent>(noConsent());
  const [showError, setShowError] = useState(false);
  const [saving, setSaving] = useState(false);

  const check = useCallback(async () => {
    if (!userId) return;
    if (accepted.has(userId)) { setStatus("accepted"); return; }
    await applyPendingSignupConsent();
    const { data, error } = await supabase.from("policy_acceptances").select("document, version").eq("user_id", userId);
    if (error) { setStatus("accepted"); return; }
    if (hasAcceptedCurrent(data)) { accepted.add(userId); setStatus("accepted"); return; }
    setStatus("needed");
  }, [userId]);

  useEffect(() => { check(); }, [check]);

  const accept = async () => {
    if (!fullConsent(consent)) { setShowError(true); return; }
    setSaving(true);
    const { error } = await supabase.rpc("accept_platform_policies", acceptPoliciesArgs());
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    if (userId) accepted.add(userId);
    setStatus("accepted");
  };

  if (status === "accepted") return <>{children}</>;
  if (status === "checking") {
    return <div className="min-h-screen flex items-center justify-center"><div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" /></div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <main className="w-full max-w-lg animate-fade-in">
        <Logo />
        <div className="mt-8 glass-card rounded-2xl p-6 md:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10"><ShieldCheck className="h-6 w-6 text-primary" /></div>
          <h1 className="mt-4 font-display text-2xl font-bold">Before you continue</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Please read and accept the PitchBridge Terms of Service and Privacy Policy. They explain how the platform works, what is expected of you,
            and how your information is used and protected. You only need to do this once for each version.
          </p>
          <div className="mt-5">
            <PolicyConsentFields value={consent} onChange={c => { setConsent(c); setShowError(false); }} idPrefix="gate" showError={showError} />
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button onClick={accept} disabled={saving} className="bg-gradient-primary">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Accept and continue
            </Button>
            <Button variant="ghost" onClick={signOut} disabled={saving}>Sign out</Button>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground"><Link to="/" className="hover:text-foreground">← Back to home</Link></p>
      </main>
    </div>
  );
};
