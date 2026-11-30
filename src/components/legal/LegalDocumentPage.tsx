import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, FileText } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { usePageMeta } from "@/hooks/usePageMeta";
import {
  DRAFT_NOTICE, POLICY_PATHS, POLICY_TITLES, POLICY_VERSIONS, PolicyDocument, formatPolicyDate,
} from "@/lib/legal";
import { LEGAL_CONTENT } from "@/lib/legalContent";

// Links to both documents, used on the sign-in page, the landing footer and inside the app.
export const LegalLinks = ({ className = "" }: { className?: string }) => (
  <nav aria-label="Legal" className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${className}`}>
    <Link to={POLICY_PATHS.terms_of_service} className="hover:text-foreground hover:underline underline-offset-2">Terms of Service</Link>
    <Link to={POLICY_PATHS.privacy_policy} className="hover:text-foreground hover:underline underline-offset-2">Privacy Policy</Link>
  </nav>
);

// The public page of one policy document. Readable without signing in.
export const LegalDocumentPage = ({ document }: { document: PolicyDocument }) => {
  const { user } = useAuth();
  const title = POLICY_TITLES[document];
  const content = LEGAL_CONTENT[document];
  const other: PolicyDocument = document === "terms_of_service" ? "privacy_policy" : "terms_of_service";
  const version = POLICY_VERSIONS[document];
  usePageMeta(title, content.summary.join(" "));

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/80 backdrop-blur sticky top-0 z-30">
        <div className="container mx-auto flex items-center justify-between gap-4 py-4">
          <Link to="/" aria-label="PitchBridge home"><Logo /></Link>
          <nav className="hidden md:flex items-center gap-6 text-sm" aria-label="Main">
            <Link to="/explore" className="text-muted-foreground hover:text-foreground">Explore</Link>
            <Link to="/about" className="text-muted-foreground hover:text-foreground">About</Link>
            <Link to="/pricing" className="text-muted-foreground hover:text-foreground">Pricing</Link>
          </nav>
          {user
            ? <Link to="/app"><Button variant="outline">Back to the app</Button></Link>
            : <Link to="/auth"><Button className="bg-gradient-primary">Sign in</Button></Link>}
        </div>
      </header>

      <section className="hero-bg relative overflow-hidden py-14 md:py-20">
        <div className="container mx-auto relative max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-white/80">
            <FileText className="h-3.5 w-3.5" /> Draft platform policy
          </div>
          <h1 className="mt-4 font-display text-4xl md:text-5xl font-bold text-white">{title}</h1>
          <p className="mt-3 text-sm text-white/70">Last updated {formatPolicyDate(version)} · Version {version}</p>
        </div>
      </section>

      <main className="container mx-auto max-w-4xl py-10 md:py-14">
        <div role="note" className="flex gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" aria-hidden />
          <p>{DRAFT_NOTICE}</p>
        </div>

        <section aria-labelledby="in-short" className="mt-8 glass-card rounded-2xl p-6">
          <h2 id="in-short" className="font-display text-lg font-semibold">In short</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {content.summary.map(line => <li key={line}>{line}</li>)}
          </ul>
        </section>

        <div className="mt-8 grid gap-8 lg:grid-cols-[220px_1fr]">
          <nav aria-label={`${title} sections`} className="hidden lg:block">
            <div className="sticky top-24">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">On this page</div>
              <ol className="mt-3 space-y-1.5 text-sm">
                {content.sections.map(s => (
                  <li key={s.id}><a href={`#${s.id}`} className="text-muted-foreground hover:text-foreground">{s.title.replace(/^\d+\.\s*/, "")}</a></li>
                ))}
              </ol>
            </div>
          </nav>

          <article className="min-w-0 space-y-8">
            {content.sections.map(s => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-24">
                <h2 id={`${s.id}-title`} className="font-display text-xl font-semibold">{s.title}</h2>
                <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
                  {s.blocks.map((block, i) => Array.isArray(block)
                    ? <ul key={i} className="list-disc space-y-1.5 pl-5">{block.map(item => <li key={item}>{item}</li>)}</ul>
                    : <p key={i}>{block}</p>)}
                </div>
              </section>
            ))}

            <div className="rounded-2xl border border-border p-5 text-sm">
              <p>
                Read also our <Link to={POLICY_PATHS[other]} className="font-medium text-primary hover:underline">{POLICY_TITLES[other]}</Link>.
              </p>
            </div>
          </article>
        </div>
      </main>

      <footer className="border-t border-border py-8">
        <div className="container mx-auto flex flex-col items-center justify-between gap-3 text-sm text-muted-foreground md:flex-row">
          <Link to="/" className="inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> PitchBridge home</Link>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
};
