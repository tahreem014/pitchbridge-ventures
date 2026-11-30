import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/useAuth";
import { SendProposalDialog } from "@/components/SendProposalDialog";
import { PitchAccessCard } from "@/components/pitch/PitchAccessCard";
import { PublicMaterials } from "@/components/pitch/PitchDocuments";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { displayName, initialsOf } from "@/lib/messages";
import { micrositePath } from "@/lib/microsite";
import { CompanyPageLink, companyPath, findCompanyPage, loadCompanyPageLinks } from "@/lib/companyMicrosite";
import { companyStageLabel, PresenterForm, presenterTypeOf, rowToPresenter } from "@/lib/presenter";
import { PresenterBadge } from "@/components/pitch/PresenterBadge";
import { CompanyLogo, PresenterProfile } from "@/components/pitch/PresenterProfile";
import { canViewHistory } from "@/lib/contributions";
import { FounderVerifiedBadge } from "@/components/identity/VerifiedBadge";
import { AccessState, UNLOCK_STATUS_LABELS, canRequestAccess } from "@/lib/pitchAccess";
import { Heart, MessageSquare, Send, ArrowLeft, Globe, Building2, History, KeyRound, LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { toast } from "sonner";

const IdeaDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const [idea, setIdea] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [isFav, setIsFav] = useState(false);
  const [proposalOpen, setProposalOpen] = useState(false);
  // Address of the founder's public microsite; stays null when they have none or have not published it.
  const [micrositeSlug, setMicrositeSlug] = useState<string | null>(null);
  // Who presents the idea: the individual's background or the company's details. Null until loaded or when none was added.
  const [presenter, setPresenter] = useState<PresenterForm | null>(null);
  // For a company pitch: the company's own page. Visitors only ever get a published one; the founder also
  // gets a hidden one, so they can be pointed to where it is managed.
  const [companyPage, setCompanyPage] = useState<CompanyPageLink | null>(null);
  // The contribution history is open to the founder and to people with a fully signed agreement on this idea.
  const [canSeeHistory, setCanSeeHistory] = useState(false);
  // Where this participant stands with the private part of the idea (reported by the Detailed pitch card), and a
  // counter the header button bumps to open the unlock form there.
  const [unlockState, setUnlockState] = useState<AccessState | null>(null);
  const [unlockSignal, setUnlockSignal] = useState(0);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("ideas").select("*").eq("id", id!).maybeSingle();
      setIdea(data);
      if (data) {
        const [{ data: p }, { data: f }, { data: m }, { data: pr }, companyPages] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", data.user_id).maybeSingle(),
          user ? supabase.from("favorites").select("id").eq("idea_id", id!).eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null } as any),
          // Published only, even for the founder looking at their own idea: an unpublished page is not public.
          supabase.from("entrepreneur_microsites").select("slug").eq("user_id", data.user_id).eq("is_published", true).maybeSingle(),
          supabase.from("idea_presenters").select("*").eq("idea_id", data.id).maybeSingle(),
          presenterTypeOf(data.presenter_type) === "company" ? loadCompanyPageLinks(data.user_id, false) : Promise.resolve([]),
        ]);
        setProfile(p); setIsFav(!!f); setMicrositeSlug(m?.slug ?? null); setPresenter(pr ? rowToPresenter(pr) : null);
        setCompanyPage(findCompanyPage(companyPages, pr?.company_name));
      }
    })();
  }, [id, user]);

  const ownerId = idea?.user_id as string | undefined;
  useEffect(() => {
    let cancel = false;
    if (!id || !user || !ownerId) { setCanSeeHistory(false); return; }
    if (ownerId === user.id) { setCanSeeHistory(true); return; }
    canViewHistory(id).then(ok => { if (!cancel) setCanSeeHistory(ok); });
    return () => { cancel = true; };
  }, [id, user, ownerId]);

  // Counts as a view in the founder's analytics. The database keeps it to one per viewer per day
  // and ignores the founder's own visits, so this is safe to call every time the page opens.
  const viewerId = user?.id;
  useEffect(() => {
    if (!id || !viewerId) return;
    supabase.rpc("record_idea_view", { _idea_id: id }).then(() => {}, () => {});
  }, [id, viewerId]);

  const toggleFav = async () => {
    if (!user) return navigate("/auth");
    if (isFav) {
      await supabase.from("favorites").delete().eq("idea_id", id!).eq("user_id", user.id);
      setIsFav(false);
    } else {
      await supabase.from("favorites").insert({ idea_id: id!, user_id: user.id });
      setIsFav(true);
      toast.success("Saved to your collection");
    }
  };

  const sendProposal = () => {
    if (!user) return navigate("/auth");
    setProposalOpen(true);
  };

  // Opens the conversation with the founder; a first message is pre-filled for a brand-new chat.
  const messageFounder = () => {
    if (!user) return navigate("/auth");
    const firstName = profile?.full_name?.trim().split(/\s+/)[0];
    navigate(`/app/messages?with=${idea.user_id}`, {
      state: { draft: `Hi${firstName ? ` ${firstName}` : ""}, I came across ${idea.title} on PitchBridge and would love to learn more.` },
    });
  };

  const showUnlock = () => {
    document.getElementById("detailed-pitch")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (unlockState && canRequestAccess(unlockState)) setUnlockSignal(n => n + 1);
  };

  if (!idea) return <AppShell title="Idea"><div className="p-8 text-muted-foreground">Loading…</div></AppShell>;
  const pct = idea.funding_target ? Math.min(100, (Number(idea.funding_raised) / Number(idea.funding_target)) * 100) : 0;
  const isCompany = presenterTypeOf(idea.presenter_type) === "company";
  const companyName = presenter?.company_name || "";

  return (
    <AppShell title={idea.title}>
      <div className="p-6 md:p-8 max-w-5xl mx-auto animate-fade-in space-y-6">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>

        <Card className="glass-card overflow-hidden">
          <div className="aspect-[21/9] bg-gradient-primary relative">
            {idea.cover_image_url ? <img src={idea.cover_image_url} alt={idea.title} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-gradient-to-br from-primary via-primary-glow to-accent" />}
          </div>
          <div className="p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap gap-2 mb-3">
                  <PresenterBadge type={idea.presenter_type} companyName={companyName} />
                  <FounderVerifiedBadge userId={idea.user_id} size="md" label="Verified founder" />
                  <Badge>{idea.category}</Badge>
                  <Badge variant="outline">{idea.stage?.replace("_"," ")}</Badge>
                </div>
                <h1 className="font-display text-3xl md:text-4xl font-bold">{idea.title}</h1>
                {idea.tagline && <p className="mt-2 text-lg text-muted-foreground">{idea.tagline}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {canSeeHistory && (
                  <Button asChild variant="outline">
                    <Link to={`/app/ideas/${idea.id}/history`}><History className="h-4 w-4 mr-1" /> Contribution history</Link>
                  </Button>
                )}
                <Button variant="outline" onClick={toggleFav}><Heart className={`h-4 w-4 mr-1 ${isFav ? "fill-destructive text-destructive" : ""}`} /> {isFav ? "Saved" : "Save"}</Button>
                {role === "investor" && user?.id !== idea.user_id && idea.has_detailed_pitch && unlockState && (
                  canRequestAccess(unlockState) ? (
                    <Button className="bg-gradient-primary" onClick={showUnlock}><KeyRound className="h-4 w-4 mr-1" /> Unlock Idea</Button>
                  ) : (
                    <Button variant="outline" onClick={showUnlock} aria-label={`Unlock status: ${UNLOCK_STATUS_LABELS[unlockState]}`}>
                      {unlockState === "granted" ? <LockKeyholeOpen className="h-4 w-4 mr-1" /> : <LockKeyhole className="h-4 w-4 mr-1" />}
                      {unlockState === "granted" ? "Unlocked" : UNLOCK_STATUS_LABELS[unlockState]}
                    </Button>
                  )
                )}
                {role === "investor" && user?.id !== idea.user_id && (
                  <Button variant={idea.has_detailed_pitch ? "outline" : "default"} className={idea.has_detailed_pitch ? "" : "bg-gradient-primary"} onClick={sendProposal}><Send className="h-4 w-4 mr-1" /> Send proposal</Button>
                )}
              </div>
            </div>
          </div>
        </Card>

        <div className="grid md:grid-cols-3 gap-6 items-start">
          <div className="md:col-span-2 space-y-6 min-w-0">
            <Card className="glass-card p-6">
              <h3 className="font-display font-semibold text-lg">About this venture</h3>
              <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground leading-relaxed">{idea.description ?? "No description provided yet."}</p>
              {idea.video_url && (
                <a href={idea.video_url} target="_blank" rel="noopener" className="inline-block mt-6 text-primary text-sm hover:underline">▶ Watch pitch video</a>
              )}
            </Card>
            <PublicMaterials ideaId={idea.id} />
            <PresenterProfile type={idea.presenter_type} presenter={presenter} profile={profile} ideaStage={idea.stage} />
          </div>
          <div className="space-y-4">
            <Card className="glass-card p-6">
              <div className="text-xs text-muted-foreground">Funding goal</div>
              <div className="font-display text-2xl font-bold mt-1">${Number(idea.funding_target).toLocaleString()}</div>
              <Progress value={pct} className="mt-3 h-2" />
              <div className="text-xs text-muted-foreground mt-2">${Number(idea.funding_raised).toLocaleString()} raised · {pct.toFixed(0)}%</div>
              {idea.equity_offered && <div className="mt-3 text-sm">Equity offered: <span className="font-semibold">{idea.equity_offered}%</span></div>}
            </Card>
            {isCompany && (
              <Card className="glass-card p-6">
                <div className="text-xs text-muted-foreground mb-3">Company</div>
                <div className="flex items-center gap-3">
                  <CompanyLogo name={companyName || "Company"} url={presenter?.company_logo_url} className="h-11 w-11" />
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{companyName || "Company details not added yet"}</div>
                    {(presenter?.company_industry || presenter?.company_stage) && (
                      <div className="text-xs text-muted-foreground">
                        {[presenter?.company_industry, companyStageLabel(presenter?.company_stage)].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                </div>
                {companyPage?.is_published ? (
                  <Button asChild variant="outline" className="w-full mt-4" size="sm">
                    <Link to={companyPath(companyPage.slug)}><Building2 className="h-3.5 w-3.5 mr-1" /> View company page</Link>
                  </Button>
                ) : user?.id === idea.user_id && companyName ? (
                  <Button asChild variant="outline" className="w-full mt-4" size="sm">
                    <Link to="/app/microsite?tab=companies">
                      <Building2 className="h-3.5 w-3.5 mr-1" /> {companyPage ? "Company page is hidden: manage it" : "Set up the company page"}
                    </Link>
                  </Button>
                ) : null}
              </Card>
            )}
            <Card className="glass-card p-6">
              <div className="text-xs text-muted-foreground mb-3">{isCompany ? "Presented on behalf of the company by" : "Founder"}</div>
              <div className="flex items-center gap-3">
                <Avatar className="h-11 w-11 flex-shrink-0">
                  {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={profile.full_name ?? "Founder"} />}
                  <AvatarFallback className="bg-gradient-primary text-white text-sm">{initialsOf(displayName(profile?.full_name))}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
                    <span className="font-semibold break-words min-w-0">{profile?.full_name ?? "Founder"}</span>
                    <FounderVerifiedBadge userId={idea.user_id} />
                  </div>
                  {profile?.headline && <div className="text-xs text-muted-foreground">{profile.headline}</div>}
                </div>
              </div>
              {(user?.id !== idea.user_id || micrositeSlug) && (
                <div className="mt-4 space-y-2">
                  {user?.id !== idea.user_id && (
                    <Button variant="outline" className="w-full" size="sm" onClick={messageFounder}><MessageSquare className="h-3.5 w-3.5 mr-1" /> Message</Button>
                  )}
                  {micrositeSlug && (
                    <Button asChild variant="outline" className="w-full" size="sm">
                      <Link to={micrositePath(micrositeSlug)}><Globe className="h-3.5 w-3.5 mr-1" /> View microsite</Link>
                    </Button>
                  )}
                </div>
              )}
            </Card>
          </div>
        </div>

        <PitchAccessCard idea={idea} userId={user?.id} role={role} unlockSignal={unlockSignal} onStateChange={setUnlockState} />
      </div>
      {user && (
        <SendProposalDialog open={proposalOpen} onOpenChange={setProposalOpen} idea={idea} investorId={user.id} />
      )}
    </AppShell>
  );
};
export default IdeaDetail;
