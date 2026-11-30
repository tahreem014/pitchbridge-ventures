import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { CheckCircle2, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  POLICY_DOCUMENTS, POLICY_PATHS, POLICY_TITLES, POLICY_VERSIONS, PolicyAcceptance, currentAcceptance, formatPolicyDate,
} from "@/lib/legal";

// "30 Nov 2026 at 9:00 AM"; nothing rather than a crash if the date cannot be read.
const acceptedOn = (iso: string | null | undefined) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? format(date, "d MMM yyyy 'at' p") : "";
};

// On the profile page: both documents, the version in force, and when this person accepted it.
export const PolicyAcceptanceCard = ({ userId }: { userId: string | undefined }) => {
  const [rows, setRows] = useState<PolicyAcceptance[] | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase.from("policy_acceptances").select("document, version, accepted_at, source").eq("user_id", userId)
      .then(({ data }) => { if (!cancelled) setRows(data ?? []); }, () => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, [userId]);

  return (
    <Card className="glass-card p-6 md:p-8">
      <h3 className="font-display text-lg font-semibold">Terms and privacy</h3>
      <p className="mt-1 text-sm text-muted-foreground">The documents you agreed to when you joined PitchBridge. You can read them at any time.</p>
      <ul className="mt-4 divide-y divide-border">
        {POLICY_DOCUMENTS.map(doc => {
          const accepted = currentAcceptance(rows, doc);
          return (
            <li key={doc} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                <div>
                  <Link to={POLICY_PATHS[doc]} className="font-medium hover:text-primary">{POLICY_TITLES[doc]}</Link>
                  <div className="text-xs text-muted-foreground">Version of {formatPolicyDate(POLICY_VERSIONS[doc])}</div>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                {rows === null ? "…" : accepted
                  ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Accepted {acceptedOn(accepted.accepted_at)}</span>
                  : "Not accepted yet"}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
