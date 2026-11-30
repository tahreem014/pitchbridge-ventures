import { ReactNode, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Building2, Copy, ExternalLink, Eye, Loader2, Lock, UserRound } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CompanyPages } from "@/components/microsite/CompanyPages";
import { AchievementsEditor, EducationEditor, ExperienceEditor, Field, SkillsEditor } from "@/components/profile/ProfileEditors";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { displayName, initialsOf } from "@/lib/messages";
import {
  cleanAchievements, cleanEducation, cleanExperience, cleanSkills, MAX_SKILLS,
  MicrositeForm, micrositePath, micrositeUrl, normalizeLinkedIn, rowToMicrosite, slugify, SLUG_MAX, validateMicrosite, withSuffix,
} from "@/lib/microsite";

const blankForm = (slug: string): MicrositeForm => ({
  slug, is_published: false, skills: [], experience: [], education: [], achievements: [],
  company_role: "", company_industry: "", company_description: "", linkedin_url: "",
});

type ProfileSummary = { full_name: string | null; avatar_url: string | null; headline: string | null; bio: string | null; company: string | null };

const SectionCard = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <Card className="glass-card p-6 md:p-7">
    <h2 className="font-display font-semibold text-lg">{title}</h2>
    {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    <div className="mt-5 space-y-4">{children}</div>
  </Card>
);

const PersonalMicrosite = () => {
  const { user } = useAuth();
  const [form, setForm] = useState<MicrositeForm>(blankForm(""));
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  // What is stored right now, as opposed to what is being typed: drives the status badge and the "view" link.
  const [saved, setSaved] = useState<{ slug: string; published: boolean } | null>(null);
  // Once the address has been saved, or edited by hand, a clash is reported instead of silently renamed.
  const [slugLocked, setSlugLocked] = useState(false);
  const [skillDraft, setSkillDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancel = false;
    (async () => {
      const [{ data: row }, { data: p }] = await Promise.all([
        supabase.from("entrepreneur_microsites").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("profiles").select("full_name, avatar_url, headline, bio, company").eq("id", user.id).maybeSingle(),
      ]);
      if (cancel) return;
      setProfile(p ?? null);
      if (row) {
        const site = rowToMicrosite(row);
        setForm(site);
        setSaved({ slug: site.slug, published: site.is_published });
        setSlugLocked(true);
      } else {
        setForm(blankForm(slugify(p?.full_name || user.email?.split("@")[0])));
      }
      setLoaded(true);
    })();
    return () => { cancel = true; };
  }, [user]);

  const patch = (change: Partial<MicrositeForm>) => setForm(f => ({ ...f, ...change }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const withDraftSkill = skillDraft.trim() ? { ...form, skills: cleanSkills([...form.skills, skillDraft]) } : form;
    const problem = validateMicrosite(withDraftSkill);
    if (problem) { toast.error(problem); return; }

    const build = (slug: string) => ({
      user_id: user.id,
      slug,
      is_published: withDraftSkill.is_published,
      skills: cleanSkills(withDraftSkill.skills),
      experience: cleanExperience(withDraftSkill.experience),
      education: cleanEducation(withDraftSkill.education),
      achievements: cleanAchievements(withDraftSkill.achievements),
      company_role: withDraftSkill.company_role.trim() || null,
      company_industry: withDraftSkill.company_industry.trim() || null,
      company_description: withDraftSkill.company_description.trim() || null,
      linkedin_url: normalizeLinkedIn(withDraftSkill.linkedin_url).url,
    });

    setSaving(true);
    let slug = withDraftSkill.slug;
    let error: { code?: string; message: string } | null = null;
    // A generated address can clash with someone else's; try a few suffixed ones. A hand-typed or already
    // saved address is never changed behind the entrepreneur's back.
    for (let attempt = 0; attempt < 4; attempt++) {
      ({ error } = await supabase.from("entrepreneur_microsites").upsert(build(slug), { onConflict: "user_id" }));
      if (!error || error.code !== "23505" || slugLocked) break;
      slug = withSuffix(withDraftSkill.slug);
    }
    setSaving(false);

    if (error) {
      toast.error(error.code === "23505" ? "That page address is already taken. Please choose another." : error.message);
      return;
    }
    setForm({ ...withDraftSkill, slug, skills: cleanSkills(withDraftSkill.skills) });
    setSkillDraft("");
    setSaved({ slug, published: withDraftSkill.is_published });
    setSlugLocked(true);
    toast.success(withDraftSkill.is_published ? "Microsite saved and live" : "Saved. Your page stays hidden until you publish it");
  };

  const copyLink = async () => {
    if (!saved) return;
    try { await navigator.clipboard.writeText(micrositeUrl(saved.slug)); toast.success("Link copied"); }
    catch { toast.error("Could not copy the link."); }
  };

  const status = !saved ? { label: "Not saved yet", cls: "bg-muted text-muted-foreground" }
    : saved.published ? { label: "Live", cls: "bg-accent/15 text-accent" }
    : { label: "Hidden", cls: "bg-warning/20 text-warning-foreground" };

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const name = displayName(profile?.full_name);

  return (
    <>
      <form onSubmit={save} className="space-y-6" aria-busy={!loaded}>
        {!loaded ? (
          <div className="space-y-6">{[0, 1, 2].map(i => <div key={i} className="h-40 glass-card rounded-2xl animate-pulse" />)}</div>
        ) : (
          <>
            <Card className="glass-card p-6 md:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-lg">Your public page</h2>
                  <p className="mt-1 text-sm text-muted-foreground">A shareable page that introduces you to investors and lists your published ideas.</p>
                </div>
                <Badge variant="outline" className={`border-transparent ${status.cls}`}>{status.label}</Badge>
              </div>

              <div className="mt-5 grid gap-4">
                <Field id="microsite-slug" label="Page address" hint={`Lower-case letters, numbers and hyphens, up to ${SLUG_MAX} characters. Changing it later breaks links you have already shared.`}>
                  <div className="flex items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring overflow-hidden">
                    <span className="pl-3 pr-1 text-sm text-muted-foreground whitespace-nowrap hidden sm:block">{origin.replace(/^https?:\/\//, "")}/entrepreneurs/</span>
                    <Input
                      id="microsite-slug" value={form.slug} maxLength={SLUG_MAX} spellCheck={false} autoComplete="off"
                      className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 px-1 sm:pl-0"
                      onChange={e => { setSlugLocked(true); patch({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") }); }}
                    />
                  </div>
                </Field>

                <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-4">
                  <div>
                    <Label htmlFor="microsite-published" className="text-base">Publish my page</Label>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {form.is_published ? "Anyone with the link can view it, without signing in." : "Only you can see it while it is hidden."}
                    </p>
                  </div>
                  <Switch id="microsite-published" checked={form.is_published} onCheckedChange={v => patch({ is_published: v })} />
                </div>

                <div className="flex flex-wrap gap-2">
                  {saved ? (
                    <>
                      <Button asChild type="button" variant="outline" size="sm">
                        <Link to={micrositePath(saved.slug)} target="_blank" rel="noopener"><Eye className="h-3.5 w-3.5 mr-1.5" /> {saved.published ? "View page" : "Preview"} <ExternalLink className="h-3 w-3 ml-1.5 opacity-60" /></Link>
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={copyLink}><Copy className="h-3.5 w-3.5 mr-1.5" /> Copy link</Button>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">Save once to get your link.</p>
                  )}
                </div>

                <p className="flex gap-2 text-xs text-muted-foreground rounded-lg bg-muted/60 p-3">
                  <Lock className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                  <span>
                    When published, visitors see only what is on this page: your name, photo, headline, bio, company, location and website from your profile,
                    the details below, and your published public ideas. Your email, messages, documents and detailed pitches are never shown.
                  </span>
                </p>
              </div>
            </Card>

            <SectionCard title="From your profile" description="Your name, photo, headline, bio, company, location and website come from your profile, so they stay the same everywhere.">
              <div className="flex items-center gap-4">
                <Avatar className="h-14 w-14 flex-shrink-0">
                  {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt="Your profile photo" />}
                  <AvatarFallback className="bg-gradient-primary text-white">{initialsOf(name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{name}</div>
                  <div className="text-sm text-muted-foreground truncate">{profile?.headline || "No headline yet"}</div>
                </div>
                <Button asChild type="button" variant="outline" size="sm"><Link to="/app/profile">Edit profile</Link></Button>
              </div>
              {(!profile?.bio || !profile?.avatar_url) && (
                <p className="text-xs text-muted-foreground">
                  {[!profile?.avatar_url && "a profile photo", !profile?.bio && "a short bio"].filter(Boolean).join(" and ")} would make your page stronger. Add {" "}
                  {!profile?.avatar_url && !profile?.bio ? "them" : "it"} on your profile.
                </p>
              )}
            </SectionCard>

            <SectionCard title="Skills & expertise" description={`Up to ${MAX_SKILLS} skills that describe what you are good at.`}>
              <SkillsEditor skills={form.skills} onChange={skills => patch({ skills })} draft={skillDraft} onDraftChange={setSkillDraft} />
            </SectionCard>

            <SectionCard title="Company" description={profile?.company ? `Shown with your company name, ${profile.company}.` : "Add your company name on your profile to show it here."}>
              <div className="grid md:grid-cols-2 gap-4">
                <Field id="microsite-company-role" label="Your role"><Input id="microsite-company-role" maxLength={120} value={form.company_role} onChange={e => patch({ company_role: e.target.value })} placeholder="Founder & CEO" /></Field>
                <Field id="microsite-company-industry" label="Industry"><Input id="microsite-company-industry" maxLength={120} value={form.company_industry} onChange={e => patch({ company_industry: e.target.value })} placeholder="FinTech" /></Field>
                <Field id="microsite-company-description" label="About the company" className="md:col-span-2">
                  <Textarea id="microsite-company-description" rows={4} maxLength={2000} value={form.company_description} onChange={e => patch({ company_description: e.target.value })} placeholder="What does your company do, and for whom?" />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="Experience" description="Roles that show your background.">
              <ExperienceEditor items={form.experience} onChange={experience => patch({ experience })} />
            </SectionCard>

            <SectionCard title="Education">
              <EducationEditor items={form.education} onChange={education => patch({ education })} />
            </SectionCard>

            <SectionCard title="Achievements" description="Awards, milestones, press or anything else that builds trust.">
              <AchievementsEditor items={form.achievements} onChange={achievements => patch({ achievements })} />
            </SectionCard>

            <SectionCard title="Links">
              <Field id="linkedin-url" label="LinkedIn" hint="Your website is taken from your profile.">
                <Input id="linkedin-url" inputMode="url" maxLength={300} placeholder="https://www.linkedin.com/in/your-name" value={form.linkedin_url} onChange={e => patch({ linkedin_url: e.target.value })} />
              </Field>
            </SectionCard>

            <div className="sticky bottom-0 -mx-6 md:-mx-8 px-6 md:px-8 py-3 bg-background/90 backdrop-blur border-t border-border flex items-center justify-end gap-3">
              <Button type="submit" disabled={saving} className="bg-gradient-primary">
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save changes
              </Button>
            </div>
          </>
        )}
      </form>
    </>
  );
};

// The entrepreneur's public pages: their own, and one for each company they pitch ideas for.
const Microsite = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "companies" ? "companies" : "personal";
  return (
    <AppShell title="My microsite">
      <div className="p-6 md:p-8 max-w-3xl mx-auto animate-fade-in">
        <Tabs value={tab} onValueChange={v => setParams(v === "companies" ? { tab: "companies" } : {}, { replace: true })}>
          <TabsList className="mb-6 grid w-full grid-cols-2 sm:inline-grid sm:w-auto">
            <TabsTrigger value="personal" className="gap-1.5"><UserRound className="h-4 w-4" /> My page</TabsTrigger>
            <TabsTrigger value="companies" className="gap-1.5"><Building2 className="h-4 w-4" /> Company pages</TabsTrigger>
          </TabsList>
          {/* Kept mounted, so switching tabs never loses what is being typed on the personal page. */}
          <TabsContent value="personal" forceMount hidden={tab !== "personal"} className="mt-0"><PersonalMicrosite /></TabsContent>
          <TabsContent value="companies" className="mt-0"><CompanyPages /></TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
};
export default Microsite;
