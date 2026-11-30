import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowRight, Award, Briefcase, Building2, ExternalLink, GraduationCap, Lightbulb, Linkedin, Link2, MapPin, MessageSquare, Sparkles, UserRound,
} from "lucide-react";
import { IdeaCardItem } from "@/components/IdeaCardItem";
import { FounderVerifiedBadge } from "@/components/identity/VerifiedBadge";
import { PageSkeleton, PublicHeader, Section } from "@/components/microsite/PublicBits";
import { usePageMeta } from "@/hooks/usePageMeta";
import { CompanyLogo } from "@/components/pitch/PresenterProfile";
import { AchievementList, EducationTimeline, ExperienceTimeline, SkillBadges } from "@/components/profile/ProfileDisplay";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { companyPath, loadPublishedCompanyPages, mergeCompanyPages } from "@/lib/companyMicrosite";
import { displayName, initialsOf } from "@/lib/messages";
import { loadPublicMicrosite, micrositeUrl, PublicMicrositeBundle, safeHttpUrl } from "@/lib/microsite";
import { companyStageLabel, loadMicrositeCompanies, PublicCompany } from "@/lib/presenter";

// A company the entrepreneur presents pitches for, with links to its own page and to those pitches.
const CompanyEntry = ({ company }: { company: PublicCompany }) => {
  const stage = companyStageLabel(company.stage);
  return (
    <li className="flex gap-4">
      <CompanyLogo name={company.name} url={company.logo_url} className="h-14 w-14" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-lg leading-snug break-words">
            {company.slug
              ? <Link to={companyPath(company.slug)} className="hover:text-primary">{company.name}</Link>
              : company.name}
          </h3>
          {stage && <Badge variant="secondary">{stage}</Badge>}
          {company.industry && <Badge variant="outline">{company.industry}</Badge>}
        </div>
        {company.tagline && <p className="mt-1 text-sm font-medium">{company.tagline}</p>}
        {company.description && <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed whitespace-pre-line line-clamp-4">{company.description}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {company.slug && (
            <Link to={companyPath(company.slug)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              Company page <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {company.website && (
            <a href={company.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-primary hover:underline">
              <ExternalLink className="h-3.5 w-3.5" /> {new URL(company.website).hostname.replace(/^www\./, "")}
            </a>
          )}
          {company.ideas.length > 0 && (
            <span className="text-muted-foreground">
              {company.ideas.length === 1 ? "Pitch: " : "Pitches: "}
              {company.ideas.map((idea, i) => (
                <span key={idea.id}>
                  {i > 0 && ", "}
                  <Link to={`/app/ideas/${idea.id}`} className="text-foreground font-medium hover:text-primary">{idea.title}</Link>
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
    </li>
  );
};

const EntrepreneurMicrosite = () => {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [bundle, setBundle] = useState<(PublicMicrositeBundle & { companies: PublicCompany[] }) | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancel = false;
    setState("loading");
    loadPublicMicrosite(slug).then(async found => {
      if (!found) return null;
      // Company pitches: their company names for the cards, and the companies themselves for their own section,
      // each linked to its own company page when that page is published.
      const [{ ideas, companies }, pages] = await Promise.all([
        loadMicrositeCompanies(found.ideas),
        loadPublishedCompanyPages(found.site.user_id),
      ]);
      return { ...found, ideas, companies: mergeCompanyPages(companies, pages) };
    }).then(
      result => { if (cancel) return; setBundle(result); setState(result ? "ready" : "missing"); },
      () => { if (!cancel) { setBundle(null); setState("missing"); } },
    );
    return () => { cancel = true; };
  }, [slug]);

  const name = bundle ? displayName(bundle.profile?.full_name) : "";

  // Browser tab title and search-result description for this page.
  usePageMeta(bundle ? name : null, bundle?.profile?.headline || bundle?.profile?.bio || `${name} on PitchBridge Ventures`);

  if (state === "loading") return <PageSkeleton />;

  if (state === "missing" || !bundle) {
    return (
      <div className="min-h-screen bg-background">
        <PublicHeader />
        <div className="container mx-auto py-28 text-center max-w-md">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-5"><UserRound className="h-7 w-7 text-muted-foreground" /></div>
          <h1 className="font-display text-2xl font-bold">This page isn&apos;t available</h1>
          <p className="mt-2 text-sm text-muted-foreground">The address may be wrong, or the entrepreneur hasn&apos;t published their page yet.</p>
          <Button asChild className="mt-6 bg-gradient-primary"><Link to="/explore">Explore startup ideas</Link></Button>
        </div>
      </div>
    );
  }

  const { site, profile, ideas, companies } = bundle;
  const isOwner = user?.id === site.user_id;
  const website = safeHttpUrl(profile?.website);
  const linkedin = safeHttpUrl(site.linkedin_url);
  const hasCompany = !!(profile?.company || site.company_role || site.company_industry || site.company_description);
  const companyLine = [site.company_role, profile?.company].filter(Boolean).join(" at ");

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(micrositeUrl(site.slug));
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link. Copy it from your browser's address bar instead.");
    }
  };

  const messageEntrepreneur = () => {
    if (!user) return navigate("/auth");
    const firstName = profile?.full_name?.trim().split(/\s+/)[0];
    navigate(`/app/messages?with=${site.user_id}`, {
      state: { draft: `Hi${firstName ? ` ${firstName}` : ""}, I came across your page on PitchBridge and would love to learn more about what you're building.` },
    });
  };

  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />

      {isOwner && !site.is_published && (
        <div className="bg-warning/15 border-b border-warning/30 text-sm">
          <div className="container mx-auto py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span>This is a preview. Only you can see this page until you publish it.</span>
            <Link to="/app/microsite" className="font-medium text-primary underline">Open the editor</Link>
          </div>
        </div>
      )}

      <section className="hero-bg relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-mesh opacity-60" />
        <div className="container mx-auto relative py-12 md:py-16 flex flex-col md:flex-row md:items-center gap-6 md:gap-8">
          <Avatar className="h-28 w-28 md:h-36 md:w-36 ring-4 ring-white/20 shadow-elegant flex-shrink-0">
            {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={name} />}
            <AvatarFallback className="bg-gradient-accent text-white text-4xl">{initialsOf(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <Badge className="bg-white/10 text-white border border-white/20 hover:bg-white/10"><Sparkles className="h-3 w-3 mr-1" /> Entrepreneur</Badge>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="font-display text-3xl md:text-5xl font-bold text-white text-balance break-words min-w-0">{name}</h1>
              <FounderVerifiedBadge userId={site.user_id} tone="onDark" size="md" />
            </div>
            {profile?.headline && <p className="mt-2 text-lg text-white/75 max-w-2xl">{profile.headline}</p>}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/65">
              {companyLine && <span className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> {companyLine}</span>}
              {profile?.location && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> {profile.location}</span>}
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {!isOwner && (
                <Button onClick={messageEntrepreneur} className="bg-white text-primary hover:bg-white/90"><MessageSquare className="h-4 w-4 mr-1.5" /> Message</Button>
              )}
              {website && (
                <Button asChild variant="outline" className="bg-white/10 border-white/25 text-white hover:bg-white/20 hover:text-white">
                  <a href={website} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink className="h-4 w-4 mr-1.5" /> Website</a>
                </Button>
              )}
              {linkedin && (
                <Button asChild variant="outline" className="bg-white/10 border-white/25 text-white hover:bg-white/20 hover:text-white">
                  <a href={linkedin} target="_blank" rel="noopener noreferrer nofollow"><Linkedin className="h-4 w-4 mr-1.5" /> LinkedIn</a>
                </Button>
              )}
              <Button variant="outline" onClick={copyLink} className="bg-white/10 border-white/25 text-white hover:bg-white/20 hover:text-white">
                <Link2 className="h-4 w-4 mr-1.5" /> Copy link
              </Button>
            </div>
          </div>
        </div>
      </section>

      <main className="container mx-auto py-10 grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {profile?.bio && (
            <Section icon={UserRound} title="About">
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{profile.bio}</p>
            </Section>
          )}

          <Section icon={Lightbulb} title={`Startup ideas${ideas.length ? ` (${ideas.length})` : ""}`}>
            {ideas.length === 0 ? (
              <p className="text-sm text-muted-foreground">No published startup ideas yet.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-5">
                {ideas.map(idea => <IdeaCardItem key={idea.id} idea={idea} founderId={site.user_id} />)}
              </div>
            )}
            {ideas.length > 0 && !user && (
              <p className="mt-5 text-xs text-muted-foreground">
                Sign in to open a pitch. Detailed pitches stay confidential and are shared only when the entrepreneur approves your request.
              </p>
            )}
          </Section>

          {companies.length > 0 && (
            <Section icon={Building2} title="Companies">
              <p className="-mt-2 mb-5 text-sm text-muted-foreground">Companies {name} presents ideas for.</p>
              <ul className="space-y-6">
                {companies.map(company => <CompanyEntry key={company.name.toLowerCase()} company={company} />)}
              </ul>
            </Section>
          )}

          {site.experience.length > 0 && (
            <Section icon={Briefcase} title="Experience">
              <ExperienceTimeline items={site.experience} />
            </Section>
          )}

          {site.education.length > 0 && (
            <Section icon={GraduationCap} title="Education">
              <EducationTimeline items={site.education} />
            </Section>
          )}

          {site.achievements.length > 0 && (
            <Section icon={Award} title="Achievements">
              <AchievementList items={site.achievements} />
            </Section>
          )}
        </div>

        <aside className="space-y-6 min-w-0">
          {hasCompany && (
            <Section icon={Building2} title="Company">
              <div className="space-y-2 text-sm">
                {profile?.company && <div className="font-display text-lg font-semibold">{profile.company}</div>}
                {site.company_role && <div className="text-muted-foreground">{site.company_role}</div>}
                {site.company_industry && <Badge variant="outline">{site.company_industry}</Badge>}
                {site.company_description && <p className="pt-1 text-muted-foreground leading-relaxed whitespace-pre-line">{site.company_description}</p>}
              </div>
            </Section>
          )}

          {site.skills.length > 0 && (
            <Section icon={Sparkles} title="Skills & expertise">
              <SkillBadges skills={site.skills} />
            </Section>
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

export default EntrepreneurMicrosite;
