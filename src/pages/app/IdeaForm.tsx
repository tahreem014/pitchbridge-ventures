import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { z } from "zod";
import { Building2, Loader2, LockKeyhole, UserRound } from "lucide-react";
import { MaterialsEditor, MaterialsEditorHandle } from "@/components/pitch/MaterialsEditor";
import { PresenterEditor, PresenterTypePicker } from "@/components/pitch/PresenterEditor";
import {
  EVIDENCE_NOTICE, MAX_SECTION_LENGTH, PITCH_SECTIONS, PitchDetails, emptyDetails, hasAnyDetails,
} from "@/lib/pitchAccess";
import { cleanSkills } from "@/lib/microsite";
import { Checkbox } from "@/components/ui/checkbox";
import { HISTORY_LIMITS, historyError, latestVersion, notePitchChange } from "@/lib/contributions";
import { companyPath, syncCompanyPage } from "@/lib/companyMicrosite";
import {
  emptyPresenter, PresenterForm, PresenterType, presenterPayload, presenterTypeOf, rowToPresenter, validatePresenter,
} from "@/lib/presenter";
import { useMyVerification } from "@/hooks/useIdentityVerification";
import { useProfileCompletion } from "@/hooks/useProfileCompletion";
import { IdentityNotice } from "@/components/identity/VerificationStatus";
import { ProfileRequiredCard } from "@/components/profile/ProfileCompletionNotice";
import { isPublishBlockedError, PUBLISH_BLOCKED_MESSAGE } from "@/lib/identityVerification";
import { gapsFromError, profileLink } from "@/lib/profileCompletion";

const CATEGORIES = ["AI / ML", "FinTech", "HealthTech", "ClimateTech", "SaaS", "Consumer", "Marketplace", "DeepTech", "Web3"];

const schema = z.object({
  title: z.string().trim().min(3).max(120),
  tagline: z.string().trim().max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  category: z.string().min(1),
  stage: z.enum(["idea","prototype","mvp","early_revenue","scaling"]),
  funding_target: z.coerce.number().min(0).max(1_000_000_000),
  equity_offered: z.coerce.number().min(0).max(100).optional(),
  cover_image_url: z.string().trim().url().optional().or(z.literal("")),
  video_url: z.string().trim().url().optional().or(z.literal("")),
  visibility: z.enum(["public","private","unlisted"]),
});

const IdeaForm = () => {
  const { id } = useParams();
  const editing = !!id;
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    title: "", tagline: "", description: "", category: "SaaS",
    stage: "idea" as const, funding_target: 100000, equity_offered: 10,
    cover_image_url: "", video_url: "", visibility: "public" as const,
  });
  // The private part of the pitch lives in its own table and is only ever readable by the founder.
  const [details, setDetails] = useState<PitchDetails>(emptyDetails());
  const [hadDetails, setHadDetails] = useState(false);
  // Who presents the idea (public): the entrepreneur as an individual, or a company.
  const [presenterType, setPresenterType] = useState<PresenterType>("individual");
  const [presenter, setPresenter] = useState<PresenterForm>(emptyPresenter());
  const [skillDraft, setSkillDraft] = useState("");
  // The id of an idea this (new-pitch) form already created, so a retry does not create it twice.
  const [createdId, setCreatedId] = useState<string | null>(null);
  // The company name as last saved, so renaming the company in this pitch moves its company page along.
  const [savedCompanyName, setSavedCompanyName] = useState<string | null>(null);
  // A new pitch is published as soon as it is saved; an existing one keeps the status it has.
  const [ideaStatus, setIdeaStatus] = useState<string>("published");
  // Whose pitch this is: an admin editing someone else's pitch never creates a company page of their own.
  const [ideaOwnerId, setIdeaOwnerId] = useState<string | null>(null);
  // When editing: an optional note on what changed, kept with the new version in the contribution history.
  const [changeNote, setChangeNote] = useState("");
  const [majorChange, setMajorChange] = useState(false);
  // Supporting materials: on a new pitch the chosen files wait in the editor and are uploaded once the pitch exists.
  const materials = useRef<MaterialsEditorHandle>(null);
  const [materialsBusy, setMaterialsBusy] = useState(false);
  // Publishing a new pitch needs the complete profile & identity form (identity pending or verified); the database
  // enforces it too. Editing an existing pitch needs neither, so nothing is asked then.
  const identity = useMyVerification();
  const completion = useProfileCompletion(!editing);

  useEffect(() => {
    if (!editing) return;
    (async () => {
      const { data } = await supabase.from("ideas").select("*").eq("id", id!).maybeSingle();
      if (data) {
        setForm({
          title: data.title, tagline: data.tagline ?? "", description: data.description ?? "",
          category: data.category ?? "SaaS", stage: data.stage as any,
          funding_target: Number(data.funding_target), equity_offered: Number(data.equity_offered ?? 0),
          cover_image_url: data.cover_image_url ?? "", video_url: data.video_url ?? "",
          visibility: data.visibility as any,
        });
        setPresenterType(presenterTypeOf(data.presenter_type));
        if (typeof data.status === "string") setIdeaStatus(data.status);
        setIdeaOwnerId(data.user_id ?? null);
      }
      const { data: presenterRow } = await supabase.from("idea_presenters").select("*").eq("idea_id", id!).maybeSingle();
      if (presenterRow) {
        const loaded = rowToPresenter(presenterRow);
        setPresenter(loaded);
        setSavedCompanyName(loaded.company_name || null);
      }
      const { data: pitch } = await supabase.from("idea_pitch_details").select("*").eq("idea_id", id!).maybeSingle();
      if (pitch) {
        setHadDetails(true);
        setDetails({
          business_model: pitch.business_model ?? "", target_customers: pitch.target_customers ?? "",
          market_research: pitch.market_research ?? "", financial_estimates: pitch.financial_estimates ?? "",
        });
      }
    })();
  }, [id, editing]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.errors[0]?.message ?? "Invalid"); return; }
    // A skill still sitting in the input counts, so it is not lost on save.
    const presenterToSave = skillDraft.trim() ? { ...presenter, skills: cleanSkills([...presenter.skills, skillDraft]) } : presenter;
    const presenterProblem = validatePresenter(presenterType, presenterToSave);
    if (presenterProblem) { toast.error(presenterProblem); return; }
    if (PITCH_SECTIONS.some(s => details[s.key].length > MAX_SECTION_LENGTH)) {
      toast.error(`Each detailed pitch section can have at most ${MAX_SECTION_LENGTH.toLocaleString()} characters`);
      return;
    }
    const noteText = changeNote.trim();
    const describing = editing && !!user && ideaOwnerId === user.id && (noteText !== "" || majorChange);
    if (describing && (noteText.length < 3 || noteText.length > HISTORY_LIMITS.changeNote)) {
      toast.error(majorChange && !noteText ? "Describe the important change in a few words" : `Describe the change in 3 to ${HISTORY_LIMITS.changeNote} characters`);
      return;
    }
    setLoading(true);
    // The newest version before saving, so the note goes only on a version this save makes.
    const versionBefore = describing ? await latestVersion(id!) : null;
    const payload = {
      ...parsed.data, cover_image_url: parsed.data.cover_image_url || null, video_url: parsed.data.video_url || null,
      presenter_type: presenterType,
    };

    // Once a new idea has been created, a retry after a partial failure updates it instead of adding a second one.
    let ideaId = id ?? createdId ?? "";
    let failure: { message: string } | null = null;
    if (ideaId) {
      ({ error: failure } = await supabase.from("ideas").update(payload).eq("id", ideaId));
    } else {
      const created = await supabase.from("ideas").insert({ ...payload, user_id: user!.id } as any).select("id").single();
      failure = created.error;
      ideaId = created.data?.id ?? "";
      if (ideaId) setCreatedId(ideaId);
    }
    if (failure) {
      setLoading(false);
      if (isPublishBlockedError(failure)) {
        const missing = gapsFromError(failure);
        toast.error(PUBLISH_BLOCKED_MESSAGE, { action: { label: "Complete profile", onClick: () => navigate(profileLink(missing, "/app/ideas/new")) } });
        void identity.reload();
        void completion.reload();
      } else toast.error(failure.message);
      return;
    }

    // The public presenter profile. Only the chosen type's fields are stored.
    const { error: presenterFailure } = await supabase.from("idea_presenters").upsert(presenterPayload(ideaId, presenterType, presenterToSave));
    if (!presenterFailure) {
      setPresenter(presenterToSave);
      setSkillDraft("");
    }

    // A company pitch gives the company its own public page (or brings the existing one up to date).
    // Live straight away only when this pitch is itself public, since the page then shows nothing new.
    let companyPage: Awaited<ReturnType<typeof syncCompanyPage>> | null = null;
    if (!presenterFailure && presenterType === "company" && user && (!editing || ideaOwnerId === user.id)) {
      companyPage = await syncCompanyPage({
        userId: user.id, company: presenterToSave, previousName: savedCompanyName,
        publishIfNew: parsed.data.visibility === "public" && ideaStatus === "published",
      });
      if (companyPage.page) setSavedCompanyName(companyPage.page.name);
    }

    // Save, replace or remove the private pitch (every real change is versioned by the database).
    let pitchFailure: { message: string } | null = null;
    if (hasAnyDetails(details)) {
      ({ error: pitchFailure } = await supabase.from("idea_pitch_details").upsert({
        idea_id: ideaId,
        business_model: details.business_model.trim() || null,
        target_customers: details.target_customers.trim() || null,
        market_research: details.market_research.trim() || null,
        financial_estimates: details.financial_estimates.trim() || null,
      }));
    } else if (hadDetails) {
      ({ error: pitchFailure } = await supabase.from("idea_pitch_details").delete().eq("idea_id", ideaId));
    }
    if (!pitchFailure) setHadDetails(hasAnyDetails(details));

    // Files still waiting in the editor go up now (on a new pitch they could not go earlier: they need its folder).
    let materialsFailed = 0;
    if (materials.current && materials.current.queuedCount() > 0) {
      ({ failed: materialsFailed } = await materials.current.uploadQueued(ideaId));
    }
    setLoading(false);
    // On a partial failure the form stays open with everything still typed in, so saving again finishes the job.
    const unsaved = [
      presenterFailure && { what: `the ${presenterType === "company" ? "company" : "presenter"} details`, why: presenterFailure.message },
      pitchFailure && { what: "the detailed pitch", why: pitchFailure.message },
      materialsFailed > 0 && {
        what: materialsFailed === 1 ? "one supporting file" : `${materialsFailed} supporting files`,
        why: "see the message under each file, then press Upload",
      },
    ].filter((u): u is { what: string; why: string } => !!u);
    if (unsaved.length) {
      const verb = presenterFailure || unsaved.length > 1 || materialsFailed > 1 ? "were" : "was";
      toast.error(`The idea was saved, but ${unsaved.map(u => u.what).join(" and ")} ${verb} not: ${unsaved.map(u => u.why).join("; ")}`);
      return;
    }
    toast.success(editing ? "Updated" : "Pitch published");
    if (describing) {
      try {
        const noted = await notePitchChange(ideaId, noteText, majorChange, versionBefore);
        if (noted == null) toast.info("Nothing in the pitch changed, so no new version was made and your note was not recorded.");
      } catch (err) {
        toast.error(`The pitch was saved, but the note on what changed was not: ${historyError(err)}`);
      }
    }
    if (companyPage?.page?.created) {
      const { name, slug, published } = companyPage.page;
      toast.success(`${name} now has its own company page`, {
        description: published ? `It is live at ${companyPath(slug)}.` : "It stays hidden until you publish it from My microsite, Company pages.",
      });
    } else if (companyPage?.error) {
      toast.error(`The pitch was saved, but the company page could not be updated: ${companyPage.error}`);
    }
    navigate("/app/ideas");
  };

  // A new pitch waits for the profile check; while the profile & identity form is incomplete the form is replaced by
  // what is still missing. If the check itself fails, the form is shown and the database still has the last word.
  if (!editing && (completion.loading || identity.loading || (!completion.error && !completion.completion.complete))) {
    return (
      <AppShell title="New Idea">
        <div className="p-6 md:p-8 max-w-3xl mx-auto animate-fade-in">
          {completion.loading || identity.loading
            ? <Card className="glass-card p-6 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Checking your profile and identity verification…</Card>
            : <ProfileRequiredCard missing={completion.completion.missing} verification={identity.verification} />}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={editing ? "Edit Idea" : "New Idea"}>
      <div className="p-6 md:p-8 max-w-3xl mx-auto animate-fade-in">
        {!editing && completion.error && (
          <p className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm" role="note">
            Your profile could not be checked just now. Publishing needs a complete profile and identity form; if anything is missing you will be told when you publish.
          </p>
        )}
        {!editing && <IdentityNotice state={identity} className="mb-6" />}
        <Card className="glass-card p-6 md:p-8">
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-3">
              <div>
                <h3 className="font-display font-semibold">Who is presenting this idea?</h3>
                <p className="text-sm text-muted-foreground">Investors see whether a pitch comes from an individual entrepreneur or a company. You can change this later.</p>
              </div>
              <PresenterTypePicker value={presenterType} onChange={setPresenterType} />
            </div>

            <div>
              <Label htmlFor="title">Title *</Label>
              <Input id="title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="The next paradigm in…" required />
            </div>
            <div>
              <Label htmlFor="tagline">Tagline</Label>
              <Input id="tagline" value={form.tagline} onChange={e => setForm({ ...form, tagline: e.target.value })} placeholder="One sentence that makes investors lean in." />
            </div>
            <div>
              <Label htmlFor="desc">Description</Label>
              <Textarea id="desc" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={6} placeholder="Problem, solution, market, traction, team…" />
              <p className="mt-1.5 text-xs text-muted-foreground">Visible to everyone. Keep sensitive details for the private pitch below.</p>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label>Category</Label>
                <Select value={form.category} onValueChange={v => setForm({ ...form, category: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Stage</Label>
                <Select value={form.stage} onValueChange={v => setForm({ ...form, stage: v as any })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="idea">Idea</SelectItem>
                    <SelectItem value="prototype">Prototype</SelectItem>
                    <SelectItem value="mvp">MVP</SelectItem>
                    <SelectItem value="early_revenue">Early revenue</SelectItem>
                    <SelectItem value="scaling">Scaling</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="funding">Funding target (USD)</Label>
                <Input id="funding" type="number" min={0} value={form.funding_target} onChange={e => setForm({ ...form, funding_target: Number(e.target.value) })} />
              </div>
              <div>
                <Label htmlFor="equity">Equity offered (%)</Label>
                <Input id="equity" type="number" min={0} max={100} step={0.1} value={form.equity_offered} onChange={e => setForm({ ...form, equity_offered: Number(e.target.value) })} />
              </div>
              <div>
                <Label htmlFor="cover">Cover image URL</Label>
                <Input id="cover" value={form.cover_image_url} onChange={e => setForm({ ...form, cover_image_url: e.target.value })} placeholder="https://…" />
              </div>
              <div>
                <Label htmlFor="video">Pitch video URL</Label>
                <Input id="video" value={form.video_url} onChange={e => setForm({ ...form, video_url: e.target.value })} placeholder="https://youtube.com/…" />
              </div>
            </div>

            <div>
              <Label>Visibility</Label>
              <Select value={form.visibility} onValueChange={v => setForm({ ...form, visibility: v as any })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">Public — discoverable by everyone</SelectItem>
                  <SelectItem value="unlisted">Unlisted — only via direct link</SelectItem>
                  <SelectItem value="private">Private — only you</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <section aria-labelledby="presenter-heading" className="space-y-5 rounded-2xl border border-border p-5">
              <div className="flex items-start gap-3">
                {presenterType === "company"
                  ? <Building2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                  : <UserRound className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />}
                <div>
                  <h3 id="presenter-heading" className="font-display font-semibold">
                    {presenterType === "company" ? "About the company" : "About you"}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {presenterType === "company"
                      ? "Shown on the pitch as the company presenting this idea. Everything in this section is public, like the description above."
                      : "Shown on the pitch as the individual entrepreneur behind this idea. Everything in this section is public, like the description above."}
                  </p>
                </div>
              </div>
              <PresenterEditor
                type={presenterType} form={presenter} setForm={setPresenter}
                skillDraft={skillDraft} onSkillDraftChange={setSkillDraft}
                userId={user?.id} ideaId={editing ? id! : null} autoFill={!editing}
              />
            </section>

            <div className="space-y-4 rounded-2xl border border-border bg-muted/30 p-5">
              <div className="flex items-start gap-3">
                <LockKeyhole className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                <div>
                  <h3 className="font-display font-semibold">Detailed pitch (private)</h3>
                  <p className="text-sm text-muted-foreground">
                    Investors can read this only after you approve their request and they accept your confidentiality terms. Everything above stays public.
                  </p>
                </div>
              </div>
              {PITCH_SECTIONS.map(section => (
                <div key={section.key}>
                  <Label htmlFor={`pitch-${section.key}`}>{section.label}</Label>
                  <Textarea
                    id={`pitch-${section.key}`} rows={5} maxLength={MAX_SECTION_LENGTH} placeholder={section.placeholder}
                    value={details[section.key]} onChange={e => setDetails({ ...details, [section.key]: e.target.value })}
                  />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Each change is saved as a timestamped version you can see later. {EVIDENCE_NOTICE}
              </p>
            </div>

            <MaterialsEditor ref={materials} ideaId={editing ? id! : createdId} userId={user?.id} onBusyChange={setMaterialsBusy} />

            {editing && user && ideaOwnerId === user.id && (
              <div className="space-y-3 rounded-xl border border-border p-4">
                <div>
                  <Label htmlFor="change-note">What changed? (optional)</Label>
                  <Textarea id="change-note" rows={2} maxLength={HISTORY_LIMITS.changeNote} value={changeNote} onChange={e => setChangeNote(e.target.value)}
                    placeholder="For example: moved from subscriptions to pay per booking." />
                  <p className="mt-1 text-xs text-muted-foreground">Saved with this version in the idea's contribution history, where your participants can see how the idea evolved.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="major-change" checked={majorChange} onCheckedChange={v => setMajorChange(v === true)} />
                  <Label htmlFor="major-change" className="font-normal">This is an important change in the startup's direction</Label>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
              <Button type="submit" disabled={loading || materialsBusy} className="bg-gradient-primary">
                {(loading || materialsBusy) && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {materialsBusy ? "Uploading files..." : editing ? "Save changes" : "Publish pitch"}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </AppShell>
  );
};
export default IdeaForm;
