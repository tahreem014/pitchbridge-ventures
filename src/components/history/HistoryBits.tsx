import { FileText, Fingerprint, Lock } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { displayName, initialsOf } from "@/lib/messages";
import { PITCH_SECTIONS, shortHash } from "@/lib/pitchAccess";
import type { PitchSnapshot } from "@/lib/contributions";
import { cn } from "@/lib/utils";

export const PersonAvatar = ({ name, url, className }: { name: string | null; url: string | null; className?: string }) => (
  <Avatar className={cn("h-10 w-10 flex-shrink-0", className)}>
    {url && <AvatarImage src={url} alt={name ?? ""} />}
    <AvatarFallback className="bg-gradient-primary text-xs text-white">{initialsOf(displayName(name))}</AvatarFallback>
  </Avatar>
);

export const Fingerprinted = ({ hash, label = "Fingerprint" }: { hash: string; label?: string }) => (
  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground" title={`${label} (SHA-256): ${hash}`}>
    <Fingerprint className="h-3 w-3" aria-hidden /> {shortHash(hash)}
  </span>
);

const money = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v !== "") ? `$${Number(v).toLocaleString()}` : null);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : typeof v === "number" ? String(v) : null);

// What a saved version (or the original record) of a pitch said, as far as the viewer may see it.
export const SnapshotView = ({ snapshot }: { snapshot: PitchSnapshot }) => {
  const p = snapshot.public ?? {};
  const facts = [
    ["Category", text(p.category)],
    ["Stage", text(p.stage)?.replace(/_/g, " ") ?? null],
    ["Funding goal", money(p.funding_target)],
    ["Equity offered", text(p.equity_offered) ? `${text(p.equity_offered)}%` : null],
  ].filter((f): f is [string, string] => !!f[1]);

  return (
    <div className="space-y-4 text-sm">
      <div>
        <div className="font-display text-lg font-semibold">{text(p.title) ?? "Untitled"}</div>
        {text(p.tagline) && <p className="text-muted-foreground">{text(p.tagline)}</p>}
      </div>
      {text(p.description) && <p className="whitespace-pre-line leading-relaxed text-muted-foreground">{text(p.description)}</p>}
      {facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-muted/50 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="font-medium capitalize">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {snapshot.restricted ? (
        (snapshot.hasDetails || snapshot.documentCount > 0) && (
          <div className="flex items-start gap-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
            <Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
            <span>
              This version also had {snapshot.hasDetails ? "a confidential detailed pitch" : ""}{snapshot.hasDetails && snapshot.documentCount > 0 ? " and " : ""}
              {snapshot.documentCount > 0 ? `${snapshot.documentCount} supporting ${snapshot.documentCount === 1 ? "document" : "documents"}` : ""}. Only people with
              approved pitch access (after accepting the confidentiality terms) can read them.
            </span>
          </div>
        )
      ) : (
        <>
          {snapshot.details && PITCH_SECTIONS.some(s => text(snapshot.details?.[s.key])) && (
            <div className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden /> Confidential detailed pitch</div>
              {PITCH_SECTIONS.filter(s => text(snapshot.details?.[s.key])).map(s => (
                <div key={s.key}>
                  <div className="text-xs font-semibold">{s.label}</div>
                  <p className="whitespace-pre-line text-muted-foreground">{snapshot.details?.[s.key]}</p>
                </div>
              ))}
            </div>
          )}
          {snapshot.documents.length > 0 && (
            <ul className="space-y-1">
              {snapshot.documents.map(d => (
                <li key={`${d.sha256}-${d.title}`} className="flex flex-wrap items-center gap-2 text-xs">
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <span className="font-medium">{d.title}</span>
                  <Fingerprinted hash={d.sha256} label="File fingerprint" />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
