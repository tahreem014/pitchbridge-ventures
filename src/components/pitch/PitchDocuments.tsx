import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft, ChevronRight, Download, Eye, FileText, Film, Globe, ImageIcon, Loader2, Lock, Play, ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  MATERIAL_KINDS, MaterialAccess, MaterialKind, OwnDocument, PitchDocument, categoryLabel, downloadLink, downloadName,
  fetchStampedCopy, formatBytes, kindLabel, listPublicMaterials, openConfidentialVideo, signedUrls,
} from "@/lib/pitchDocuments";

const SECTION_TITLES: Record<MaterialKind, string> = { document: "Documents", image: "Images", video: "Videos" };

export const MaterialIcon = ({ kind, className = "h-5 w-5" }: { kind: MaterialKind; className?: string }) =>
  kind === "video" ? <Film className={className} aria-hidden /> : kind === "image" ? <ImageIcon className={className} aria-hidden /> : <FileText className={className} aria-hidden />;

export const AccessBadge = ({ access }: { access: MaterialAccess }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${access === "public" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
    {access === "public" ? <Globe className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
    {access === "public" ? "Public" : "Confidential"}
  </span>
);

const meta = (doc: PitchDocument) => `${categoryLabel(doc.kind, doc.category)} · ${kindLabel(doc.mimeType)} · ${formatBytes(doc.sizeBytes)}`;

// Starts a download of a file the viewer may read, without leaving the page.
const startDownload = async (doc: OwnDocument) => {
  try {
    const url = await downloadLink(doc);
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) {
    toast.error((e as Error).message);
  }
};

// The confidential materials, grouped by kind. Documents and images open as a stamped copy, videos in a protected player.
export const PitchDocuments = ({ documents, onView, note }: { documents: PitchDocument[]; onView: (doc: PitchDocument) => void; note?: string }) => {
  if (documents.length === 0) return null;
  return (
    <section className="mt-6">
      <h4 className="font-display font-semibold">Confidential materials</h4>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      {MATERIAL_KINDS.map(kind => {
        const group = documents.filter(d => d.kind === kind);
        if (!group.length) return null;
        return (
          <div key={kind} className="mt-4">
            <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{SECTION_TITLES[kind]}</h5>
            <ul className="mt-2 space-y-2">
              {group.map(doc => (
                <li key={doc.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><MaterialIcon kind={doc.kind} /></span>
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-medium">{doc.title}</p>
                    <p className="text-xs text-muted-foreground">{meta(doc)}</p>
                  </div>
                  <Button size="sm" variant="outline" aria-label={`${doc.kind === "video" ? "Play" : "View"} ${doc.title}`} onClick={() => onView(doc)}>
                    {doc.kind === "video" ? <Play className="mr-1.5 h-3.5 w-3.5" /> : <Eye className="mr-1.5 h-3.5 w-3.5" />}
                    {doc.kind === "video" ? "Play" : "View"}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
};

type ViewerState = { status: "loading" } | { status: "ready"; url: string } | { status: "error"; message: string };

// Shows the stamped copy the server returns. The original file is never sent to the browser.
export const DocumentViewerDialog = ({ doc, onClose }: { doc: PitchDocument | null; onClose: () => void }) => {
  const [state, setState] = useState<ViewerState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const docId = doc?.id;

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setState({ status: "loading" });
    fetchStampedCopy(docId)
      .then(blob => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ status: "ready", url: objectUrl });
      })
      .catch((e: Error) => { if (!cancelled) setState({ status: "error", message: e.message }); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId, attempt]);

  return (
    <Dialog open={!!doc} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{doc?.title}</DialogTitle>
          <DialogDescription>
            Confidential. This copy has your name and email stamped on every page, and each time you open a document it is recorded.
          </DialogDescription>
        </DialogHeader>

        {state.status === "loading" && (
          <div className="flex h-[60vh] flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
            Preparing your copy...
          </div>
        )}

        {state.status === "error" && (
          <div className="flex h-[40vh] flex-col items-center justify-center gap-3 text-center">
            <ShieldAlert className="h-7 w-7 text-destructive" />
            <p className="max-w-md text-sm">{state.message}</p>
            <Button size="sm" variant="outline" onClick={() => setAttempt(a => a + 1)}>Try again</Button>
          </div>
        )}

        {state.status === "ready" && doc && (
          <div className="space-y-3">
            <iframe title={`${doc.title} (confidential copy)`} src={state.url} className="h-[65vh] w-full rounded-lg border border-border bg-muted" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Please do not copy or share it. Anything you share can be traced back to you.</p>
              <Button asChild size="sm" variant="outline">
                <a href={state.url} download={downloadName(doc.title)}><Download className="mr-1.5 h-3.5 w-3.5" /> Download this copy</a>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

type VideoState = { status: "loading" } | { status: "ready"; url: string; viewer: string } | { status: "error"; message: string };

// A confidential video cannot be stamped like a PDF. The server checks access, records the view and returns a link that
// expires after a few minutes; the viewer's name and email are shown over the picture, and the player offers no download.
export const ConfidentialVideoDialog = ({ doc, onClose }: { doc: PitchDocument | null; onClose: () => void }) => {
  const [state, setState] = useState<VideoState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const docId = doc?.id;

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    setState({ status: "loading" });
    openConfidentialVideo(docId)
      .then(link => {
        if (cancelled) return;
        const viewer = [link.viewerName, link.viewerEmail].filter(Boolean).join(" · ") || "Confidential";
        setState({ status: "ready", url: link.url, viewer });
      })
      .catch((e: Error) => { if (!cancelled) setState({ status: "error", message: e.message }); });
    return () => { cancelled = true; };
  }, [docId, attempt]);

  const expired = () => setState({ status: "error", message: "The link to this video has expired or could not be played. Open it again." });

  return (
    <Dialog open={!!doc} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{doc?.title}</DialogTitle>
          <DialogDescription>
            Confidential. Your name and email are shown over the video, each time you open it is recorded, and the link stops working after 10 minutes.
          </DialogDescription>
        </DialogHeader>

        {state.status === "loading" && (
          <div className="flex h-[50vh] flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
            Opening the video...
          </div>
        )}

        {state.status === "error" && (
          <div className="flex h-[40vh] flex-col items-center justify-center gap-3 text-center">
            <ShieldAlert className="h-7 w-7 text-destructive" />
            <p className="max-w-md text-sm">{state.message}</p>
            <Button size="sm" variant="outline" onClick={() => setAttempt(a => a + 1)}>Try again</Button>
          </div>
        )}

        {state.status === "ready" && doc && (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-lg bg-black" onContextMenu={e => e.preventDefault()}>
              <video
                src={state.url} controls autoPlay playsInline preload="metadata" aria-label={`${doc.title} (confidential video)`}
                controlsList="nodownload noremoteplayback" disablePictureInPicture onError={expired}
                className="max-h-[65vh] w-full"
              />
              <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-2 place-items-center gap-6 overflow-hidden p-6 sm:grid-cols-3">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className="-rotate-[20deg] select-none whitespace-nowrap text-[11px] font-medium text-white/25 [text-shadow:0_1px_2px_rgba(0,0,0,0.5)]">
                    {state.viewer}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Please do not record or share this video. It was shared with you under the founder's confidentiality terms.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

// Shows a file the viewer may read in full (their own, or a public one): an image, a video player or the PDF itself.
export const MaterialPreviewDialog = ({ doc, url, onClose, onPrev, onNext, position }: {
  doc: OwnDocument | null; url: string | undefined; onClose: () => void;
  onPrev?: () => void; onNext?: () => void; position?: string;
}) => (
  <Dialog open={!!doc} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-4xl">
      <DialogHeader>
        <DialogTitle>{doc?.title}</DialogTitle>
        <DialogDescription>{doc ? meta(doc) : ""}</DialogDescription>
      </DialogHeader>
      {doc && !url && (
        <div className="flex h-[40vh] items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading preview...</div>
      )}
      {doc && url && (
        doc.kind === "image" ? <img src={url} alt={doc.title} className="mx-auto max-h-[65vh] rounded-lg object-contain" />
        : doc.kind === "video" ? <video src={url} controls playsInline preload="metadata" aria-label={doc.title} className="max-h-[65vh] w-full rounded-lg bg-black" />
        : <iframe title={`${doc.title} (preview)`} src={url} className="h-[65vh] w-full rounded-lg border border-border bg-muted" />
      )}
      {doc && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onPrev && <Button size="icon" variant="outline" aria-label="Previous image" onClick={onPrev}><ChevronLeft className="h-4 w-4" /></Button>}
            {onNext && <Button size="icon" variant="outline" aria-label="Next image" onClick={onNext}><ChevronRight className="h-4 w-4" /></Button>}
            {position && <span className="text-xs text-muted-foreground">{position}</span>}
          </div>
          <Button size="sm" variant="outline" onClick={() => startDownload(doc)}><Download className="mr-1.5 h-3.5 w-3.5" /> Download</Button>
        </div>
      )}
    </DialogContent>
  </Dialog>
);

// The materials the founder chose to make public, for everyone who can see the pitch. Renders nothing when there are none.
export const PublicMaterials = ({ ideaId }: { ideaId: string }) => {
  const [items, setItems] = useState<OwnDocument[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<OwnDocument | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listPublicMaterials(ideaId);
      setItems(list);
      setUrls(list.length ? await signedUrls(list) : {});
    } catch {
      setItems([]); // public extras are optional; the rest of the page still works
    }
  }, [ideaId]);

  useEffect(() => { load(); }, [load]);

  if (items.length === 0) return null;
  const images = items.filter(d => d.kind === "image");
  const videos = items.filter(d => d.kind === "video");
  const documents = items.filter(d => d.kind === "document");
  const imageIndex = open?.kind === "image" ? images.findIndex(d => d.id === open.id) : -1;
  const step = (delta: number) => setOpen(images[(imageIndex + delta + images.length) % images.length]);

  return (
    <Card className="glass-card p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-semibold">Pitch materials</h3>
        <AccessBadge access="public" />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Images, videos and documents the founder shares with everyone who can see this pitch.</p>

      {images.length > 0 && (
        <section className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Images</h4>
          <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {images.map(img => (
              <li key={img.id}>
                <button type="button" onClick={() => setOpen(img)} aria-label={`Open ${img.title}`}
                  className="group block w-full overflow-hidden rounded-xl border border-border text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="aspect-[4/3] bg-muted">
                    {urls[img.id]
                      ? <img src={urls[img.id]} alt={img.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      : <div className="flex h-full items-center justify-center text-muted-foreground"><ImageIcon className="h-6 w-6" /></div>}
                  </div>
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-medium">{img.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{categoryLabel(img.kind, img.category)}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {videos.length > 0 && (
        <section className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Videos</h4>
          <ul className="mt-2 grid gap-4 sm:grid-cols-2">
            {videos.map(video => (
              <li key={video.id} className="overflow-hidden rounded-xl border border-border">
                {urls[video.id]
                  ? <video src={urls[video.id]} controls playsInline preload="metadata" aria-label={video.title} className="aspect-video w-full bg-black" />
                  : <div className="flex aspect-video items-center justify-center bg-muted text-muted-foreground"><Film className="h-6 w-6" /></div>}
                <div className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{video.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{categoryLabel(video.kind, video.category)} · {formatBytes(video.sizeBytes)}</p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label={`Download ${video.title}`} onClick={() => startDownload(video)}><Download className="h-4 w-4" /></Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {documents.length > 0 && (
        <section className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Documents</h4>
          <ul className="mt-2 space-y-2">
            {documents.map(doc => (
              <li key={doc.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium">{doc.title}</p>
                  <p className="text-xs text-muted-foreground">{meta(doc)}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" aria-label={`Preview ${doc.title}`} onClick={() => setOpen(doc)}><Eye className="mr-1.5 h-3.5 w-3.5" /> Preview</Button>
                  <Button size="sm" variant="outline" aria-label={`Download ${doc.title}`} onClick={() => startDownload(doc)}><Download className="mr-1.5 h-3.5 w-3.5" /> Download</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <MaterialPreviewDialog
        doc={open} url={open ? urls[open.id] : undefined} onClose={() => setOpen(null)}
        onPrev={imageIndex >= 0 && images.length > 1 ? () => step(-1) : undefined}
        onNext={imageIndex >= 0 && images.length > 1 ? () => step(1) : undefined}
        position={imageIndex >= 0 && images.length > 1 ? `${imageIndex + 1} of ${images.length}` : undefined}
      />
    </Card>
  );
};
