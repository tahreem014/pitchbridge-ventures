import { useState } from "react";
import { Award, CheckCircle2, GitCommitVertical, HandHeart, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Fingerprinted, SnapshotView } from "@/components/history/HistoryBits";
import { CATEGORY_LABELS, type HistoryVersion, type IdeaHistory, buildTimeline, roleLabel } from "@/lib/contributions";
import { formatWhen } from "@/lib/pitchAccess";

const VersionDialog = ({ version, onClose }: { version: HistoryVersion | null; onClose: () => void }) => (
  <Dialog open={!!version} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
      {version && (
        <>
          <DialogHeader>
            <DialogTitle>Version {version.version}</DialogTitle>
            <DialogDescription>
              Saved {formatWhen(version.createdAt)}{version.authorName ? ` by ${version.authorName}` : ""}. Saved versions cannot be changed.
            </DialogDescription>
          </DialogHeader>
          {version.note && (
            <p className="rounded-lg bg-muted/50 p-3 text-sm"><span className="font-medium">What changed: </span>{version.note}</p>
          )}
          <SnapshotView snapshot={version.snapshot} />
          <Fingerprinted hash={version.contentHash} label="Fingerprint of this version" />
        </>
      )}
    </DialogContent>
  </Dialog>
);

// How the idea developed: the original submission, every saved change (with the founder's note and an "important"
// mark), completed milestones and the contributions that count.
export const TimelinePanel = ({ history }: { history: IdeaHistory }) => {
  const [importantOnly, setImportantOnly] = useState(false);
  const [open, setOpen] = useState<HistoryVersion | null>(null);
  const entries = buildTimeline(history, importantOnly);
  const firstVersion = history.versions.find(v => v.version === 1) ?? null;

  return (
    <Card className="glass-card p-6" aria-labelledby="timeline-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="timeline-heading" className="font-display text-lg font-semibold">Idea development timeline</h3>
          <p className="text-xs text-muted-foreground">Every saved change is kept with its date, author and fingerprint. Nothing is overwritten.</p>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="important-only" checked={importantOnly} onCheckedChange={setImportantOnly} />
          <Label htmlFor="important-only" className="text-sm">Important changes only</Label>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Nothing to show yet.</p>
      ) : (
        <ol className="relative mt-6 space-y-5 border-l border-border pl-6">
          {entries.map(e => {
            const key = e.kind === "origin" ? "origin" : e.kind === "version" ? `v-${e.version.version}` : e.kind === "milestone" ? `m-${e.milestone.id}` : `c-${e.contribution.id}`;
            return (
              <li key={key} className="relative" data-testid={`timeline-${key}`}>
                <span className="absolute -left-[33px] flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card">
                  {e.kind === "origin" ? <Award className="h-3 w-3 text-primary" /> : e.kind === "version" ? <GitCommitVertical className="h-3 w-3 text-primary" />
                    : e.kind === "milestone" ? <CheckCircle2 className="h-3 w-3 text-success" /> : <HandHeart className="h-3 w-3 text-accent" />}
                </span>
                <div className="text-xs text-muted-foreground">{formatWhen(e.at)}</div>
                {e.kind === "origin" && (
                  <div>
                    <div className="font-medium">Idea submitted by {e.origin.creatorName ?? "its creator"} (original version {e.origin.pitchVersion})</div>
                    {firstVersion && <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setOpen(firstVersion)}>View the first version</Button>}
                  </div>
                )}
                {e.kind === "version" && (
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">Version {e.version.version}</span>
                      {e.version.isMajor && <Badge variant="secondary" className="gap-1"><Star className="h-3 w-3" aria-hidden /> Important change</Badge>}
                      <span className="text-xs text-muted-foreground">{e.version.authorName ? `by ${e.version.authorName}` : "recorded by the system"}</span>
                    </div>
                    {e.version.note && <p className="mt-1 text-sm">{e.version.note}</p>}
                    {e.version.changes.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Changed: {e.version.changes.join(", ")}</p>}
                    <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setOpen(e.version)}>View this version</Button>
                  </div>
                )}
                {e.kind === "milestone" && (
                  <div>
                    <div className="font-medium">{e.milestone.kind === "task" ? "Task" : "Milestone"} completed: {e.milestone.title}</div>
                    {e.milestone.closingNote && <p className="text-sm text-muted-foreground">{e.milestone.closingNote}</p>}
                  </div>
                )}
                {e.kind === "contribution" && (
                  <div>
                    <div className="font-medium">{e.contribution.title}</div>
                    <p className="text-xs text-muted-foreground">
                      {CATEGORY_LABELS[e.contribution.category]} by {e.contribution.contributorName} ({roleLabel(e.contribution.contributorRole).toLowerCase()})
                      {e.contribution.status === "acknowledged" ? ", acknowledged by the founder" : ""}
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <VersionDialog version={open} onClose={() => setOpen(null)} />
    </Card>
  );
};
