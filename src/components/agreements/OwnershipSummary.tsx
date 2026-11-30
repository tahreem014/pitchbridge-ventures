import { Award, FilePlus2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  AgreementItem, EXISTING_IP_LABELS, PARTICIPATION_LABELS, hasOwnershipSection, ipOwnershipLabel, lacksOwnershipSection, roleWord,
} from "@/lib/agreements";
import { OWNERSHIP_PART, originCreatorName, originDate } from "@/lib/agreementText";

// The original creator as the agreement records it. It is copied from the idea's ownership history by the database,
// so nobody can edit it here.
export const OriginFacts = ({ agreement }: { agreement: AgreementItem }) => {
  const o = agreement.terms.idea_origin;
  if (!o) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-muted-foreground" data-testid="origin-facts">
        <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
        The original creator record is copied from the idea's ownership history when the terms are saved.
      </p>
    );
  }
  return (
    <div className="flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-sm" data-testid="origin-facts">
      <Award className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
      <div>
        <div>
          <span className="font-medium">{originCreatorName(agreement, o)}</span> originally submitted{" "}
          <span className="font-medium">"{o.idea_title ?? agreement.ideaTitle ?? "this idea"}"</span> on {originDate(o)}.
        </div>
        <div className="text-xs text-muted-foreground">From the idea's ownership history. It cannot be changed here or by any agreement.</div>
      </div>
    </div>
  );
};

const Fact = ({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) => (
  <div className={wide ? "sm:col-span-2" : undefined}>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="whitespace-pre-line break-words text-sm font-medium">{value}</dd>
  </div>
);

// The section at a glance, above the full wording. On a draft written before the section existed, it says so and offers
// to add it (which saves the terms as a new version).
export const OwnershipSummary = ({ agreement, onAddSection }: { agreement: AgreementItem; onAddSection?: () => void }) => {
  const a = agreement;
  if (!hasOwnershipSection(a.templateVersion)) {
    if (!lacksOwnershipSection(a)) return null; // signed or closed on an older template: its wording never changes
    return (
      <Card className="glass-card border-amber-500/40 p-5" data-testid="ownership-missing">
        <div className="font-display font-semibold">{OWNERSHIP_PART.title}</div>
        <p className="mt-1 text-sm text-muted-foreground">
          This draft was written before agreements had this section. You can sign it as it is, or add the section: it records the original creator from
          the idea's ownership history, who owns the idea and new work, and what each of you contributes. Adding it makes a new version that both of you sign again.
        </p>
        {onAddSection && (
          <Button variant="outline" className="mt-3" onClick={onAddSection}>
            <FilePlus2 className="mr-1.5 h-4 w-4" /> Add the ownership section
          </Button>
        )}
      </Card>
    );
  }

  const t = a.terms;
  const o = t.idea_origin;
  const role = roleWord(a.type);
  const equity = t.equity_percent != null ? `${t.equity_percent}%` : "None";
  return (
    <Card className="glass-card border-primary/30 p-5" data-testid="ownership-summary">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
        <h3 className="font-display font-semibold">{OWNERSHIP_PART.title}</h3>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Original creator" value={o ? `${originCreatorName(a, o)}, submitted ${originDate(o)}` : "Added when the terms are saved"} />
        <Fact label="Original idea title" value={o?.idea_title ?? a.ideaTitle ?? "Not recorded"} />
        <Fact label="Creator's role in the startup" value={t.creator_role || "To be completed"} />
        <Fact label={`The ${role}'s participation`} value={a.participationType === "co_founder" && t.role_title ? `Co-founder (${t.role_title})` : PARTICIPATION_LABELS[a.participationType]} />
        <Fact label="Original idea and existing IP" value={t.existing_ip ? EXISTING_IP_LABELS[t.existing_ip] : "To be completed"} />
        <Fact label={`New work the ${role} creates`} value={t.ip_ownership ? ipOwnershipLabel(t.ip_ownership, a.participationType) : "To be completed"} />
        <Fact label={`Equity for the ${role}`} value={equity} />
        <Fact label="Future contributions" value={t.contribution_terms ? "Terms agreed (see Contributions)" : "Recorded as evidence only"} />
        <Fact label={`Expected contributions of the ${role}`} value={t.expected_contributions || "To be completed"} wide />
      </dl>
      <p className="mt-4 text-xs text-muted-foreground">
        Being the original creator is not the same as owning equity, and contributions never transfer ownership by themselves. Any change to these terms
        makes a new version that both parties must sign again.
      </p>
    </Card>
  );
};
