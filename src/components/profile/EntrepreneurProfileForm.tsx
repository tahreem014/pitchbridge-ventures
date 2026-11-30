import { ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, ExternalLink, Globe, Loader2, Lock } from "lucide-react";
import { IdentitySubmission } from "@/components/identity/IdentitySubmission";
import { StatusPill } from "@/components/identity/VerificationStatus";
import { ProfilePhotoField } from "@/components/profile/ProfilePhotoField";
import { AchievementsEditor, EducationEditor, ExperienceEditor, Field, SkillsEditor } from "@/components/profile/ProfileEditors";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useMyVerification } from "@/hooks/useIdentityVerification";
import { supabase } from "@/integrations/supabase/client";
import { emit, PROFILE_CHANGED } from "@/lib/events";
import { cleanLegalName, identityErrorMessage, validateLegalName } from "@/lib/identityVerification";
import {
  AchievementItem, cleanAchievements, cleanEducation, cleanExperience, cleanSkills, EducationItem, ExperienceItem,
  MAX_SKILLS, micrositePath, normalizeLinkedIn, readAchievements, readEducation, readExperience, readSkills, slugify, withSuffix,
} from "@/lib/microsite";
import {
  BIO_MIN, GAP_INFO, isProfileSection, loadMyProfileCompletion, ProfileGap, profileGaps, ProfileSection, safeAppPath, SECTION_IDS, validateProfileForm,
} from "@/lib/profileCompletion";
import { cn } from "@/lib/utils";

// The entrepreneur profile & identity form. One page, four sections:
//   1. Personal information      -> profiles (public)
//   2. Professional background   -> entrepreneur_microsites (public on the microsite)
//   3. Contact & links           -> profiles.website, entrepreneur_microsites.linkedin_url (public)
//   4. Identity verification     -> identity_verifications + private bucket (never public)
// The public microsite reads the same rows, so nothing is entered twice. Publishing a pitch needs every required item
// (the database checks it again when a pitch is published).

type Personal = { full_name: string; headline: string; bio: string; company: string; website: string; location: string };
type Professional = { skills: string[]; education: EducationItem[]; experience: ExperienceItem[]; achievements: AchievementItem[]; linkedin_url: string };

const BLANK_PERSONAL: Personal = { full_name: "", headline: "", bio: "", company: "", website: "", location: "" };
const BLANK_PRO: Professional = { skills: [], education: [], experience: [], achievements: [], linkedin_url: "" };

const SECTION_GAPS: Record<ProfileSection, ProfileGap[]> = {
  personal: ["name", "photo", "bio"],
  professional: ["skills", "education", "experience"],
  links: [],
  identity: ["identity"],
};

const Section = ({ id, step, title, description, status, children }: {
  id: string; step: number; title: string; description: string; status: ReactNode; children: ReactNode;
}) => (
  <Card id={id} className="glass-card p-6 md:p-7 scroll-mt-20" aria-labelledby={`${id}-title`} role="region">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <span className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-full bg-primary/10 text-primary text-sm font-semibold flex items-center justify-center" aria-hidden="true">{step}</span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="font-display font-semibold text-lg">{title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      {status}
    </div>
    <div className="mt-5 space-y-5">{children}</div>
  </Card>
);

const Needs = ({ gaps }: { gaps: ProfileGap[] }) => gaps.length === 0
  ? <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Complete</span>
  : <span className="inline-flex items-center rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-foreground">{gaps.length} to complete</span>;

const Optional = () => <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Optional</span>;

export const EntrepreneurProfileForm = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeAppPath(params.get("next"));
  const wantedSection = params.get("section");
  const identity = useMyVerification();

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [personal, setPersonal] = useState<Personal>(BLANK_PERSONAL);
  const [savedName, setSavedName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [pro, setPro] = useState<Professional>(BLANK_PRO);
  // The microsite as stored: its address and whether it is public. Null until the first save creates it.
  const [site, setSite] = useState<{ slug: string; published: boolean } | null>(null);
  const [skillDraft, setSkillDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancel = false;
    (async () => {
      const [profileRes, siteRes] = await Promise.all([
        supabase.from("profiles").select("full_name, headline, bio, company, website, location, avatar_url").eq("id", user.id).maybeSingle(),
        supabase.from("entrepreneur_microsites").select("*").eq("user_id", user.id).maybeSingle(),
      ]);
      if (cancel) return;
      if (profileRes.error || siteRes.error) {
        setLoadError((profileRes.error ?? siteRes.error)?.message ?? "Could not load your profile.");
        setLoaded(true);
        return;
      }
      const p = profileRes.data as (Partial<Personal> & { avatar_url?: string | null }) | null;
      setPersonal({
        full_name: p?.full_name ?? "", headline: p?.headline ?? "", bio: p?.bio ?? "",
        company: p?.company ?? "", website: p?.website ?? "", location: p?.location ?? "",
      });
      setSavedName(cleanLegalName(p?.full_name ?? ""));
      setAvatarUrl(p?.avatar_url ?? null);
      const row = siteRes.data as Record<string, unknown> | null;
      if (row) {
        setPro({
          skills: readSkills(row.skills), education: readEducation(row.education), experience: readExperience(row.experience),
          achievements: readAchievements(row.achievements), linkedin_url: typeof row.linkedin_url === "string" ? row.linkedin_url : "",
        });
        setSite({ slug: String(row.slug), published: row.is_published === true });
      }
      setLoaded(true);
    })();
    return () => { cancel = true; };
  }, [user]);

  // Opened from a "complete your profile" link: go to the section that needs attention.
  useEffect(() => {
    if (!loaded || !isProfileSection(wantedSection)) return;
    document.getElementById(SECTION_IDS[wantedSection])?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [loaded, wantedSection]);

  const status = identity.verification.status;
  const nameLocked = status === "pending" || status === "verified";

  const gaps = useMemo(() => profileGaps({
    fullName: personal.full_name, avatarUrl, bio: personal.bio,
    skills: cleanSkills([...pro.skills, skillDraft]), education: pro.education, experience: pro.experience,
    identity: status,
  }), [personal.full_name, avatarUrl, personal.bio, pro, skillDraft, status]);
  const sectionGaps = (s: ProfileSection) => gaps.filter(g => SECTION_GAPS[s].includes(g));
  const requiredDone = (["personal", "professional", "identity"] as ProfileSection[]).filter(s => sectionGaps(s).length === 0).length;
  const percent = Math.round(((7 - gaps.length) / 7) * 100);

  const editPersonal = (change: Partial<Personal>) => { setPersonal(p => ({ ...p, ...change })); setDirty(true); };
  const editPro = (change: Partial<Professional>) => { setPro(p => ({ ...p, ...change })); setDirty(true); };

  // Once the profile is complete, someone who came here from "publish" can go straight back.
  const continueIfComplete = async () => {
    if (!next) return;
    const answer = await loadMyProfileCompletion().catch(() => null);
    if (answer?.complete) {
      toast.success("Your profile is complete. You can publish your pitch now.");
      navigate(next);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const skills = cleanSkills([...pro.skills, skillDraft]);
    const problem = validateProfileForm({
      fullName: personal.full_name, website: personal.website, linkedin: pro.linkedin_url,
      education: pro.education, experience: pro.experience,
    });
    if (problem) { toast.error(problem); return; }

    setSaving(true);
    const name = cleanLegalName(personal.full_name);
    const profilePayload = {
      // While the name is locked it is left out, so a save never trips the lock.
      ...(nameLocked ? {} : { full_name: name }),
      headline: personal.headline.trim() || null,
      bio: personal.bio.trim() || null,
      company: personal.company.trim() || null,
      website: personal.website.trim() || null,
      location: personal.location.trim() || null,
    };
    const { error: profileError } = await supabase.from("profiles").update(profilePayload).eq("id", user.id);
    if (profileError) {
      setSaving(false);
      toast.error(identityErrorMessage(profileError));
      return;
    }

    const proPayload = {
      skills,
      education: cleanEducation(pro.education),
      experience: cleanExperience(pro.experience),
      achievements: cleanAchievements(pro.achievements),
      linkedin_url: normalizeLinkedIn(pro.linkedin_url).url,
    };
    let siteError: { code?: string; message: string } | null = null;
    let savedSite = site;
    if (site) {
      ({ error: siteError } = await supabase.from("entrepreneur_microsites").update(proPayload).eq("user_id", user.id));
    } else {
      // The first save creates the public microsite, live straight away, at an address made from the name.
      // A clash with someone else's address is retried with a short suffix.
      const base = slugify(name);
      let slug = base;
      for (let attempt = 0; attempt < 4; attempt++) {
        ({ error: siteError } = await supabase.from("entrepreneur_microsites").insert({ user_id: user.id, slug, is_published: true, ...proPayload }));
        if (!siteError || siteError.code !== "23505") break;
        slug = withSuffix(base);
      }
      if (!siteError) savedSite = { slug, published: true };
    }
    setSaving(false);
    if (siteError) {
      toast.error(`Your personal details were saved, but your professional background was not: ${siteError.message}`);
      return;
    }

    setSite(savedSite);
    setPersonal(p => ({ ...p, full_name: nameLocked ? p.full_name : name }));
    if (!nameLocked) setSavedName(name);
    setPro(p => ({ ...p, ...proPayload, linkedin_url: proPayload.linkedin_url ?? "" }));
    setSkillDraft("");
    setDirty(false);
    emit(PROFILE_CHANGED);
    const remaining = profileGaps({
      fullName: name, avatarUrl, bio: personal.bio, skills, education: proPayload.education, experience: proPayload.experience, identity: status,
    });
    if (remaining.length === 0) toast.success("Profile saved. Your profile and identity form is complete.");
    else toast.success("Profile saved", { description: `Still needed before you can publish: ${remaining.map(g => GAP_INFO[g].label.toLowerCase()).join("; ")}.` });
    if (remaining.length === 0) await continueIfComplete();
  };

  if (!user) return null;
  if (!loaded) {
    return <div className="space-y-6" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="h-40 glass-card rounded-2xl animate-pulse" />)}</div>;
  }
  if (loadError) {
    return <Card className="glass-card p-6 text-sm">Your profile could not be loaded: {loadError}</Card>;
  }

  const nameProblem = !savedName
    ? "Add your full legal name in Personal information and save your profile first."
    : validateLegalName(savedName) ?? (!nameLocked && cleanLegalName(personal.full_name) !== savedName
      ? "Save your profile first, so the name you submit is final."
      : null);

  return (
    <div className="space-y-6">
      <Card className="glass-card p-6 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Entrepreneur profile</h1>
            <p className="mt-1 text-sm text-muted-foreground max-w-xl">
              Complete all four sections before publishing your first pitch. Sections 1 to 3 build your public microsite; section 4 stays private.
            </p>
          </div>
          {site && (
            <Button asChild variant="outline" size="sm">
              <Link to={micrositePath(site.slug)} target="_blank" rel="noopener"><Globe className="h-3.5 w-3.5 mr-1.5" /> {site.published ? "View microsite" : "Preview microsite"} <ExternalLink className="h-3 w-3 ml-1.5 opacity-60" /></Link>
            </Button>
          )}
        </div>
        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{requiredDone} of 3 required sections complete</span>
            <span className="text-muted-foreground">{percent}%</span>
          </div>
          <Progress value={percent} className="h-2" aria-label="Profile completion" />
        </div>
        {gaps.length > 0 ? (
          <div className="mt-4">
            <p className="text-sm font-medium">Still needed before you can publish:</p>
            <ul className="mt-1.5 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm text-muted-foreground" aria-label="Still needed">
              {gaps.map(g => (
                <li key={g}>
                  <a href={`#${SECTION_IDS[GAP_INFO[g].section]}`} className="hover:text-foreground hover:underline">{GAP_INFO[g].label}</a>
                </li>
              ))}
            </ul>
          </div>
        ) : dirty ? (
          <p className="mt-4 text-sm text-muted-foreground">Everything is filled in. Save your changes to finish.</p>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-accent/10 p-3 text-sm">
            <span className="flex items-center gap-2 font-medium text-accent"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Your profile and identity form is complete. You can publish pitches.</span>
            {next && <Button size="sm" onClick={() => navigate(next)}>Continue <ArrowRight className="h-3.5 w-3.5 ml-1" /></Button>}
          </div>
        )}
      </Card>

      <form onSubmit={save} className="space-y-6" noValidate aria-label="Entrepreneur profile">
        <Section
          id={SECTION_IDS.personal} step={1} title="Personal information"
          description="Who you are. Shown on your microsite and next to your pitches."
          status={<Needs gaps={sectionGaps("personal")} />}
        >
          <ProfilePhotoField
            userId={user.id} avatarUrl={avatarUrl} invalid={gaps.includes("photo")}
            fallback={(personal.full_name || user.email || "?")[0]?.toUpperCase() ?? "?"}
            onChange={setAvatarUrl}
          />
          <div className="grid md:grid-cols-2 gap-4">
            <Field
              id="profile-full-name" label="Full legal name *" className="md:col-span-2"
              hint={nameLocked
                ? "Locked while your identity verification is pending or verified, because it must match your CNIC. If it is wrong, the PitchBridge reviewer can reopen your verification so you can correct it."
                : "Exactly as printed on your CNIC. This is also the name investors see."}
            >
              <Input
                id="profile-full-name" value={personal.full_name} maxLength={100} autoComplete="name" readOnly={nameLocked}
                aria-invalid={gaps.includes("name")} className={cn(nameLocked && "bg-muted/60")}
                onChange={e => editPersonal({ full_name: e.target.value })}
              />
            </Field>
            <Field id="profile-headline" label="Headline" hint="Optional, for example “Founder & CEO at Fiza Labs”.">
              <Input id="profile-headline" value={personal.headline} maxLength={120} onChange={e => editPersonal({ headline: e.target.value })} />
            </Field>
            <Field id="profile-location" label="Location" hint="Optional, for example Lahore, Pakistan.">
              <Input id="profile-location" value={personal.location} maxLength={120} onChange={e => editPersonal({ location: e.target.value })} />
            </Field>
            <Field
              id="profile-bio" label="Professional introduction *" className="md:col-span-2"
              hint={`${personal.bio.trim().length} characters${personal.bio.trim().length < BIO_MIN ? `, at least ${BIO_MIN} needed` : ""}. Who you are, what you have done and what you are building.`}
            >
              <Textarea
                id="profile-bio" rows={5} maxLength={2000} value={personal.bio} aria-invalid={gaps.includes("bio")}
                placeholder="Tell investors who you are and what you're building."
                onChange={e => editPersonal({ bio: e.target.value })}
              />
            </Field>
          </div>
        </Section>

        <Section
          id={SECTION_IDS.professional} step={2} title="Professional background"
          description="Your skills, education, work experience and achievements, shown on your microsite."
          status={<Needs gaps={sectionGaps("professional")} />}
        >
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Skills & expertise *</h3>
            <p className="text-xs text-muted-foreground">At least one, up to {MAX_SKILLS}. Press Enter after each.</p>
            <SkillsEditor skills={pro.skills} onChange={skills => editPro({ skills })} draft={skillDraft} onDraftChange={v => { setSkillDraft(v); setDirty(true); }} />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Education *</h3>
            <p className="text-xs text-muted-foreground">At least one entry with a school or university.</p>
            <EducationEditor items={pro.education} onChange={education => editPro({ education })} idPrefix="profile-" />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Work experience *</h3>
            <p className="text-xs text-muted-foreground">At least one role and organization. Internships, freelance work and your own ventures count.</p>
            <ExperienceEditor items={pro.experience} onChange={experience => editPro({ experience })} idPrefix="profile-" />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Achievements <span className="font-normal text-muted-foreground">(optional)</span></h3>
            <p className="text-xs text-muted-foreground">Awards, milestones, press or anything else that builds trust.</p>
            <AchievementsEditor items={pro.achievements} onChange={achievements => editPro({ achievements })} idPrefix="profile-" />
          </div>
          <Field id="profile-company" label="Company" hint="Optional. The company you work for or founded.">
            <Input id="profile-company" value={personal.company} maxLength={120} onChange={e => editPersonal({ company: e.target.value })} />
          </Field>
        </Section>

        <Section
          id={SECTION_IDS.links} step={3} title="Contact & professional links"
          description="Optional links shown on your microsite."
          status={<Optional />}
        >
          <div className="grid md:grid-cols-2 gap-4">
            <Field id="profile-website" label="Website">
              <Input id="profile-website" inputMode="url" maxLength={300} placeholder="https://…" value={personal.website} onChange={e => editPersonal({ website: e.target.value })} />
            </Field>
            <Field id="profile-linkedin" label="LinkedIn">
              <Input id="profile-linkedin" inputMode="url" maxLength={300} placeholder="https://www.linkedin.com/in/your-name" value={pro.linkedin_url} onChange={e => editPro({ linkedin_url: e.target.value })} />
            </Field>
          </div>
          <p className="flex gap-2 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" /> Your email address is never shown publicly. Investors contact you through PitchBridge messages.</p>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-6 md:-mx-8 px-6 md:px-8 py-3 bg-background/90 backdrop-blur border-t border-border flex items-center justify-end gap-3">
          {dirty && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
          <Button type="submit" disabled={saving} className="bg-gradient-primary">
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save profile
          </Button>
        </div>
      </form>

      <Section
        id={SECTION_IDS.identity} step={4} title="Identity verification"
        description="Private. Your CNIC is checked by a reviewer and never shown to anyone."
        status={identity.loading ? null : status === "not_submitted" ? <Needs gaps={["identity"]} /> : <StatusPill status={status} />}
      >
        <IdentitySubmission
          userId={user.id} legalName={savedName} nameProblem={nameProblem} profileName={savedName || null}
          state={identity} onSubmitted={() => void continueIfComplete()}
        />
      </Section>
    </div>
  );
};
