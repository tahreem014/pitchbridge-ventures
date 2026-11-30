import { ReactNode } from "react";
import { Award, Boxes, Briefcase, Building2, ExternalLink, GraduationCap, Sparkles, TrendingUp, UserRound, Users } from "lucide-react";
import { AchievementList, EducationTimeline, ExperienceTimeline, SkillBadges } from "@/components/profile/ProfileDisplay";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { displayName, initialsOf } from "@/lib/messages";
import { safeHttpUrl } from "@/lib/microsite";
import {
  companyStageLabel, emptyPresenter, hasCompanyDetails, hasIndividualDetails, ideaStageLabel, PresenterForm, presenterTypeOf,
} from "@/lib/presenter";

type FounderProfile = { full_name?: string | null; avatar_url?: string | null; headline?: string | null; bio?: string | null } | null;

const Part = ({ icon: Icon, title, children }: { icon: typeof Award; title: string; children: ReactNode }) => (
  <section className="pt-6 border-t border-border/70">
    <h4 className="flex items-center gap-2 font-semibold text-sm uppercase tracking-wide text-muted-foreground">
      <Icon className="h-4 w-4 text-primary" /> {title}
    </h4>
    <div className="mt-4">{children}</div>
  </section>
);

const Prose = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{children}</p>
);

// "Presented by an individual entrepreneur" / "Presented by a company" header used by both layouts.
const Kind = ({ company }: { company: boolean }) => (
  <div className="flex items-center gap-2">
    <span className="h-8 w-8 rounded-lg bg-gradient-primary flex items-center justify-center flex-shrink-0">
      {company ? <Building2 className="h-4 w-4 text-white" /> : <UserRound className="h-4 w-4 text-white" />}
    </span>
    <h3 className="font-display font-semibold text-lg">{company ? "Presented by a company" : "Presented by an individual entrepreneur"}</h3>
  </div>
);

export const CompanyLogo = ({ name, url, className = "h-16 w-16", initialsClassName = "text-lg" }: {
  name: string; url?: string | null; className?: string; initialsClassName?: string;
}) => {
  const src = safeHttpUrl(url);
  return (
    <div className={`${className} rounded-xl border border-border bg-background flex items-center justify-center overflow-hidden flex-shrink-0`}>
      {src
        ? <img src={src} alt={`${name} logo`} className="h-full w-full object-contain p-1" />
        : <span className={`font-display font-bold text-primary ${initialsClassName}`}>{initialsOf(name)}</span>}
    </div>
  );
};

// The presenter section of a pitch: who is behind the idea, laid out for the chosen presentation type.
export const PresenterProfile = ({ type, presenter, profile, ideaStage }: {
  type: unknown; presenter: PresenterForm | null; profile: FounderProfile; ideaStage?: string | null;
}) => {
  const p = presenter ?? emptyPresenter();

  if (presenterTypeOf(type) === "company") {
    const name = p.company_name || "Company";
    const website = safeHttpUrl(p.company_website);
    const stage = companyStageLabel(p.company_stage);
    return (
      <Card className="glass-card p-6 md:p-8" aria-label="Presenter">
        <Kind company />
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-4">
          <CompanyLogo name={name} url={p.company_logo_url} />
          <div className="min-w-0 flex-1">
            <div className="font-display text-2xl font-bold break-words">{name}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {p.company_industry && <Badge variant="outline">{p.company_industry}</Badge>}
              {stage && <Badge variant="secondary">{stage}</Badge>}
              {website && (
                <a href={website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                  <ExternalLink className="h-3.5 w-3.5" /> {new URL(website).hostname.replace(/^www\./, "")}
                </a>
              )}
            </div>
          </div>
        </div>

        {!hasCompanyDetails(p) && !p.achievements.length ? (
          <p className="mt-6 text-sm text-muted-foreground">The company has not added more details yet.</p>
        ) : (
          <div className="mt-6 space-y-6">
            {p.company_description && <Part icon={Building2} title="About the company"><Prose>{p.company_description}</Prose></Part>}
            {p.company_business_model && <Part icon={TrendingUp} title="Business model"><Prose>{p.company_business_model}</Prose></Part>}
            {p.company_products && <Part icon={Boxes} title="Products & services"><Prose>{p.company_products}</Prose></Part>}
            {p.founding_team.length > 0 && (
              <Part icon={Users} title="Founding team">
                <ul className="grid xl:grid-cols-2 gap-4">
                  {p.founding_team.map((member, i) => (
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
              </Part>
            )}
            {p.achievements.length > 0 && <Part icon={Award} title="Achievements & progress"><AchievementList items={p.achievements} /></Part>}
          </div>
        )}
      </Card>
    );
  }

  const name = displayName(profile?.full_name);
  // Ideas from before this feature have no presenter row yet: their profile bio stands in for the introduction.
  const intro = p.intro || profile?.bio || "";
  const stage = ideaStageLabel(ideaStage);
  return (
    <Card className="glass-card p-6 md:p-8" aria-label="Presenter">
      <Kind company={false} />
      <div className="mt-6 flex items-center gap-4">
        <Avatar className="h-16 w-16 flex-shrink-0">
          {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={name} />}
          <AvatarFallback className="bg-gradient-primary text-white text-lg">{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="font-display text-2xl font-bold break-words">{name}</div>
          {profile?.headline && <div className="text-sm text-muted-foreground">{profile.headline}</div>}
          {stage && <div className="mt-2"><Badge variant="secondary">Idea stage: {stage}</Badge></div>}
        </div>
      </div>

      {!intro && !hasIndividualDetails(p) ? (
        <p className="mt-6 text-sm text-muted-foreground">The entrepreneur has not added their background for this pitch yet.</p>
      ) : (
        <div className="mt-6 space-y-6">
          {intro && <Part icon={UserRound} title="Introduction"><Prose>{intro}</Prose></Part>}
          {p.skills.length > 0 && <Part icon={Sparkles} title="Skills & expertise"><SkillBadges skills={p.skills} /></Part>}
          {p.experience.length > 0 && <Part icon={Briefcase} title="Experience"><ExperienceTimeline items={p.experience} /></Part>}
          {p.education.length > 0 && <Part icon={GraduationCap} title="Education & background"><EducationTimeline items={p.education} /></Part>}
          {p.achievements.length > 0 && <Part icon={Award} title="Achievements"><AchievementList items={p.achievements} /></Part>}
        </div>
      )}
    </Card>
  );
};
