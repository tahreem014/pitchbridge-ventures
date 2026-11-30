import { Link } from "react-router-dom";
import { Award, FileSignature, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ParticipationBadge } from "@/components/proposals/ParticipationBadge";
import { Fingerprinted, PersonAvatar, SnapshotView } from "@/components/history/HistoryBits";
import { ipOwnershipLabel } from "@/lib/agreementCore";
import type { HistoryParticipant, IdeaHistory, OriginRecord } from "@/lib/contributions";
import { formatWhen } from "@/lib/pitchAccess";

// The original creator: recorded once when the idea was submitted, and never changed afterwards.
export const OriginCard = ({ origin, founderName }: { origin: OriginRecord | null; founderName: string }) => {
  if (!origin) {
    return (
      <Card className="glass-card p-6 text-sm text-muted-foreground">No original creator record exists for this idea.</Card>
    );
  }
  return (
    <Card className="glass-card p-6" aria-labelledby="origin-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <PersonAvatar name={origin.creatorName} url={origin.creatorAvatarUrl} className="h-12 w-12" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="origin-heading" className="font-display text-lg font-semibold">{origin.creatorName ?? "Unknown creator"}</h3>
              <Badge className="gap-1"><Award className="h-3 w-3" aria-hidden /> Original creator</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Submitted the idea on {formatWhen(origin.submittedAt)}
              {origin.creatorIsFounder ? " · still its founder" : ` · the idea is now managed by ${founderName}`}
            </p>
          </div>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>Original pitch: version {origin.pitchVersion}</div>
          <Fingerprinted hash={origin.contentHash} label="Fingerprint of the original pitch" />
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-border bg-muted/20 p-4">
        <SnapshotView snapshot={origin.snapshot} />
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
        <span>
          {origin.source === "backfill"
            ? "This idea was submitted before creator records existed, so this record was made later from the earliest saved version of the pitch."
            : origin.stillOpen
              ? "The original submission includes everything the creator saves in the first hour after submitting. After that it is frozen."
              : "This record was made automatically when the idea was submitted and cannot be changed by anyone, including the founder."}
          {" "}People joining the startup later never change it.
        </span>
      </p>
    </Card>
  );
};

const Term = ({ label, value }: { label: string; value: string | null | undefined }) =>
  value ? (
    <div>
      <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line text-sm">{value}</dd>
    </div>
  ) : null;

const ParticipantRow = ({ p }: { p: HistoryParticipant }) => {
  const t = p.terms;
  return (
    <li className="rounded-xl border border-border p-4" data-testid={`participant-${p.userId}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <PersonAvatar name={p.name} url={p.avatarUrl} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{p.name}{p.isYou ? " (you)" : ""}</span>
              <ParticipationBadge type={p.participationType} />
            </div>
            <div className="text-xs text-muted-foreground">
              {p.roleTitle ? `${p.roleTitle} · ` : ""}{p.signedAt ? `Agreement fully signed ${formatWhen(p.signedAt)}` : "Agreement fully signed"}
            </div>
          </div>
        </div>
        {p.agreementId && (
          <Link to={`/app/agreements/${p.agreementId}`} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            <FileSignature className="h-3.5 w-3.5" aria-hidden /> View agreement
          </Link>
        )}
      </div>
      <dl className="mt-3 grid gap-3 md:grid-cols-2">
        <Term label="Agreed responsibilities" value={p.responsibilities} />
        {t && <Term label="Founder's responsibilities to them" value={t.founderResponsibilities} />}
        {t && <Term label="Equity under the agreement" value={t.equityPercent != null ? `${t.equityPercent}%${t.vesting ? `, vesting: ${t.vesting}` : ""}` : "None"} />}
        {t && t.amount != null && <Term label="Money put into the startup" value={`$${t.amount.toLocaleString()}`} />}
        {t && <Term label="Ownership rights" value={t.ownershipRights} />}
        {t && <Term label="Decision-making rights" value={t.decisionRights} />}
        {t && <Term label="Ownership of their work" value={t.ipOwnership ? ipOwnershipLabel(t.ipOwnership, p.participationType) : null} />}
        {t && <Term label="Intellectual property terms" value={t.ipTerms} />}
        {t && <Term label="Contributions and idea ownership" value={t.contributionTerms} />}
      </dl>
      {!t && <p className="mt-3 text-xs text-muted-foreground">Their equity, money and rights terms are visible only to them and the founder.</p>}
    </li>
  );
};

// Who takes part, in what role, and what was agreed. Only fully signed agreements count, and contributions never
// change any of it.
export const OwnershipPanel = ({ history }: { history: IdeaHistory }) => {
  const { founder, participants, viewer } = history;
  return (
    <Card className="glass-card p-6" aria-labelledby="ownership-heading">
      <h3 id="ownership-heading" className="font-display text-lg font-semibold">Roles, ownership and agreed terms</h3>
      <p className="text-xs text-muted-foreground">
        Taken from fully signed agreements only. Equity, ownership and intellectual property change only through a signed agreement, never because
        someone contributed.
      </p>

      <ul className="mt-4 space-y-3">
        <li className="rounded-xl border border-border bg-muted/30 p-4">
          <div className="flex items-center gap-3">
            <PersonAvatar name={founder.name} url={founder.avatarUrl} />
            <div>
              <div className="font-semibold">{founder.name}{viewer.isFounder ? " (you)" : ""}</div>
              <div className="text-xs text-muted-foreground">Founder: manages the idea, its milestones and the review of contributions</div>
            </div>
          </div>
        </li>
        {participants.map(p => <ParticipantRow key={`${p.userId}-${p.signedAt}`} p={p} />)}
      </ul>
      {participants.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">Nobody else takes part yet. A participant appears here once both sides have signed their agreement.</p>
      )}
    </Card>
  );
};
