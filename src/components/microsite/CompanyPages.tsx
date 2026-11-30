import { Dispatch, FormEvent, ReactNode, SetStateAction, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Building2, Copy, ExternalLink, Eye, Loader2, Lock, Pencil, Plus } from "lucide-react";
import { PresenterEditor } from "@/components/pitch/PresenterEditor";
import { CompanyLogo } from "@/components/pitch/PresenterProfile";
import { Field } from "@/components/profile/ProfileEditors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import {
  CompanyExtras, CompanyPage, companyPath, companyUrl, isNameClash, isSlugClash, loadMyCompanies, MAX_HEADQUARTERS, MAX_TAGLINE,
  MyCompany, newCompanyPage, saveCompanyPage, validateCompanyPage,
} from "@/lib/companyMicrosite";
import { SLUG_MAX } from "@/lib/microsite";
import { emptyPresenter, PresenterForm } from "@/lib/presenter";

const SectionCard = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <Card className="glass-card p-6 md:p-7">
    <h2 className="font-display font-semibold text-lg">{title}</h2>
    {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    <div className="mt-5 space-y-4">{children}</div>
  </Card>
);

const pageStatus = (saved: { published: boolean } | null) =>
  !saved ? { label: "No page yet", cls: "bg-muted text-muted-foreground" }
  : saved.published ? { label: "Live", cls: "bg-accent/15 text-accent" }
  : { label: "Hidden", cls: "bg-warning/20 text-warning-foreground" };

const pitchStatus = (status: string | null, visibility: string | null) => {
  if (status !== "published") return status ? status.charAt(0).toUpperCase() + status.slice(1) : "Draft";
  return visibility === "public" ? "Public" : visibility === "unlisted" ? "Unlisted" : "Private";
};

// ---------- one company's page ----------

const CompanyPageEditor = ({ userId, company, onBack, onSaved }: {
  userId: string; company: MyCompany; onBack: () => void; onSaved: () => void;
}) => {
  const [page, setPage] = useState<CompanyPage>(() =>
    company.page ?? newCompanyPage(userId, company.latest ?? { ...emptyPresenter(), company_name: company.name }));
  // What is stored right now, as opposed to what is being typed: drives the status badge and the "view" link.
  const [saved, setSaved] = useState<{ slug: string; published: boolean } | null>(
    company.page ? { slug: company.page.slug, published: company.page.is_published } : null);
  // Once the address has been saved, or edited by hand, a clash is reported instead of silently renamed.
  const [slugLocked, setSlugLocked] = useState(!!company.page);
  const [saving, setSaving] = useState(false);

  // The company editor expects a state setter for the company details; it must keep the same identity.
  const setCompany: Dispatch<SetStateAction<PresenterForm>> = useCallback(
    update => setPage(p => ({ ...p, company: typeof update === "function" ? update(p.company) : update })), []);
  const patch = (change: Partial<Pick<CompanyPage, "slug" | "is_published">>) => setPage(p => ({ ...p, ...change }));
  const patchExtras = (change: Partial<CompanyExtras>) => setPage(p => ({ ...p, extras: { ...p.extras, ...change } }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validateCompanyPage(page);
    if (problem) { toast.error(problem); return; }
    setSaving(true);
    const result = await saveCompanyPage(userId, page, slugLocked);
    setSaving(false);
    if ("error" in result) {
      toast.error(
        isSlugClash(result.error) ? "That page address is already taken. Please choose another."
        : isNameClash(result.error) ? "You already have a page for this company."
        : result.error.message,
      );
      return;
    }
    setPage(p => ({ ...p, id: result.id, slug: result.slug }));
    setSaved({ slug: result.slug, published: page.is_published });
    setSlugLocked(true);
    toast.success(page.is_published ? "Company page saved and live" : "Saved. The company page stays hidden until you publish it");
    onSaved();
  };

  const copyLink = async () => {
    if (!saved) return;
    try { await navigator.clipboard.writeText(companyUrl(saved.slug)); toast.success("Link copied"); }
    catch { toast.error("Could not copy the link."); }
  };

  const status = pageStatus(saved);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const name = page.company.company_name || company.name;

  return (
    <form onSubmit={save} className="space-y-6" aria-label={`Company page for ${name}`}>
      <Card className="glass-card p-6 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CompanyLogo name={name} url={page.company.company_logo_url} className="h-12 w-12" />
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-lg break-words">{name}</h2>
              <p className="text-sm text-muted-foreground">The company&apos;s own public page.</p>
            </div>
          </div>
          <Badge variant="outline" className={`border-transparent ${status.cls}`}>{status.label}</Badge>
        </div>

        <div className="mt-5 grid gap-4">
          <Field id="company-page-slug" label="Page address" hint={`Lower-case letters, numbers and hyphens, up to ${SLUG_MAX} characters. Changing it later breaks links you have already shared.`}>
            <div className="flex items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring overflow-hidden">
              <span className="pl-3 pr-1 text-sm text-muted-foreground whitespace-nowrap hidden sm:block">{origin.replace(/^https?:\/\//, "")}/companies/</span>
              <Input
                id="company-page-slug" value={page.slug} maxLength={SLUG_MAX} spellCheck={false} autoComplete="off"
                className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 px-1 sm:pl-0"
                onChange={e => { setSlugLocked(true); patch({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") }); }}
              />
            </div>
          </Field>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-4">
            <div>
              <Label htmlFor="company-page-published" className="text-base">Publish this page</Label>
              <p className="text-sm text-muted-foreground mt-0.5">
                {page.is_published ? "Anyone with the link can view it, without signing in." : "Only you can see it while it is hidden."}
              </p>
            </div>
            <Switch id="company-page-published" checked={page.is_published} onCheckedChange={v => patch({ is_published: v })} />
          </div>

          <div className="flex flex-wrap gap-2">
            {saved ? (
              <>
                <Button asChild type="button" variant="outline" size="sm">
                  <Link to={companyPath(saved.slug)} target="_blank" rel="noopener"><Eye className="h-3.5 w-3.5 mr-1.5" /> {saved.published ? "View page" : "Preview"} <ExternalLink className="h-3 w-3 ml-1.5 opacity-60" /></Link>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={copyLink}><Copy className="h-3.5 w-3.5 mr-1.5" /> Copy link</Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Save once to get the company&apos;s link.</p>
            )}
          </div>

          <p className="flex gap-2 text-xs text-muted-foreground rounded-lg bg-muted/60 p-3">
            <Lock className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
            <span>
              When published, visitors see the company details below, the company&apos;s published public pitches, and your name, photo and headline
              as its representative. Detailed pitches, documents, figures and your email are never shown.
            </span>
          </p>
        </div>
      </Card>

      <SectionCard title="Company details" description="Started from the company's pitch. Saving a pitch for this company later fills in anything it adds here.">
        <PresenterEditor type="company" form={page.company} setForm={setCompany} skillDraft="" onSkillDraftChange={() => {}} userId={userId} lockName />
      </SectionCard>

      <SectionCard title="More about the company" description="Shown only on the company page.">
        <Field id="company-page-tagline" label="Tagline" hint="One line that says what the company does.">
          <Input id="company-page-tagline" maxLength={MAX_TAGLINE} value={page.extras.tagline} onChange={e => patchExtras({ tagline: e.target.value })} placeholder="Payments for every corner shop" />
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field id="company-page-founded" label="Founded (year)">
            <Input id="company-page-founded" inputMode="numeric" maxLength={4} value={page.extras.founded_year} onChange={e => patchExtras({ founded_year: e.target.value.replace(/\D/g, "") })} placeholder="2023" />
          </Field>
          <Field id="company-page-hq" label="Based in">
            <Input id="company-page-hq" maxLength={MAX_HEADQUARTERS} value={page.extras.headquarters} onChange={e => patchExtras({ headquarters: e.target.value })} placeholder="Lahore, Pakistan" />
          </Field>
        </div>
        <Field id="company-page-linkedin" label="Company LinkedIn page">
          <Input id="company-page-linkedin" inputMode="url" maxLength={300} value={page.extras.linkedin_url} onChange={e => patchExtras({ linkedin_url: e.target.value })} placeholder="https://www.linkedin.com/company/your-company" />
        </Field>
      </SectionCard>

      <SectionCard title="Pitches on this page" description="Only published, public pitches are shown to visitors.">
        {company.pitches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No pitch uses this company name at the moment.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {company.pitches.map(pitch => (
              <li key={pitch.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <Link to={`/app/ideas/${pitch.id}`} className="font-medium hover:text-primary min-w-0 break-words">{pitch.title}</Link>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{pitchStatus(pitch.status, pitch.visibility)}</Badge>
                  <Button asChild type="button" variant="ghost" size="sm"><Link to={`/app/ideas/${pitch.id}/edit`}><Pencil className="h-3.5 w-3.5 mr-1" /> Edit pitch</Link></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="sticky bottom-0 -mx-6 md:-mx-8 px-6 md:px-8 py-3 bg-background/90 backdrop-blur border-t border-border flex items-center justify-between gap-3">
        <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft className="h-4 w-4 mr-1.5" /> All company pages</Button>
        <Button type="submit" disabled={saving} className="bg-gradient-primary">
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save changes
        </Button>
      </div>
    </form>
  );
};

// ---------- every company ----------

const CompanyRow = ({ company, onEdit }: { company: MyCompany; onEdit: () => void }) => {
  const status = pageStatus(company.page ? { published: company.page.is_published } : null);
  const count = company.pitches.length;
  return (
    <li>
      <Card className="glass-card p-5 flex flex-wrap items-center gap-4">
        <CompanyLogo name={company.name} url={company.page?.company.company_logo_url || company.latest?.company_logo_url} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words">{company.name}</div>
          <div className="text-xs text-muted-foreground">
            {count === 1 ? "1 pitch" : `${count} pitches`}
            {company.page && <> · {companyPath(company.page.slug)}</>}
          </div>
        </div>
        <Badge variant="outline" className={`border-transparent ${status.cls}`}>{status.label}</Badge>
        <div className="flex flex-wrap gap-2">
          {company.page && (
            <Button asChild variant="outline" size="sm">
              <Link to={companyPath(company.page.slug)} target="_blank" rel="noopener" aria-label={`${company.page.is_published ? "View" : "Preview"} the page of ${company.name}`}>
                <Eye className="h-3.5 w-3.5 mr-1.5" /> {company.page.is_published ? "View" : "Preview"}
              </Link>
            </Button>
          )}
          <Button size="sm" onClick={onEdit} className={company.page ? undefined : "bg-gradient-primary"} variant={company.page ? "outline" : "default"}
            aria-label={`${company.page ? "Edit the page" : "Create a page"} of ${company.name}`}>
            {company.page ? <><Pencil className="h-3.5 w-3.5 mr-1.5" /> Edit page</> : <><Plus className="h-3.5 w-3.5 mr-1.5" /> Create page</>}
          </Button>
        </div>
      </Card>
    </li>
  );
};

export const CompanyPages = () => {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<MyCompany[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) return;
    try { setCompanies(await loadMyCompanies(user.id)); } catch { setCompanies([]); }
  }, [user]);
  useEffect(() => { reload(); }, [reload]);

  if (!companies) {
    return <div className="space-y-4" aria-busy="true">{[0, 1].map(i => <div key={i} className="h-24 glass-card rounded-2xl animate-pulse" />)}</div>;
  }

  const current = editing ? companies.find(c => c.key === editing) : undefined;
  if (current && user) {
    return <CompanyPageEditor key={current.key} userId={user.id} company={current} onBack={() => setEditing(null)} onSaved={reload} />;
  }

  return (
    <div className="space-y-6">
      <Card className="glass-card p-6 md:p-7">
        <h2 className="font-display font-semibold text-lg flex items-center gap-2"><Building2 className="h-5 w-5 text-primary" /> Company pages</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Every company you pitch ideas for gets its own public page, next to your personal one. It is created when you save a company pitch:
          straight away live when the pitch is public, hidden otherwise. You can edit, publish or hide each page here.
        </p>
      </Card>

      {companies.length === 0 ? (
        <Card className="glass-card p-8 text-center">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mb-4"><Building2 className="h-6 w-6 text-muted-foreground" /></div>
          <h3 className="font-semibold">No company pitches yet</h3>
          <p className="mt-1 text-sm text-muted-foreground max-w-sm mx-auto">
            When you pitch an idea on behalf of a company (choose &quot;Company&quot; at the top of the pitch form), the company gets its own page here.
          </p>
          <Button asChild className="mt-5 bg-gradient-primary"><Link to="/app/ideas/new"><Plus className="h-4 w-4 mr-1.5" /> Pitch an idea</Link></Button>
        </Card>
      ) : (
        <ul className="space-y-3">
          {companies.map(company => <CompanyRow key={company.key} company={company} onEdit={() => setEditing(company.key)} />)}
        </ul>
      )}
    </div>
  );
};
