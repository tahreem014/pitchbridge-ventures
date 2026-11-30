import { Fragment } from "react";
import { ShieldCheck } from "lucide-react";
import { AgreementItem } from "@/lib/agreements";
import { Clause, DISCLAIMER, OWNERSHIP_PART, buildClauses } from "@/lib/agreementText";

const ClauseView = ({ clause, number }: { clause: Clause; number: number }) => (
  <section>
    <h4 className="font-display font-semibold">{number}. {clause.heading}</h4>
    <div className="mt-1.5 space-y-2 text-muted-foreground">
      {clause.paragraphs.map((p, n) => <p key={n} className="whitespace-pre-line break-words">{p}</p>)}
    </div>
    {clause.table && (
      <div className="mt-3 overflow-x-auto">
        <table className={clause.table.widths ? "w-full text-left text-sm" : "w-full min-w-[420px] text-left text-sm"}>
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              {clause.table.head.map(h => <th key={h} className="py-1.5 pr-4 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {clause.table.rows.map((row, r) => (
              <tr key={r} className="border-b border-border/60 align-top">
                {row.map((cell, c) => (
                  <td key={c} className="py-1.5 pr-4 [overflow-wrap:anywhere]" style={clause.table?.widths ? { width: `${clause.table.widths[c] * 100}%` } : undefined}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {clause.table.foot && (
            <tfoot>
              <tr className="font-semibold">
                {clause.table.foot.map((cell, c) => <td key={c} className="py-1.5 pr-4">{cell}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    )}
  </section>
);

// Consecutive clauses of the same part become one block; the others stand alone.
type Block = { part: Clause["part"]; items: { clause: Clause; number: number }[] };
const blocksOf = (clauses: Clause[]): Block[] => {
  const blocks: Block[] = [];
  clauses.forEach((clause, i) => {
    const last = blocks[blocks.length - 1];
    if (clause.part && last?.part === clause.part) last.items.push({ clause, number: i + 1 });
    else blocks.push({ part: clause.part, items: [{ clause, number: i + 1 }] });
  });
  return blocks;
};

// The agreement as it will read in the PDF: both are built from the same wording.
export const AgreementDocument = ({ agreement }: { agreement: AgreementItem }) => (
  <div className="space-y-6 text-sm leading-relaxed">
    {blocksOf(buildClauses(agreement)).map(block => block.part === "ownership" ? (
      <div key={`part-${block.items[0].number}`} className="space-y-6 rounded-2xl border border-primary/30 bg-primary/5 p-4 md:p-5" data-testid="ownership-section" aria-label={OWNERSHIP_PART.title} role="region">
        <div>
          <div className="flex items-center gap-2 font-display font-semibold uppercase tracking-wide text-primary">
            <ShieldCheck className="h-4 w-4" aria-hidden /> {OWNERSHIP_PART.title}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{OWNERSHIP_PART.intro}</p>
        </div>
        {block.items.map(({ clause, number }) => <ClauseView key={clause.heading} clause={clause} number={number} />)}
      </div>
    ) : (
      <Fragment key={`clause-${block.items[0].number}`}>
        {block.items.map(({ clause, number }) => <ClauseView key={clause.heading} clause={clause} number={number} />)}
      </Fragment>
    ))}
    <p className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">{DISCLAIMER}</p>
  </div>
);
