import { BadgeCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useVerifiedEntrepreneur } from "@/hooks/useIdentityVerification";

// The one Verified badge used everywhere (pitch cards, pitch page, microsite), so it always looks and reads the same.

export const VERIFIED_EXPLANATION =
  "Identity verified: a PitchBridge reviewer checked this entrepreneur's CNIC against the name they use here.";

type Props = {
  size?: "sm" | "md";
  // "onDark" for the coloured microsite header.
  tone?: "default" | "onDark";
  label?: string;
  className?: string;
};

export const VerifiedBadge = ({ size = "sm", tone = "default", label = "Verified", className }: Props) => (
  <span
    title={VERIFIED_EXPLANATION}
    data-testid="verified-badge"
    className={cn(
      "inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap align-middle ring-1",
      size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
      tone === "onDark" ? "bg-white/15 text-white ring-white/30" : "bg-accent/10 text-accent ring-accent/25",
      className,
    )}
  >
    <BadgeCheck className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
    {label}
    <span className="sr-only">: identity verified by PitchBridge</span>
  </span>
);

// Shows the badge only when this entrepreneur is verified (looked up once per person, shared by every card on a page).
export const FounderVerifiedBadge = ({ userId, ...props }: Props & { userId: string | null | undefined }) =>
  useVerifiedEntrepreneur(userId) ? <VerifiedBadge {...props} /> : null;
