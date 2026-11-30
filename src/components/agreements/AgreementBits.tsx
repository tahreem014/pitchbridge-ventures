import { AgreementItem, AgreementStatus, AgreementType, SIGNING_LABELS, SigningStatus, TYPE_LABELS, signingStatus } from "@/lib/agreements";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<SigningStatus, string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  partial: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  signed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  rejected: "bg-destructive/15 text-destructive",
  expired: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  cancelled: "bg-muted text-muted-foreground",
};

// Shows where the agreement stands: Pending signatures, Partially signed, Fully signed, Rejected, Expired or Cancelled.
// Given the whole agreement it can tell "partially signed"; given only the stored status (as on the proposals page) a
// draft shows as "Pending signatures".
export const StatusBadge = (props: { agreement: Pick<AgreementItem, "status" | "version" | "confirmations"> } | { status: AgreementStatus }) => {
  const status = signingStatus("agreement" in props ? props.agreement : { status: props.status, version: 0, confirmations: [] });
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_STYLES[status])} data-status={status}>
      {SIGNING_LABELS[status]}
    </span>
  );
};

export const TypeBadge = ({ type }: { type: AgreementType }) => (
  <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">{TYPE_LABELS[type]}</span>
);
