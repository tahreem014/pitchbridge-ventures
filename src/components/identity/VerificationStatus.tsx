import { Link } from "react-router-dom";
import { AlertTriangle, BadgeCheck, Clock, ShieldAlert, XCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { badgeShowing, MyVerification, STATUS_LABELS, VerificationStatus } from "@/lib/identityVerification";
import { useMyVerification, type MyVerificationState } from "@/hooks/useIdentityVerification";

const STYLE: Record<VerificationStatus, { icon: LucideIcon; pill: string; iconBox: string }> = {
  not_submitted: { icon: ShieldAlert, pill: "bg-muted text-muted-foreground", iconBox: "bg-muted text-muted-foreground" },
  pending: { icon: Clock, pill: "bg-warning/15 text-warning-foreground", iconBox: "bg-warning/15 text-warning" },
  verified: { icon: BadgeCheck, pill: "bg-accent/10 text-accent", iconBox: "bg-accent/10 text-accent" },
  rejected: { icon: XCircle, pill: "bg-destructive/10 text-destructive", iconBox: "bg-destructive/10 text-destructive" },
};

// Section 4 of the entrepreneur profile form, where the CNIC is submitted.
export const IDENTITY_LINK = "/app/profile?section=identity";

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";

export const StatusPill = ({ status, className }: { status: VerificationStatus; className?: string }) => (
  <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", STYLE[status].pill, className)}>
    {STATUS_LABELS[status]}
  </span>
);

const describe = (v: MyVerification, profileName: string | null | undefined): string => {
  switch (v.status) {
    case "not_submitted":
      return "Not submitted yet. Publishing a pitch needs a submitted CNIC: your CNIC number and three photos. Submitting does not make you verified; a reviewer checks them first.";
    case "pending":
      return `Submitted on ${day(v.submittedAt)}. A PitchBridge reviewer checks it by hand and you will get a notification with the result. With the rest of your profile complete you can publish pitches meanwhile; the Verified badge appears only after approval.`;
    case "verified":
      return badgeShowing(v, profileName)
        ? `Verified on ${day(v.reviewedAt)}. The Verified badge shows next to "${v.verifiedName}" on your pitches and your public microsite.`
        : `Verified on ${day(v.reviewedAt)}, but your profile name is no longer "${v.verifiedName}", the name the reviewer approved, so the badge is hidden. Change your profile name back to show it again.`;
    case "rejected":
      return "Your last submission was not approved. Correct the details or take clearer photos, then submit again.";
  }
};

// The full status, for the verification page.
export const VerificationStatusCard = ({ verification, profileName }: { verification: MyVerification; profileName?: string | null }) => {
  const { icon: Icon, iconBox } = STYLE[verification.status];
  const hiddenBadge = verification.status === "verified" && !badgeShowing(verification, profileName);
  return (
    <Card className="glass-card p-6" aria-live="polite">
      <div className="flex items-start gap-4">
        <div className={cn("h-11 w-11 flex-shrink-0 rounded-xl flex items-center justify-center", iconBox)}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold">Verification status</h2>
            <StatusPill status={verification.status} />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">{describe(verification, profileName)}</p>
          {verification.status === "rejected" && verification.rejectionReason && (
            <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
              <span className="font-medium">Reviewer&apos;s reason:</span> {verification.rejectionReason}
            </p>
          )}
          {verification.cnicLast4 && verification.status !== "not_submitted" && (
            <p className="mt-3 text-xs text-muted-foreground">
              Submitted as {verification.legalName}, CNIC ending in {verification.cnicLast4}.
            </p>
          )}
          {hiddenBadge && (
            <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/app/profile">Open my profile</Link></Button>
          )}
        </div>
      </div>
    </Card>
  );
};

// A one-line reminder of the status (My Ideas, the new-pitch form). Nothing once verified.
export const IdentityNotice = ({ state, className }: { state: MyVerificationState; className?: string }) => {
  if (state.loading) return null;
  if (state.error) {
    return (
      <div className={cn("flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm", className)} role="status">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" aria-hidden="true" />
        <span>Your identity verification status could not be checked. Publishing a new pitch needs a complete profile and a submitted identity.</span>
      </div>
    );
  }
  const v = state.verification;
  if (v.status === "verified") return null;
  const { icon: Icon } = STYLE[v.status];
  const text = v.status === "pending"
    ? "Identity verification pending. You can publish pitches; the Verified badge appears after a reviewer approves your CNIC."
    : v.status === "rejected"
      ? `Your identity verification was not approved${v.rejectionReason ? `: ${v.rejectionReason}` : "."} Submit again to publish new pitches.`
      : "Verify your identity to publish new pitches. Your CNIC stays private.";
  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border p-4 text-sm",
      v.status === "pending" ? "border-warning/40 bg-warning/10" : v.status === "rejected" ? "border-destructive/30 bg-destructive/5" : "border-border bg-muted/40",
      className)} role="status">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
        <span><StatusPill status={v.status} className="mr-2" />{text}</span>
      </div>
      <Button asChild size="sm" variant={v.status === "pending" ? "outline" : "default"} className={v.status === "pending" ? "" : "bg-gradient-primary"}>
        <Link to={IDENTITY_LINK}>{v.status === "pending" ? "View status" : v.status === "rejected" ? "Submit again" : "Verify now"}</Link>
      </Button>
    </div>
  );
};

// The signed-in entrepreneur's own reminder, loading its status by itself.
export const MyIdentityNotice = ({ className }: { className?: string }) => <IdentityNotice state={useMyVerification()} className={className} />;
