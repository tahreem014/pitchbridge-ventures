import { useEffect, useRef, useState } from "react";
import { Download, Eye, FileCheck2, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AgreementItem, downloadSignedPdf, ensureSignedPdf } from "@/lib/agreements";
import { pdfFileName } from "@/lib/agreementPdf";
import { formatWhen, shortHash } from "@/lib/pitchAccess";

// The final, signed PDF of a fully signed agreement. It is made once, on the server, from the recorded agreement and
// kept in a private bucket that only the two parties can read. Opening it checks the file against the fingerprint
// recorded when it was made, so a changed file is noticed.
export const SignedPdfCard = ({ agreement, onMade }: { agreement: AgreementItem; onMade: () => void }) => {
  const file = agreement.finalPdf;
  const [making, setMaking] = useState(false);
  const [makeError, setMakeError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"view" | "download" | null>(null);
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [checked, setChecked] = useState<boolean | null>(null);
  const tried = useRef<string | null>(null);

  const make = async () => {
    setMaking(true); setMakeError(null);
    try {
      await ensureSignedPdf(agreement.id);
      onMade();
    } catch (e) {
      setMakeError((e as Error).message);
    }
    setMaking(false);
  };

  // Either party opening a fully signed agreement that has no PDF yet makes it (once per page visit).
  useEffect(() => {
    if (agreement.status !== "executed" || file || tried.current === agreement.id) return;
    tried.current = agreement.id;
    make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreement.id, agreement.status, file]);

  useEffect(() => () => { if (viewUrl) URL.revokeObjectURL(viewUrl); }, [viewUrl]);

  if (agreement.status !== "executed") return null;

  const open = async (mode: "view" | "download") => {
    if (!file) return;
    setBusy(mode);
    try {
      const { blob, intact } = await downloadSignedPdf(file);
      setChecked(intact);
      if (!intact) {
        toast.error("This file does not match the fingerprint recorded when it was signed, so it was not opened. Please contact PitchBridge.");
      } else if (mode === "view") {
        setViewUrl(URL.createObjectURL(blob));
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = pdfFileName(agreement);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  return (
    <Card className="glass-card p-5" data-testid="signed-pdf">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><FileCheck2 className="h-5 w-5" /></div>
          <div className="text-sm">
            <div className="font-medium">Signed agreement (PDF)</div>
            {file ? (
              <div className="text-xs text-muted-foreground">
                Stored securely {formatWhen(file.createdAt)} · fingerprint {shortHash(file.sha256)}. Only the two parties can open it.
              </div>
            ) : making ? (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparing the signed PDF…</div>
            ) : (
              <div className="text-xs text-muted-foreground">{makeError ?? "The signed PDF has not been made yet."}</div>
            )}
            {checked === true && <div className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">Checked: this file matches the fingerprint recorded when it was signed.</div>}
            {checked === false && <div className="mt-1 flex items-center gap-1 text-xs text-destructive"><ShieldAlert className="h-3.5 w-3.5" /> This file does not match its recorded fingerprint.</div>}
          </div>
        </div>
        <div className="flex gap-2">
          {file ? (
            <>
              <Button variant="outline" disabled={busy !== null} onClick={() => open("view")}>
                {busy === "view" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Eye className="mr-1.5 h-4 w-4" />} View
              </Button>
              <Button className="bg-gradient-primary" disabled={busy !== null} onClick={() => open("download")}>
                {busy === "download" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />} Download signed PDF
              </Button>
            </>
          ) : (
            <Button variant="outline" disabled={making} onClick={make}>
              {making && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} {makeError ? "Try again" : "Prepare the signed PDF"}
            </Button>
          )}
        </div>
      </div>

      <Dialog open={!!viewUrl} onOpenChange={o => { if (!o) { setViewUrl(null); } }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Signed agreement</DialogTitle>
            <DialogDescription>{agreement.ideaTitle ?? "Agreement"} · version {agreement.version}</DialogDescription>
          </DialogHeader>
          {viewUrl && <iframe src={viewUrl} title="Signed agreement PDF" className="h-[70vh] w-full rounded-lg border border-border" />}
        </DialogContent>
      </Dialog>
    </Card>
  );
};
