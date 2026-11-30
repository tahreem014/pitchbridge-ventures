import { Briefcase, Handshake, PieChart, Wallet } from "lucide-react";
import { PARTICIPATION_LABELS, ParticipationType } from "@/lib/agreementCore";
import { cn } from "@/lib/utils";

export const PARTICIPATION_ICONS: Record<ParticipationType, typeof Wallet> = {
  co_founder: Handshake, equity_holder: PieChart, investor: Wallet, contractor: Briefcase,
};

// "Co-founder", "Investor"...: how a participant takes part in a startup.
export const ParticipationBadge = ({ type, className }: { type: ParticipationType; className?: string }) => {
  const Icon = PARTICIPATION_ICONS[type];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary", className)} data-participation={type}>
      <Icon className="h-3 w-3" aria-hidden /> {PARTICIPATION_LABELS[type]}
    </span>
  );
};
