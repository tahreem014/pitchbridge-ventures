import { Link } from "react-router-dom";
import { ClipboardCheck, UserRoundPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IdentityNotice } from "@/components/identity/VerificationStatus";
import { useMyVerification } from "@/hooks/useIdentityVerification";
import { useProfileCompletion } from "@/hooks/useProfileCompletion";
import { cn } from "@/lib/utils";
import type { MyVerification } from "@/lib/identityVerification";
import { GAP_INFO, ProfileGap, profileLink } from "@/lib/profileCompletion";

// Shown instead of the new-pitch form while the profile & identity form is incomplete.
export const ProfileRequiredCard = ({ missing, verification }: { missing: ProfileGap[]; verification: MyVerification }) => {
  const rejected = missing.includes("identity") && verification.status === "rejected";
  return (
    <Card className="glass-card p-6 md:p-8">
      <div className="text-center">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
          <ClipboardCheck className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 className="mt-4 font-display text-xl font-semibold">Complete your profile to publish</h2>
        <p className="mt-2 text-sm text-muted-foreground max-w-lg mx-auto">
          Before your first pitch goes live, complete your entrepreneur profile and identity form. Investors see your profile on your public
          microsite; your CNIC stays private. After that you can publish pitches normally.
        </p>
      </div>
      {missing.length > 0 && (
        <div className="mt-5 mx-auto max-w-md rounded-xl border border-border p-4">
          <p className="text-sm font-medium">Still needed:</p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground list-disc pl-5" aria-label="Still needed">
            {missing.map(g => <li key={g}>{GAP_INFO[g].label}</li>)}
          </ul>
          {rejected && (
            <p className="mt-3 text-sm">
              Your last identity submission was not approved{verification.rejectionReason ? <>: <span className="font-medium">{verification.rejectionReason}</span></> : "."} Submit it again.
            </p>
          )}
        </div>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild variant="outline"><Link to="/app/ideas">Back to my ideas</Link></Button>
        <Button asChild className="bg-gradient-primary">
          <Link to={profileLink(missing, "/app/ideas/new")}><UserRoundPen className="h-4 w-4 mr-1.5" /> Complete my profile</Link>
        </Button>
      </div>
    </Card>
  );
};

// The reminder on My Ideas: what is still missing, or (once complete) the identity status line.
export const MyProfileNotice = ({ className }: { className?: string }) => {
  const state = useProfileCompletion();
  const identity = useMyVerification();
  if (state.loading) return null;
  if (state.error || state.completion.complete) return <IdentityNotice state={identity} className={className} />;
  const { missing } = state.completion;
  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm", className)} role="status">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <ClipboardCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
        <span>
          Complete your profile and identity form to publish new pitches.
          {missing.length > 0 && <> Still needed: {missing.map(g => GAP_INFO[g].label.toLowerCase()).join("; ")}.</>}
        </span>
      </div>
      <Button asChild size="sm" className="bg-gradient-primary"><Link to={profileLink(missing)}>Complete profile</Link></Button>
    </div>
  );
};
