import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowRight, Award, Boxes, Building2, CalendarDays, ExternalLink, Lightbulb, Linkedin, Link2, MapPin, MessageSquare, TrendingUp, Users,
} from "lucide-react";
import { IdeaCardItem } from "@/components/IdeaCardItem";
import { FounderVerifiedBadge } from "@/components/identity/VerifiedBadge";
import { PageSkeleton, PublicHeader, Section } from "@/components/microsite/PublicBits";
import { usePageMeta } from "@/hooks/usePageMeta";
import { CompanyLogo } from "@/components/pitch/PresenterProfile";
import { AchievementList } from "@/components/profile/ProfileDisplay";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { companyUrl, loadPublicCompanyPage, PublicCompanyBundle } from "@/lib/companyMicrosite";
import { displayName, initialsOf } from "@/lib/messages";
import { micrositePath, safeHttpUrl } from "@/lib/microsite";
import { companyStageLabel } from "@/lib/presenter";

const Prose = ({ children }: { children: string }) => (
  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{children}</p>
);

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 py-2.5 border-b border-border/70 last:border-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="font-medium text-right min-w-0 break-words">{children}</dd>
  </div>
);

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

// Public page of a company an entrepreneur pitches ideas for: /companies/<slug>.
const CompanyMicrosite = () => {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [bundle, setBundle] = useState<PublicCompanyBundle | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancel = false;
    setState("loading");
    loadPublicCompanyPage(slug).then(
      result => { if (cancel) return; setBundle(result); setState(result ? "ready" : "missing"); },
      () => { if (!cancel) { setBundle(null); setState("missing"); } },
    );
    return () => { cancel = true; };
  }, [slug]);

  const company = bundle?.page.company;
  usePageMeta(
    company?.company_name || null,
    bundle?.page.extras.tagline || company?.company_description || `${company?.company_name ?? "This company"} on PitchBridge Ventures`,
  );

  if (state === "loading") return <PageSkeleton />;

  if (state === "missing" || !bundle || !company) {
    return (
      <div className="min-h-screen bg-background">
        <PublicHeader />
        <div className="container mx-auto py-28 text-center max-w-md">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-5"><Building2 className="h-7 w-7 text-muted-foreground" /></div>
          <h1 className="font-display text-2xl font-bold">This page isn&apos;t available</h1>
          <p className="mt-2 text-sm text-muted-foreground">The address may be wrong, or the company&apos;s page hasn&apos;t been published yet.</p>
          <Button asChild className="mt-6 bg-gradient-primary"><Link to="/explore">Explore startup ideas</Link></Button>
        </div>
      </div>
    );
  }

  const { page, representative, founderSlug, ideas } = bundle;
  const { extras } = page;
  const isOwner = user?.id === page.user_id;
  const name = company.company_name;
  const stage = companyStageLabel(company.company_stage);
  const website = safeHttpUrl(company.company_website);
  const linkedin = safeHttpUrl(extras.linkedin_url);
  const repName = displayName(representative?.full_name);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(companyUrl(page.slug));
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link. Copy it from your browser's address bar instead.");
    }
  };

  // The company is reached through the entrepreneur who presents it.
  const contact = () => {
    if (!user) return navigate("/auth");
    const firstName = representative?.full_name?.trim().split(/\s+/)[0];
    navigate(`/app/messages?with=${page.user_id}`, {
      state: { draft: `Hi${firstName ? ` ${firstName}` : ""}, I came across ${name} on PitchBridge and would love to learn more about the company.` },
    });
  };

  const outline = "bg-white/10 border-white/25 text-white hover:bg-white/20 hover:text-white";

  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />

      {isOwner && !page.is_published && (
        <div className="bg-warning/15 border-b border-warning/30 text-sm">
          <div className="container mx-auto py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span>This is a preview. Only you can see this company page until you publish it.</span>
            <Link to="/app/microsite?tab=companies" className="font-medium text-primary underline">Open the editor</Link>
          </div>
        </div>
      )}

      <section className="hero-bg relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-mesh opacity-60" />
        <div className="container mx-auto relative py-12 md:py-16 flex flex-col md:flex-row md:items-center gap-6 md:gap-8">
          <CompanyLogo name={name} url={company.company_logo_url} className="h-28 w-28 md:h-36 md:w-36 ring-4 ring-white/20 shadow-elegant" initialsClassName="text-4xl md:text-5xl" />
          <div className="min-w-0 flex-1">
            <Badge className="bg-white/10 text-white border border-white/20 hover:bg-white/10"><Building2 className="h-3 w-3 mr-1" /> Company</Badge>
            <h1 className="mt-3 font-display text-3xl md:text-5xl font-bold text-white text-balance break-words">{name}</h1>
            {extras.tagline && <p className="mt-2 text-lg text-white/75 max-w-2xl">{extras.tagline}</p>}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/65">
              {company.company_industry && <span className="flex items-center gap-1.5"><Lightbulb className="h-3.5 w-3.5" /> {company.company_industry}</span>}
              {stage && <span className="flex items-center gap-1.5"><TrendingUp className="h-3.5 w-3.5" /> {stage}</span>}
              {extras.founded_year && <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" /> Founded {extras.founded_year}</span>}
              {extras.headquarters && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> {extras.headquarters}</span>}
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {!isOwner && (
                <Button onClick={contact} className="bg-white text-primary hover:bg-white/90"><MessageSquare className="h-4 w-4 mr-1.5" /> Contact</Button>
              )}
              {website && (
                <Button asChild variant="outline" className={outline}>
                  <a href={website} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink className="h-4 w-4 mr-1.5" /> Website</a>
                </Button>
              )}
              {linkedin && (
                <Button asChild variant="outline" className={outline}>
                  <a href={linkedin} target="_blank" rel="noopener noreferrer nofollow"><Linkedin className="h-4 w-4 mr-1.5" /> LinkedIn</a>
                </Button>
              )}
              <Button variant="outline" onClick={copyLink} className={outline}><Link2 className="h-4 w-4 mr-1.5" /> Copy link</Button>
            </div>
          </div>
        </div>
      </section>

      <main className="container mx-auto py-10 grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {company.company_description && (
            <Section icon={Building2} title="About the company"><Prose>{company.company_description}</Prose></Section>
          )}

          <Section icon={Lightbulb} title={`Startup ideas${ideas.length ? ` (${ideas.length})` : ""}`}>
            {ideas.length === 0 ? (
              <p className="text-sm text-muted-foreground">No published startup ideas from {name} yet.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-5">
                {ideas.map(idea => <IdeaCardItem key={idea.id} idea={idea} founderId={page.user_id} />)}
              </div>
            )}
            {ideas.length > 0 && !user && (
              <p className="mt-5 text-xs text-muted-foreground">
                Sign in to open a pitch. Detailed pitches stay confidential and are shared only when the entrepreneur approves your request.
              </p>
            )}
          </Section>

          {company.company_business_model && (
            <Section icon={TrendingUp} title="Business model"><Prose>{company.company_business_model}</Prose></Section>
          )}

          {company.company_products && (
            <Section icon={Boxes} title="Products & services"><Prose>{company.company_products}</Prose></Section>
          )}

          {company.founding_team.length > 0 && (
            <Section icon={Users} title="Founding team">
              <ul className="grid sm:grid-cols-2 gap-4">
                {company.founding_team.map((member, i) => (
                  <li key={i} className="flex gap-3 rounded-xl border border-border bg-background/50 p-4">
                    <Avatar className="h-10 w-10 flex-shrink-0">
                      <AvatarFallback className="bg-gradient-accent text-white text-sm">{initialsOf(member.name || "?")}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="font-semibold leading-snug break-words">{member.name}</div>
                      {member.role && <div className="text-xs text-primary font-medium mt-0.5">{member.role}</div>}
                      {member.background && <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{member.background}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {company.achievements.length > 0 && (
            <Section icon={Award} title="Achievements & progress"><AchievementList items={company.achievements} /></Section>
          )}
        </div>

        <aside className="space-y-6 min-w-0">
          <Card className="glass-card p-6 md:p-7" aria-label="Represented by">
            <div className="text-xs text-muted-foreground mb-3">Represented on PitchBridge by</div>
            <div className="flex items-center gap-3">
              <Avatar className="h-12 w-12 flex-shrink-0">
                {representative?.avatar_url && <AvatarImage src={representative.avatar_url} alt={repName} />}
                <AvatarFallback className="bg-gradient-primary text-white">{initialsOf(repName)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold break-words">{repName}</span>
                  <FounderVerifiedBadge userId={page.user_id} />
                </div>
                {representative?.headline && <div className="text-xs text-muted-foreground">{representative.headline}</div>}
              </div>
            </div>
            {(founderSlug || !isOwner) && (
              <div className="mt-4 space-y-2">
                {founderSlug && (
                  <Button asChild variant="outline" size="sm" className="w-full">
                    <Link to={micrositePath(founderSlug)}>View profile <ArrowRight className="h-3.5 w-3.5 ml-1" /></Link>
                  </Button>
                )}
                {!isOwner && (
                  <Button variant="outline" size="sm" className="w-full" onClick={contact}><MessageSquare className="h-3.5 w-3.5 mr-1" /> Message {repName.split(/\s+/)[0]}</Button>
                )}
              </div>
            )}
          </Card>

          {(company.company_industry || stage || extras.founded_year || extras.headquarters || website) && (
            <Card className="glass-card p-6 md:p-7">
              <h2 className="font-display font-semibold text-lg">At a glance</h2>
              <dl className="mt-3 text-sm">
                {company.company_industry && <Fact label="Industry">{company.company_industry}</Fact>}
                {stage && <Fact label="Stage">{stage}</Fact>}
                {extras.founded_year && <Fact label="Founded">{extras.founded_year}</Fact>}
                {extras.headquarters && <Fact label="Based in">{extras.headquarters}</Fact>}
                {website && (
                  <Fact label="Website">
                    <a href={website} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">{hostOf(website)}</a>
                  </Fact>
                )}
              </dl>
            </Card>
          )}

          <Card className="p-6 bg-gradient-primary text-white border-0 shadow-elegant">
            <h2 className="font-display font-semibold text-lg">Invest in the next big idea</h2>
            <p className="mt-2 text-sm text-white/70">PitchBridge connects entrepreneurs with investors, with confidential pitches shared only on approval.</p>
            <Button asChild className="mt-4 w-full bg-white text-primary hover:bg-white/90"><Link to={user ? "/app" : "/auth?mode=signup"}>{user ? "Go to dashboard" : "Join PitchBridge"}</Link></Button>
          </Card>
        </aside>
      </main>
    </div>
  );
};

export default CompanyMicrosite;
