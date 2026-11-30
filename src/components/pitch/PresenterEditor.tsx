import { ChangeEvent, Dispatch, ReactNode, SetStateAction, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Building2, Copy, ImagePlus, Loader2, Trash2, UserRound, Wand2 } from "lucide-react";
import { AchievementsEditor, EducationEditor, EntryList, ExperienceEditor, Field, SkillsEditor } from "@/components/profile/ProfileEditors";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { AVATAR_ACCEPT, validateAvatarFile } from "@/lib/avatar";
import { displayName, initialsOf } from "@/lib/messages";
import { MAX_SKILLS } from "@/lib/microsite";
import {
  COMPANY_STAGES, CompanyStage, copyCompany, emptyTeamMember, fillFromProfile, MAX_COMPANY_INDUSTRY, MAX_COMPANY_NAME, MAX_COMPANY_TEXT,
  MAX_INTRO, MAX_TEAM, MAX_WEBSITE, PRESENTER_TYPES, PresenterForm, PresenterType, ProfileSource, profileHasAnythingToFill,
  resizeToFit, rowToPresenter, TeamMember, uploadCompanyLogo,
} from "@/lib/presenter";
import { cn } from "@/lib/utils";

const ICONS: Record<PresenterType, typeof UserRound> = { individual: UserRound, company: Building2 };

// The two big choices at the top of the pitch form.
export const PresenterTypePicker = ({ value, onChange }: { value: PresenterType; onChange: (next: PresenterType) => void }) => (
  <RadioGroup
    value={value} onValueChange={v => onChange(v as PresenterType)}
    aria-label="Who is presenting this idea?" className="grid sm:grid-cols-2 gap-3"
  >
    {PRESENTER_TYPES.map(option => {
      const Icon = ICONS[option.value];
      const selected = value === option.value;
      return (
        <Label
          key={option.value} htmlFor={`presenter-type-${option.value}`}
          className={cn(
            "flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors font-normal",
            selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50",
          )}
        >
          <RadioGroupItem id={`presenter-type-${option.value}`} value={option.value} className="mt-1" />
          <span className={cn("h-9 w-9 rounded-lg flex items-center justify-center flex-shrink-0", selected ? "bg-gradient-primary text-white" : "bg-muted text-muted-foreground")}>
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-foreground">{option.label}</span>
            <span className="block mt-0.5 text-xs text-muted-foreground leading-relaxed">{option.description}</span>
          </span>
        </Label>
      );
    })}
  </RadioGroup>
);

const Group = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
  <div className="space-y-3">
    <div>
      <h4 className="font-semibold text-sm">{title}</h4>
      {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
    </div>
    {children}
  </div>
);

type ProfileSummary = { full_name: string | null; avatar_url: string | null; headline: string | null; bio: string | null };
type CompanySource = { ideaId: string; title: string; presenter: PresenterForm };

type Props = {
  type: PresenterType;
  form: PresenterForm;
  setForm: Dispatch<SetStateAction<PresenterForm>>;
  skillDraft: string;
  onSkillDraftChange: (value: string) => void;
  userId?: string;
  // The pitch being edited, left out of the "copy from another pitch" list.
  ideaId?: string | null;
  // For a brand-new pitch: start the individual details from the profile and microsite.
  autoFill?: boolean;
  // On a company page the name is what links the page to its pitches, so it is shown but not edited there.
  lockName?: boolean;
};

export const PresenterEditor = ({ type, form, setForm, skillDraft, onSkillDraftChange, userId, ideaId, autoFill, lockName }: Props) => {
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [source, setSource] = useState<ProfileSource>({});
  const [companies, setCompanies] = useState<CompanySource[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const autoFilled = useRef(false);

  useEffect(() => {
    if (!userId) return;
    let cancel = false;
    (async () => {
      const [{ data: p }, { data: site }, { data: companyIdeas }] = await Promise.all([
        supabase.from("profiles").select("full_name, avatar_url, headline, bio").eq("id", userId).maybeSingle(),
        supabase.from("entrepreneur_microsites").select("skills, experience, education, achievements").eq("user_id", userId).maybeSingle(),
        supabase.from("ideas").select("id, title").eq("user_id", userId).eq("presenter_type", "company").order("updated_at", { ascending: false }),
      ]);
      const others = (Array.isArray(companyIdeas) ? companyIdeas : []).filter(i => i.id !== ideaId);
      let rows: Parameters<typeof rowToPresenter>[0][] = [];
      if (others.length) {
        const { data } = await supabase.from("idea_presenters").select("*").in("idea_id", others.map(i => i.id));
        rows = Array.isArray(data) ? data : [];
      }
      if (cancel) return;
      setProfile((p as ProfileSummary | null) ?? null);
      const nextSource: ProfileSource = { bio: p?.bio, headline: p?.headline, microsite: site ?? null };
      setSource(nextSource);
      const byIdea = new Map(rows.map(r => [r?.idea_id, rowToPresenter(r)]));
      setCompanies(others.flatMap(i => {
        const presenter = byIdea.get(i.id);
        return presenter?.company_name ? [{ ideaId: i.id, title: i.title, presenter }] : [];
      }));
      if (autoFill && !autoFilled.current) {
        autoFilled.current = true;
        setForm(f => fillFromProfile(f, nextSource));
      }
    })();
    return () => { cancel = true; };
  }, [userId, ideaId, autoFill, setForm]);

  const patch = (change: Partial<PresenterForm>) => setForm(f => ({ ...f, ...change }));
  const name = displayName(profile?.full_name);

  const fillNow = () => {
    if (!profileHasAnythingToFill(form, source)) {
      toast.info("Nothing new to add: fill in your profile or microsite first, or everything here is already filled.");
      return;
    }
    setForm(f => fillFromProfile(f, source));
    toast.success("Added the details from your profile and microsite");
  };

  const copyFrom = (id: string) => {
    const from = companies.find(c => c.ideaId === id);
    if (!from) return;
    setForm(f => (lockName ? { ...copyCompany(f, from.presenter), company_name: f.company_name } : copyCompany(f, from.presenter)));
    toast.success(`Copied the company details from "${from.title}"`);
  };

  const onLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !userId) return;
    const problem = validateAvatarFile(file);
    if (problem) { toast.error(problem); return; }
    setUploading(true);
    try {
      const url = await uploadCompanyLogo(userId, await resizeToFit(file));
      patch({ company_logo_url: url });
    } catch (err) {
      toast.error(err instanceof Error ? `Could not upload the logo: ${err.message}` : "Could not upload the logo.");
    } finally {
      setUploading(false);
    }
  };

  if (type === "individual") {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-background/50 p-4">
          <Avatar className="h-12 w-12 flex-shrink-0">
            {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt="Your profile photo" />}
            <AvatarFallback className="bg-gradient-primary text-white">{initialsOf(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="text-xs text-muted-foreground">Presented by</div>
            <div className="font-semibold truncate">{name}</div>
            {profile?.headline && <div className="text-sm text-muted-foreground truncate">{profile.headline}</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={fillNow}><Wand2 className="h-3.5 w-3.5 mr-1.5" /> Fill from my profile</Button>
            <Button asChild type="button" variant="ghost" size="sm"><Link to="/app/profile">Edit profile</Link></Button>
          </div>
        </div>

        <Field id="presenter-intro" label="Professional introduction" hint="Who you are and why you are the right person to build this idea.">
          <Textarea
            id="presenter-intro" rows={4} maxLength={MAX_INTRO} value={form.intro} onChange={e => patch({ intro: e.target.value })}
            placeholder="I am a software engineer with six years in payments…"
          />
        </Field>

        <Group title="Skills & expertise" hint={`Up to ${MAX_SKILLS} skills.`}>
          <SkillsEditor skills={form.skills} onChange={skills => patch({ skills })} draft={skillDraft} onDraftChange={onSkillDraftChange} />
        </Group>

        <Group title="Experience" hint="Roles that show you can deliver this idea.">
          <ExperienceEditor idPrefix="presenter-" items={form.experience} onChange={experience => patch({ experience })} />
        </Group>

        <Group title="Education & background">
          <EducationEditor idPrefix="presenter-" items={form.education} onChange={education => patch({ education })} />
        </Group>

        <Group title="Relevant achievements" hint="Awards, results, publications or anything else that builds trust.">
          <AchievementsEditor idPrefix="presenter-" items={form.achievements} onChange={achievements => patch({ achievements })} />
        </Group>

        <p className="text-xs text-muted-foreground">Your business idea and its current stage come from the title, description and stage above.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {companies.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border p-3">
          <Copy className="h-4 w-4 text-muted-foreground flex-shrink-0" />
          <span className="text-sm text-muted-foreground">Same company as another pitch?</span>
          <Select onValueChange={copyFrom}>
            <SelectTrigger className="sm:w-72 h-9" aria-label="Copy company details from another pitch"><SelectValue placeholder="Copy details from…" /></SelectTrigger>
            <SelectContent>
              {companies.map(c => <SelectItem key={c.ideaId} value={c.ideaId}>{c.presenter.company_name} ({c.title})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex-shrink-0">
          <Label>Company logo</Label>
          <div className="mt-1.5 flex items-center gap-3">
            <div className="h-20 w-20 rounded-xl border border-border bg-muted/50 flex items-center justify-center overflow-hidden">
              {form.company_logo_url
                ? <img src={form.company_logo_url} alt="Company logo" className="h-full w-full object-contain" />
                : <Building2 className="h-7 w-7 text-muted-foreground" />}
            </div>
            <div className="flex flex-col gap-1.5">
              <input ref={fileInput} type="file" accept={AVATAR_ACCEPT} className="hidden" onChange={onLogo} aria-label="Upload company logo" />
              <Button type="button" variant="outline" size="sm" disabled={uploading || !userId} onClick={() => fileInput.current?.click()}>
                {uploading ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5 mr-1.5" />}
                {form.company_logo_url ? "Change" : "Upload"}
              </Button>
              {form.company_logo_url && (
                <Button type="button" variant="ghost" size="sm" onClick={() => patch({ company_logo_url: "" })}><Trash2 className="h-3.5 w-3.5 mr-1.5" /> Remove</Button>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">PNG, JPG or WebP.</p>
        </div>
        <div className="flex-1 grid sm:grid-cols-2 gap-4 content-start">
          <Field
            id="company-name" label="Company name *" className="sm:col-span-2"
            hint={lockName ? "Pitches with this company name appear on this page. To rename the company, change the name in its pitch." : undefined}
          >
            <Input
              id="company-name" maxLength={MAX_COMPANY_NAME} value={form.company_name} readOnly={lockName}
              className={lockName ? "bg-muted/60 cursor-default" : undefined}
              onChange={e => patch({ company_name: e.target.value })} placeholder="Acme Technologies (Pvt) Ltd"
            />
          </Field>
          <Field id="company-industry" label="Industry">
            <Input id="company-industry" maxLength={MAX_COMPANY_INDUSTRY} value={form.company_industry} onChange={e => patch({ company_industry: e.target.value })} placeholder="FinTech" />
          </Field>
          <div>
            <Label htmlFor="company-stage">Company stage</Label>
            <div className="mt-1.5">
              <Select value={form.company_stage || undefined} onValueChange={v => patch({ company_stage: v as CompanyStage })}>
                <SelectTrigger id="company-stage"><SelectValue placeholder="Choose a stage" /></SelectTrigger>
                <SelectContent>{COMPANY_STAGES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      <Field id="company-website" label="Company website (optional)">
        <Input id="company-website" inputMode="url" maxLength={MAX_WEBSITE} value={form.company_website} onChange={e => patch({ company_website: e.target.value })} placeholder="https://yourcompany.com" />
      </Field>

      <Field id="company-description" label="Company description" hint="What the company does, for whom, and since when.">
        <Textarea id="company-description" rows={4} maxLength={MAX_COMPANY_TEXT} value={form.company_description} onChange={e => patch({ company_description: e.target.value })} />
      </Field>

      <Field id="company-business-model" label="Business model (public summary)" hint={`How the company makes money, in a sentence or two. Keep prices, margins and figures for the private detailed pitch${lockName ? "" : " below"}.`}>
        <Textarea id="company-business-model" rows={3} maxLength={MAX_COMPANY_TEXT} value={form.company_business_model} onChange={e => patch({ company_business_model: e.target.value })} placeholder="Monthly subscription for shops, plus a small fee per transaction." />
      </Field>

      <Field id="company-products" label="Products or services">
        <Textarea id="company-products" rows={3} maxLength={MAX_COMPANY_TEXT} value={form.company_products} onChange={e => patch({ company_products: e.target.value })} />
      </Field>

      <Group title="Founding team" hint="The people behind the company. Add yourself too.">
        <EntryList<TeamMember>
          items={form.founding_team} max={MAX_TEAM} addLabel="Add team member" makeEmpty={emptyTeamMember}
          onChange={founding_team => patch({ founding_team })}
          render={(member, i, change) => (
            <div className="grid sm:grid-cols-2 gap-3">
              <Field id={`team-name-${i}`} label="Name"><Input id={`team-name-${i}`} maxLength={120} value={member.name} onChange={e => change({ name: e.target.value })} /></Field>
              <Field id={`team-role-${i}`} label="Role"><Input id={`team-role-${i}`} maxLength={120} placeholder="Co-founder & CTO" value={member.role} onChange={e => change({ role: e.target.value })} /></Field>
              <Field id={`team-background-${i}`} label="Background" className="sm:col-span-2"><Textarea id={`team-background-${i}`} rows={2} maxLength={600} value={member.background} onChange={e => change({ background: e.target.value })} /></Field>
            </div>
          )}
        />
      </Group>

      <Group title="Achievements & business progress" hint="Customers, revenue milestones, awards, partnerships, funding already raised.">
        <AchievementsEditor
          idPrefix="presenter-" items={form.achievements} onChange={achievements => patch({ achievements })}
          addLabel="Add milestone" titlePlaceholder="1,000 paying shops"
        />
      </Group>
    </div>
  );
};
