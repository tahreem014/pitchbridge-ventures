import { Building2, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { presenterTypeOf } from "@/lib/presenter";

// "Individual" or "Company" (with the company's name when it is known), wherever a pitch is listed.
export const PresenterBadge = ({ type, companyName, className }: { type: unknown; companyName?: string | null; className?: string }) => {
  const company = presenterTypeOf(type) === "company";
  const Icon = company ? Building2 : UserRound;
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 font-medium max-w-full", company ? "border-primary/30 text-primary" : "border-accent/40 text-accent", className)}
    >
      <Icon className="h-3 w-3 flex-shrink-0" aria-hidden />
      <span className="truncate">{company ? (companyName ? `Company · ${companyName}` : "Company") : "Individual"}</span>
    </Badge>
  );
};
