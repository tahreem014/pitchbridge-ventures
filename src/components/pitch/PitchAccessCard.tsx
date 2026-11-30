import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, FileSignature, KeyRound, LockKeyhole, Pencil, Repeat2, ShieldCheck, Undo2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { NdaDialog } from "@/components/pitch/NdaDialog";
import { ConfidentialVideoDialog, DocumentViewerDialog, PitchDocuments } from "@/components/pitch/PitchDocuments";
import { ProtectedPitch, ReaderInfo } from "@/components/pitch/ProtectedPitch";
import { UnlockIdeaDialog } from "@/components/pitch/UnlockIdeaDialog";
import { ParticipationBadge } from "@/components/proposals/ParticipationBadge";
import { supabase } from "@/integrations/supabase/client";
import {
  AccessState, AccessStatus, EVIDENCE_NOTICE, PitchDetails, UNLOCK_STATUS_LABELS, accessState, canRequestAccess, emptyDetails, formatWhen, hasAnyDetails,
} from "@/lib/pitchAccess";
import { OfferView, describeOffer, participationTypeOf, readProposalTerms } from "@/lib/participation";
import { PitchDocument, listOwnDocuments, listSharedDocuments } from "@/lib/pitchDocuments";

// The proposal that came with an unlock request: what was offered, the founder's counter-proposal, the agreement.
interface LinkedProposal { id: string; status: string; offer: OfferView; counter: OfferView | null; counterMessage: string | null; agreementId: string | null }
interface RequestInfo { id: string; status: AccessStatus; createdAt: string; ndaAcceptedAt: string | null; proposal: LinkedProposal | null }

const toDetails = (row: Partial<Record<keyof PitchDetails, string | null>>): PitchDetails => ({
  ...emptyDetails(),
  business_model: row.business_model ?? "",
  target_customers: row.target_customers ?? "",
  market_research: row.market_research ?? "",
  financial_estimates: row.financial_estimates ?? "",
});

const num = (value: unknown) => (value == null ? null : Number(value));

// Reads a proposals row (with its agreement) into what this card shows. The counter is taken as the database stores
// it: for an investor an empty counter equity keeps the original (as on the Proposals page).
const toLinked = (row: Record<string, unknown>): LinkedProposal => {
  const type = participationTypeOf(row.participation_type);
  const terms = readProposalTerms(row.terms);
  const agreement = Array.isArray(row.agreements) ? row.agreements[0] : row.agreements;
  const countered = row.status === "countered";
  return {
    id: String(row.id),
    status: String(row.status),
    offer: { participationType: type, amount: num(row.amount), equity: num(row.equity), terms },
    counter: countered ? {
      participationType: type,
      amount: num(row.counter_amount),
      equity: type === "investor" ? num(row.counter_equity) ?? num(row.equity) : num(row.counter_equity),
      terms: row.counter_terms ? readProposalTerms(row.counter_terms) : terms,
    } : null,
    counterMessage: typeof row.counter_message === "string" ? row.counter_message : null,
    agreementId: agreement && typeof agreement === "object" && "id" in agreement ? String((agreement as { id: string }).id) : null,
  };
};

const Status = ({ state }: { state: AccessState }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium" data-unlock-state={state}>
    <span className={`h-2 w-2 rounded-full ${state === "granted" ? "bg-emerald-500" : state === "pending" || state === "countered" || state === "needs_nda" ? "bg-amber-500" : "bg-muted-foreground/50"}`} />
    {UNLOCK_STATUS_LABELS[state]}
  </span>
);

export const PitchAccessCard = ({ idea, userId, role, unlockSignal = 0, onStateChange }: {
  idea: { id: string; user_id: string; title: string; has_detailed_pitch: boolean; funding_target?: number | null; equity_offered?: number | null };
  userId: string | undefined;
  role: string | null;
  // Bumped by the page's own Unlock Idea button to open the request form here.
  unlockSignal?: number;
  // Lets the page show the same status next to its title.
  onStateChange?: (state: AccessState) => void;
}) => {
  const isOwner = !!userId && userId === idea.user_id;
  const [loading, setLoading] = useState(true);
  const [request, setRequest] = useState<RequestInfo | null>(null);
  const [details, setDetails] = useState<PitchDetails | null>(null);
  const [reader, setReader] = useState<ReaderInfo | undefined>();
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ndaFor, setNdaFor] = useState<string | null>(null);
  const [documents, setDocuments] = useState<PitchDocument[]>([]);
  const [viewing, setViewing] = useState<PitchDocument | null>(null);
  const [playing, setPlaying] = useState<PitchDocument | null>(null);

  const relevant = isOwner || idea.has_detailed_pitch;

  const load = useCallback(async () => {
    // Nothing to show or protect: do not spend any queries on ideas without a detailed pitch.
    if (!userId || !relevant) { setLoading(false); return; }

    if (isOwner) {
      const [{ data }, docs] = await Promise.all([
        supabase.from("idea_pitch_details").select("*").eq("idea_id", idea.id).maybeSingle(),
        listOwnDocuments(idea.id).catch(() => [] as PitchDocument[]),
      ]);
      setDetails(data ? toDetails(data) : null);
      setDocuments(docs);
      setLoading(false);
      return;
    }

    const { data: latest } = await supabase.from("pitch_access_requests")
      .select("id, status, created_at, proposal_id")
      .eq("idea_id", idea.id).eq("investor_id", userId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!latest) { setRequest(null); setDetails(null); setDocuments([]); setLoading(false); return; }

    const [nda, proposal] = await Promise.all([
      latest.status === "approved"
        ? supabase.from("nda_acceptances").select("accepted_at").eq("request_id", latest.id).maybeSingle()
        : Promise.resolve({ data: null }),
      latest.proposal_id
        ? supabase.from("proposals")
            .select("id, status, participation_type, amount, equity, terms, counter_amount, counter_equity, counter_terms, counter_message, agreements(id)")
            .eq("id", latest.proposal_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const ndaAcceptedAt = (nda.data as { accepted_at: string } | null)?.accepted_at ?? null;
    setRequest({
      id: latest.id, status: latest.status, createdAt: latest.created_at, ndaAcceptedAt,
      proposal: proposal.data ? toLinked(proposal.data as Record<string, unknown>) : null,
    });

    if (latest.status === "approved" && ndaAcceptedAt) {
      // The only way an investor can read the pitch: the server checks access and logs the view.
      const [{ data: rows }, docs] = await Promise.all([
        supabase.rpc("get_pitch_details", { _idea_id: idea.id }),
        listSharedDocuments(idea.id).catch(() => [] as PitchDocument[]),
      ]);
      const row = rows?.[0];
      setDetails(row ? toDetails(row) : null);
      setReader(row ? { name: row.viewer_name, email: row.viewer_email, ndaAcceptedAt: row.nda_accepted_at } : undefined);
      setDocuments(docs);
    } else {
      setDetails(null);
      setReader(undefined);
      setDocuments([]);
    }
    setLoading(false);
  }, [userId, isOwner, relevant, idea.id]);

  useEffect(() => { load(); }, [load]);

  // If the founder answers (or counters) while this page is open, update straight away.
  useEffect(() => {
    if (!userId || isOwner || !relevant) return;
    const channel = supabase
      .channel(`pitch-access:${idea.id}:${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pitch_access_requests", filter: `investor_id=eq.${userId}` }, () => { load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "proposals", filter: `investor_id=eq.${userId}` }, () => { load(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, isOwner, relevant, idea.id, load]);

  const state: AccessState = accessState(request ? { ...request, proposalStatus: request.proposal?.status } : null);
  const isInvestor = role === "investor";

  useEffect(() => { if (!loading && !isOwner) onStateChange?.(state); }, [state, loading, isOwner, onStateChange]);
  useEffect(() => {
    if (unlockSignal > 0 && isInvestor && !isOwner && canRequestAccess(state)) setUnlockOpen(true);
    // Only a new signal opens the form, not a later change of state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlockSignal]);

  const withdraw = async () => {
    if (!request?.proposal) return;
    setBusy(true);
    const { error } = await supabase.rpc("respond_to_proposal", { _proposal_id: request.proposal.id, _action: "withdraw" });
    setBusy(false);
    await load();
    if (error) toast.error(error.message); else toast.success("Unlock request withdrawn");
  };

  if (!relevant) return null;

  // Public materials are shown to everyone in their own card; this one is only about the confidential ones.
  const confidential = documents.filter(d => d.access !== "public");
  const open = (doc: PitchDocument) => (doc.kind === "video" ? setPlaying(doc) : setViewing(doc));
  const viewers = (
    <>
      <DocumentViewerDialog doc={viewing} onClose={() => setViewing(null)} />
      <ConfidentialVideoDialog doc={playing} onClose={() => setPlaying(null)} />
    </>
  );

  const header = (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <LockKeyhole className="h-5 w-5 text-primary" />
      <h3 className="font-display text-lg font-semibold">Detailed pitch</h3>
      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">Private</span>
      {!isOwner && !loading && isInvestor && state !== "none" && <span className="ml-auto"><Status state={state} /></span>}
    </div>
  );

  if (loading) return <Card id="detailed-pitch" className="glass-card p-6">{header}<Skeleton className="h-24 w-full rounded-xl" /></Card>;

  if (isOwner) {
    return (
      <Card id="detailed-pitch" className="glass-card p-6">
        {header}
        <p className="mb-4 text-sm text-muted-foreground">Only you, and participants whose unlock request you accept (after they accept your confidentiality terms), can read this.</p>
        {details && hasAnyDetails(details)
          ? <ProtectedPitch details={details} />
          : confidential.length === 0 && <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">You have not added a detailed pitch yet.</p>}
        <PitchDocuments documents={confidential} onView={open} note="You see what an approved investor sees: documents and images as a copy stamped with your own name, videos with your name shown over them." />
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to={`/app/ideas/${idea.id}/edit`}><Button size="sm" variant="outline"><Pencil className="mr-1.5 h-3.5 w-3.5" /> {details || confidential.length > 0 ? "Edit pitch" : "Add detailed pitch"}</Button></Link>
          <Link to="/app/proposals"><Button size="sm" variant="outline"><KeyRound className="mr-1.5 h-3.5 w-3.5" /> Unlock requests</Button></Link>
          <Link to="/app/access"><Button size="sm" variant="outline"><Users className="mr-1.5 h-3.5 w-3.5" /> Manage access</Button></Link>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">{EVIDENCE_NOTICE}</p>
        {viewers}
      </Card>
    );
  }

  const proposal = request?.proposal ?? null;

  if (state === "granted" && details) {
    return (
      <Card id="detailed-pitch" className="glass-card p-6">
        {header}
        {proposal && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm">
            <ParticipationBadge type={proposal.offer.participationType} />
            <span>Your unlock request was accepted.</span>
            {proposal.agreementId && (
              <Link to={`/app/agreements/${proposal.agreementId}`} className="ml-auto">
                <Button size="sm" variant="outline"><FileSignature className="mr-1.5 h-3.5 w-3.5" /> Review and sign the agreement</Button>
              </Link>
            )}
          </div>
        )}
        <ProtectedPitch details={details} reader={reader} />
        <PitchDocuments documents={confidential} onView={open} note="Documents and images open as a copy stamped with your name and email, videos show your name over them, and every time you open one is recorded." />
        {viewers}
      </Card>
    );
  }

  const offerLine = proposal && (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <ParticipationBadge type={proposal.offer.participationType} />
      <span className="text-muted-foreground">You proposed:</span>
      <span>{describeOffer(proposal.offer)}</span>
    </div>
  );

  return (
    <Card id="detailed-pitch" className="glass-card p-6">
      {header}
      <p className="text-sm text-muted-foreground">
        The founder keeps the business model, target customers, market research, financial estimates and confidential supporting materials private.
        Unlock the idea by proposing how you would take part and accepting their confidentiality terms; it opens once the founder accepts.
      </p>

      <div className="mt-5">
        {!isInvestor ? (
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">Switch to Investor mode to unlock this idea.</p>
        ) : state === "pending" ? (
          <div className="rounded-xl bg-muted/60 px-4 py-3">
            <div className="flex items-center gap-2 text-sm">
              <Clock className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
              <span>Request sent {request ? formatWhen(request.createdAt) : ""}. Waiting for the founder to reply.</span>
            </div>
            {offerLine}
            {proposal && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/app/proposals"><Button size="sm" variant="outline">View on Proposals</Button></Link>
                <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => setWithdrawing(true)}>
                  <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Withdraw request
                </Button>
              </div>
            )}
          </div>
        ) : state === "countered" && proposal ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Repeat2 className="h-4 w-4 text-amber-600" /> The founder sent a counter-proposal
            </div>
            {proposal.counter && <p className="mt-2 text-sm">Their terms: <span className="font-medium">{describeOffer(proposal.counter)}</span></p>}
            {proposal.counterMessage && <blockquote className="mt-2 text-sm text-muted-foreground">&ldquo;{proposal.counterMessage}&rdquo;</blockquote>}
            <p className="mt-2 text-xs text-muted-foreground">If you accept their terms, the idea unlocks for you. You can also withdraw your request.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/app/proposals"><Button size="sm" className="bg-gradient-primary">Review the counter-proposal</Button></Link>
              <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => setWithdrawing(true)}>
                <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Withdraw request
              </Button>
            </div>
          </div>
        ) : state === "needs_nda" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
            <p className="text-sm"><span className="font-medium">Approved.</span> Review and accept the confidentiality terms to unlock the pitch.</p>
            <Button size="sm" className="bg-gradient-primary" onClick={() => request && setNdaFor(request.id)}>
              <ShieldCheck className="mr-1.5 h-4 w-4" /> Review confidentiality terms
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {state === "rejected" && <p className="text-sm text-muted-foreground">The founder declined your last request.</p>}
            {state === "revoked" && <p className="text-sm text-muted-foreground">The founder withdrew your access.</p>}
            {state === "withdrawn" && <p className="text-sm text-muted-foreground">You withdrew your last request.</p>}
            {canRequestAccess(state) && (
              <Button size="sm" className="bg-gradient-primary" onClick={() => setUnlockOpen(true)}>
                <KeyRound className="mr-1.5 h-4 w-4" /> {state === "none" ? "Unlock Idea" : "Unlock Idea again"}
              </Button>
            )}
          </div>
        )}
      </div>

      <UnlockIdeaDialog open={unlockOpen} onOpenChange={setUnlockOpen} idea={idea} onSent={load} />
      <NdaDialog requestId={ndaFor} ideaTitle={idea.title} onClose={() => setNdaFor(null)} onAccepted={load} />

      <AlertDialog open={withdrawing} onOpenChange={setWithdrawing}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw your unlock request?</AlertDialogTitle>
            <AlertDialogDescription>
              The founder will be told, and {idea.title} stays locked. Your accepted confidentiality terms stay on record. You can send a new request later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep request</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { setWithdrawing(false); withdraw(); }}>
              Withdraw request
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};
