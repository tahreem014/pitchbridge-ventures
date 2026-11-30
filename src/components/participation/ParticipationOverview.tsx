import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FileSignature, Handshake } from "lucide-react";
import { PARTICIPATION_ICONS, ParticipationBadge } from "@/components/proposals/ParticipationBadge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AgreementItem, PARTICIPATION_LABELS, PARTICIPATION_TYPES, countParticipations, counterpartOf, fetchAgreements, isActiveParticipation, myParty,
  roleWord, summaryLine,
} from "@/lib/agreements";
import { formatWhen } from "@/lib/pitchAccess";

// Where the signed-in person takes part (as a participant) or who takes part in their startups (as a founder).
// A participation is active only when its agreement is fully signed; anything still waiting is counted separately.
export const ParticipationOverview = ({ userId }: { userId: string }) => {
  const [items, setItems] = useState<AgreementItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancel = false;
    fetchAgreements().then(
      rows => { if (!cancel) setItems(rows); },
      () => { if (!cancel) { setItems([]); setFailed(true); } },
    );
    return () => { cancel = true; };
  }, [userId]);

  const active = (items ?? []).filter(isActiveParticipation).sort((a, b) => (b.executedAt ?? "").localeCompare(a.executedAt ?? ""));
  const waiting = (items ?? []).filter(a => a.status === "draft").length;
  const counts = countParticipations(items ?? []);

  const describe = (a: AgreementItem) => {
    const other = counterpartOf(a, userId).name;
    const role = roleWord(a.type);
    return myParty(a, userId) === "investor" ? `You are the ${role}, with ${other}` : `${other} is your ${role}`;
  };

  return (
    <Card className="glass-card p-6" aria-labelledby="participations-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="participations-heading" className="font-display text-lg font-semibold">Active participations</h3>
          <p className="text-xs text-muted-foreground">Co-founders, equity holders, investors and contractors whose agreements both sides have signed.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/proposals"><Button size="sm" variant="outline">Proposals</Button></Link>
          <Link to="/app/agreements"><Button size="sm" variant="outline"><FileSignature className="mr-1.5 h-3.5 w-3.5" /> Agreements</Button></Link>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {PARTICIPATION_TYPES.map(type => {
          const Icon = PARTICIPATION_ICONS[type];
          return (
            <div key={type} className="rounded-xl bg-muted/50 px-4 py-3" data-testid={`participation-count-${type}`}>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5" /> {PARTICIPATION_LABELS[type]}</div>
              <div className="font-display text-2xl font-bold">{items ? counts[type] : "–"}</div>
            </div>
          );
        })}
      </div>

      {items === null ? (
        <div className="mt-4 space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
      ) : failed ? (
        <p className="mt-4 text-sm text-muted-foreground">Your participations could not be loaded right now.</p>
      ) : active.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <Handshake className="h-5 w-5 flex-shrink-0" />
          <span>No active participations yet. A participation starts only when both of you have signed its agreement.</span>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {active.map(a => (
            <li key={a.id}>
              <Link to={`/app/agreements/${a.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <ParticipationBadge type={a.participationType} />
                    <span className="truncate font-medium">{a.ideaTitle ?? "An idea that is no longer available"}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{describe(a)} · {summaryLine(a)}</div>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {a.executedAt && <span>Signed {formatWhen(a.executedAt)}</span>}
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {waiting > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {waiting} {waiting === 1 ? "agreement is" : "agreements are"} still waiting for signatures and {waiting === 1 ? "is" : "are"} not active yet.{" "}
          <Link to="/app/agreements" className="text-primary hover:underline">Review {waiting === 1 ? "it" : "them"}</Link>
        </p>
      )}
    </Card>
  );
};
