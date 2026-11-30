import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { Eye, Globe, Loader2, Lock, Paperclip, Pencil, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AccessBadge, MaterialIcon, MaterialPreviewDialog } from "@/components/pitch/PitchDocuments";
import {
  MATERIAL_CATEGORIES, MATERIAL_KINDS, MATERIAL_RULES, MAX_TOTAL_BYTES, MaterialAccess, MaterialKind, OwnDocument,
  categoryLabel, defaultCategory, formatBytes, kindLabel, limitProblem, listOwnDocuments, mimeOf, removeDocument,
  replaceMaterialFile, signedUrls, titleFromFileName, updateMaterial, uploadMaterial, validateFile,
} from "@/lib/pitchDocuments";
import { UploadCancelledError } from "@/lib/storageUpload";

// A file the founder has chosen but not uploaded yet (on a new pitch, it waits until the pitch is saved).
interface Staged {
  key: string; kind: MaterialKind; file: File; title: string; category: string; access: MaterialAccess;
  status: "ready" | "uploading" | "error"; progress: number; error?: string; previewUrl?: string;
}

export interface MaterialsEditorHandle {
  /** How many chosen files are still waiting to be uploaded. */
  queuedCount: () => number;
  /** Uploads every waiting file to the given pitch, one after another. */
  uploadQueued: (ideaId: string) => Promise<{ uploaded: number; failed: number }>;
}

const TAB_LABELS: Record<MaterialKind, string> = { document: "Documents", image: "Images", video: "Videos" };
const HINTS: Record<MaterialKind, string> = {
  document: "Business plans, pitch decks, financial projections, market research. Export PowerPoint, Word or Excel files to PDF first.",
  image: "Product images, prototypes, designs, business photos, diagrams.",
  video: "Product or prototype demonstrations, a startup introduction, a business presentation. For longer videos, add a link in Pitch video URL.",
};

const sortByDate = (docs: OwnDocument[]) => [...docs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const merge = (a: OwnDocument[], b: OwnDocument[]) => sortByDate([...new Map([...a, ...b].map(d => [d.id, d])).values()]);

export const AccessChoice = ({ value, onChange, disabled, label }: {
  value: MaterialAccess; onChange: (v: MaterialAccess) => void; disabled?: boolean; label: string;
}) => (
  <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-border p-0.5">
    {(["confidential", "public"] as const).map(option => (
      <button
        key={option} type="button" role="radio" aria-checked={value === option} disabled={disabled} onClick={() => onChange(option)}
        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${value === option ? (option === "public" ? "bg-primary text-primary-foreground" : "bg-foreground text-background") : "text-muted-foreground hover:text-foreground"}`}
      >
        {option === "public" ? <Globe className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
        {option === "public" ? "Public" : "Confidential"}
      </button>
    ))}
  </div>
);

const CategorySelect = ({ kind, value, onChange, disabled, id, label }: {
  kind: MaterialKind; value: string; onChange: (v: string) => void; disabled?: boolean; id?: string; label: string;
}) => (
  <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger id={id} aria-label={label} className="h-9"><SelectValue /></SelectTrigger>
    <SelectContent>{MATERIAL_CATEGORIES[kind].map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
  </Select>
);

const Thumb = ({ kind, url, title }: { kind: MaterialKind; url?: string; title: string }) => (
  <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary/10 text-primary">
    {kind === "image" && url ? <img src={url} alt={title} className="h-full w-full object-cover" />
      : kind === "video" && url ? <video src={url} muted preload="metadata" aria-hidden className="h-full w-full object-cover" />
      : <MaterialIcon kind={kind} className="h-6 w-6" />}
  </div>
);

// The founder's side of supporting materials: documents, images and videos, each confidential or public.
// On an existing pitch, files are uploaded when the founder presses Upload (separately from Save); on a new pitch
// they wait until the pitch has been saved, because files are stored in the pitch's own folder.
export const MaterialsEditor = forwardRef<MaterialsEditorHandle, {
  ideaId: string | null; userId: string | undefined; onBusyChange?: (busy: boolean) => void;
}>(({ ideaId, userId, onBusyChange }, ref) => {
  const [docs, setDocs] = useState<OwnDocument[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(!!ideaId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [replacing, setReplacing] = useState<Record<string, number>>({});
  const [tab, setTab] = useState<MaterialKind>("document");
  const [dragOver, setDragOver] = useState<MaterialKind | null>(null);
  const [editing, setEditing] = useState<OwnDocument | null>(null);
  const [removing, setRemoving] = useState<OwnDocument | null>(null);
  const [previewing, setPreviewing] = useState<OwnDocument | null>(null);
  const stagedRef = useRef<Staged[]>([]);
  stagedRef.current = staged;
  const replaceInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const aborts = useRef(new Set<AbortController>());

  const refreshUrls = useCallback(async (list: OwnDocument[]) => {
    const visual = list.filter(d => d.kind !== "document");
    if (!visual.length) return;
    const fresh = await signedUrls(visual).catch(() => ({}));
    setUrls(current => ({ ...current, ...fresh }));
  }, []);

  const load = useCallback(async () => {
    if (!ideaId) return;
    setLoading(true);
    try {
      const list = await listOwnDocuments(ideaId);
      // Keeps files this editor uploaded while the list was loading (only those of this pitch).
      setDocs(current => merge(list, current.filter(d => d.filePath.startsWith(`${ideaId}/`))));
      setLoadError(null);
      refreshUrls(list);
    } catch (e) {
      setLoadError((e as Error).message);
    }
    setLoading(false);
  }, [ideaId, refreshUrls]);

  useEffect(() => { load(); }, [load]);

  // Object URLs of chosen images are released when the editor goes away.
  useEffect(() => () => { stagedRef.current.forEach(s => s.previewUrl && URL.revokeObjectURL(s.previewUrl)); }, []);
  useEffect(() => () => { aborts.current.forEach(a => a.abort()); }, []);

  const busy = staged.some(s => s.status === "uploading") || Object.keys(replacing).length > 0;
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  // Leaving the page in the middle of an upload would lose it, so the browser asks first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const counts = useMemo(() => Object.fromEntries(MATERIAL_KINDS.map(k => [k, docs.filter(d => d.kind === k).length + staged.filter(s => s.kind === k).length])) as Record<MaterialKind, number>, [docs, staged]);
  const usedBytes = docs.reduce((sum, d) => sum + d.sizeBytes, 0) + staged.reduce((sum, s) => sum + s.file.size, 0);

  const patchStaged = useCallback((key: string, patch: Partial<Staged>) =>
    setStaged(current => current.map(s => (s.key === key ? { ...s, ...patch } : s))), []);
  const dropStaged = (key: string) => setStaged(current => {
    const gone = current.find(s => s.key === key);
    if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
    return current.filter(s => s.key !== key);
  });

  const addFiles = (kind: MaterialKind, files: FileList | File[]) => {
    const accepted: Staged[] = [];
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      const problem = validateFile(file, kind)
        ?? limitProblem(kind, [...docs, ...stagedRef.current.map(s => ({ kind: s.kind, sizeBytes: s.file.size })), ...accepted.map(s => ({ kind: s.kind, sizeBytes: s.file.size }))], [file]);
      if (problem) { problems.push(`${file.name}: ${problem}`); continue; }
      accepted.push({
        key: crypto.randomUUID(), kind, file, title: titleFromFileName(file.name), category: defaultCategory(kind), access: "confidential",
        status: "ready", progress: 0, previewUrl: kind === "image" ? URL.createObjectURL(file) : undefined,
      });
    }
    problems.slice(0, 3).forEach(p => toast.error(p));
    if (problems.length > 3) toast.error(`${problems.length - 3} more files could not be added.`);
    if (accepted.length) setStaged(current => [...current, ...accepted]);
  };

  // Uploads the waiting files one at a time (kinder to slow connections than all at once) and reports how it went.
  const uploadStaged = useCallback(async (targetIdeaId: string) => {
    let uploaded = 0, failed = 0;
    if (!userId) return { uploaded, failed: stagedRef.current.length };
    for (const { key } of stagedRef.current.filter(s => s.status !== "uploading")) {
      // The founder may have edited the details, or removed the file, while earlier files were uploading.
      const item = stagedRef.current.find(s => s.key === key);
      if (!item) continue;
      const controller = new AbortController();
      aborts.current.add(controller);
      patchStaged(item.key, { status: "uploading", progress: 0, error: undefined });
      try {
        const added = await uploadMaterial({
          ideaId: targetIdeaId, userId, file: item.file, kind: item.kind, title: item.title, category: item.category, access: item.access,
          onProgress: fraction => patchStaged(item.key, { progress: Math.round(fraction * 100) }), signal: controller.signal,
        });
        uploaded++;
        setDocs(current => merge(current, [added]));
        if (item.previewUrl) setUrls(current => ({ ...current, [added.id]: item.previewUrl! }));
        setStaged(current => current.filter(s => s.key !== item.key));
      } catch (e) {
        if (e instanceof UploadCancelledError) { aborts.current.delete(controller); return { uploaded, failed: failed + 1 }; }
        failed++;
        patchStaged(item.key, { status: "error", progress: 0, error: (e as Error).message });
      }
      aborts.current.delete(controller);
    }
    return { uploaded, failed };
  }, [userId, patchStaged]);

  useImperativeHandle(ref, () => ({
    queuedCount: () => stagedRef.current.length,
    uploadQueued: uploadStaged,
  }), [uploadStaged]);

  const uploadNow = async () => {
    if (!ideaId) return;
    const { uploaded, failed } = await uploadStaged(ideaId);
    if (uploaded) toast.success(uploaded === 1 ? "File uploaded" : `${uploaded} files uploaded`);
    if (failed) toast.error(failed === 1 ? "One file could not be uploaded. See the message under it." : `${failed} files could not be uploaded. See the messages under them.`);
  };

  const replace = async (doc: OwnDocument, file: File | undefined) => {
    if (!file || !ideaId) return;
    const problem = validateFile(file, doc.kind) ?? limitProblem(doc.kind, docs.filter(d => d.id !== doc.id), [file]);
    if (problem) { toast.error(problem); return; }
    setReplacing(current => ({ ...current, [doc.id]: 0 }));
    try {
      const updated = await replaceMaterialFile(doc, ideaId, file, {
        onProgress: fraction => setReplacing(current => (doc.id in current ? { ...current, [doc.id]: Math.round(fraction * 100) } : current)),
      });
      setDocs(current => current.map(d => (d.id === doc.id ? updated : d)));
      refreshUrls([updated]);
      toast.success(`"${doc.title}" replaced with ${file.name}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setReplacing(current => { const next = { ...current }; delete next[doc.id]; return next; });
  };

  const confirmRemove = async () => {
    const doc = removing;
    setRemoving(null);
    if (!doc) return;
    try {
      await removeDocument(doc);
      setDocs(current => current.filter(d => d.id !== doc.id));
      toast.success(`"${doc.title}" removed`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const openPreview = async (doc: OwnDocument) => {
    setPreviewing(doc);
    if (!urls[doc.id] || doc.kind === "document") {
      const fresh = await signedUrls([doc], 600).catch(() => ({} as Record<string, string>));
      setUrls(current => ({ ...current, ...fresh }));
    }
  };

  return (
    <section aria-labelledby="materials-heading" className="space-y-4 rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Paperclip className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
        <div>
          <h3 id="materials-heading" className="font-display font-semibold">Supporting materials</h3>
          <p className="text-sm text-muted-foreground">Help investors understand your idea, its planning and its potential. Choose for each file who may see it.</p>
        </div>
      </div>

      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <div className="flex gap-2 rounded-xl bg-muted/50 p-3">
          <Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
          <p><span className="font-medium">Confidential</span> (the default): only investors you approve, after they accept your confidentiality terms. They never receive your original: documents and images come as a copy stamped with their name, videos show their name over the picture.</p>
        </div>
        <div className="flex gap-2 rounded-xl bg-primary/5 p-3">
          <Globe className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary" aria-hidden />
          <p><span className="font-medium">Public</span>: anyone who can see this pitch can view and download the file, like the description above.</p>
        </div>
      </div>

      {ideaId && loading ? (
        <p className="text-sm text-muted-foreground">Loading your materials...</p>
      ) : ideaId && loadError ? (
        <p className="text-sm text-destructive">Could not load your materials: {loadError} <button type="button" className="underline" onClick={load}>Retry</button></p>
      ) : (
        <Tabs value={tab} onValueChange={v => setTab(v as MaterialKind)}>
          <TabsList className="grid h-auto w-full grid-cols-3">
            {MATERIAL_KINDS.map(kind => (
              <TabsTrigger key={kind} value={kind} className="flex-col gap-0.5 py-1.5 sm:flex-row sm:gap-1.5">
                <MaterialIcon kind={kind} className="h-4 w-4" />
                <span>{TAB_LABELS[kind]}</span>
                <span className="text-[11px] text-muted-foreground">{counts[kind]}/{MATERIAL_RULES[kind].maxCount}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          {MATERIAL_KINDS.map(kind => {
            const rules = MATERIAL_RULES[kind];
            const full = counts[kind] >= rules.maxCount;
            const mine = docs.filter(d => d.kind === kind);
            const waiting = staged.filter(s => s.kind === kind);
            const inputId = `materials-input-${kind}`;
            return (
              <TabsContent key={kind} value={kind} className="space-y-3">
                <label
                  htmlFor={inputId}
                  onDragOver={e => { e.preventDefault(); if (!full) setDragOver(kind); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={e => { e.preventDefault(); setDragOver(null); if (!full && e.dataTransfer.files.length) addFiles(kind, e.dataTransfer.files); }}
                  className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-within:ring-2 focus-within:ring-ring ${full ? "cursor-not-allowed opacity-60" : dragOver === kind ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/40"}`}
                >
                  <Upload className="h-6 w-6 text-primary" aria-hidden />
                  <span className="text-sm font-medium">{full ? `You have reached the limit of ${rules.maxCount} ${rules.plural}` : <>Drop {rules.plural} here or <span className="text-primary underline">browse</span></>}</span>
                  <span className="text-xs text-muted-foreground">{rules.typeHint} · up to {formatBytes(rules.maxBytes)} each · at most {rules.maxCount}</span>
                  <span className="max-w-lg text-xs text-muted-foreground">{HINTS[kind]}</span>
                  <input
                    id={inputId} type="file" multiple accept={rules.accept} disabled={full} className="sr-only" aria-label={`Add ${rules.plural}`}
                    onChange={e => { if (e.target.files?.length) addFiles(kind, e.target.files); e.target.value = ""; }}
                  />
                </label>

                {waiting.length > 0 && (
                  <div className="space-y-2">
                    <ul className="space-y-2">
                      {waiting.map(item => (
                        <li key={item.key} className={`rounded-xl border p-3 ${item.status === "error" ? "border-destructive/50 bg-destructive/5" : "border-border bg-background"}`}>
                          <div className="flex gap-3">
                            <Thumb kind={item.kind} url={item.previewUrl} title={item.title} />
                            <div className="min-w-0 flex-1 space-y-2">
                              <p className="truncate text-xs text-muted-foreground">{item.file.name} · {kindLabel(mimeOf(item.file))} · {formatBytes(item.file.size)}</p>
                              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                                <Input
                                  value={item.title} maxLength={120} disabled={item.status === "uploading"} aria-label={`Title for ${item.file.name}`} className="h-9"
                                  onChange={e => patchStaged(item.key, { title: e.target.value })}
                                  onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} // Enter here must not save the whole pitch
                                />
                                <CategorySelect kind={item.kind} value={item.category} disabled={item.status === "uploading"} label={`Category for ${item.file.name}`}
                                  onChange={v => patchStaged(item.key, { category: v })} />
                              </div>
                              <AccessChoice value={item.access} disabled={item.status === "uploading"} label={`Who can see ${item.file.name}`}
                                onChange={v => patchStaged(item.key, { access: v })} />
                              {item.status === "uploading" && (
                                <div className="flex items-center gap-2" aria-live="polite">
                                  <Progress value={item.progress} className="h-1.5 flex-1" aria-label={`Uploading ${item.file.name}`} />
                                  <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{item.progress}%</span>
                                </div>
                              )}
                              {item.status === "error" && <p className="text-xs text-destructive" role="alert">{item.error}</p>}
                            </div>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 flex-shrink-0" disabled={item.status === "uploading"}
                              aria-label={`Remove ${item.file.name} from the list`} onClick={() => dropStaged(item.key)}>
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {ideaId ? (
                      <Button type="button" size="sm" onClick={uploadNow} disabled={busy || !userId} className="bg-gradient-primary">
                        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
                        {busy ? "Uploading..." : staged.length === 1 ? "Upload 1 file" : `Upload ${staged.length} files`}
                      </Button>
                    ) : (
                      <p className="text-xs text-muted-foreground">These files are uploaded when you publish the pitch.</p>
                    )}
                  </div>
                )}

                {mine.length === 0 && waiting.length === 0 ? (
                  <p className="text-sm italic text-muted-foreground/80">No {rules.plural} yet.</p>
                ) : mine.length > 0 && (
                  <ul className="space-y-2">
                    {mine.map(doc => {
                      const progress = replacing[doc.id];
                      return (
                        <li key={doc.id} className="rounded-xl border border-border bg-background p-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <Thumb kind={doc.kind} url={urls[doc.id]} title={doc.title} />
                            <div className="min-w-0 flex-1 basis-32">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-medium">{doc.title}</p>
                                <AccessBadge access={doc.access} />
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {categoryLabel(doc.kind, doc.category)} · {kindLabel(doc.mimeType)} · {formatBytes(doc.sizeBytes)} · added {format(new Date(doc.createdAt), "MMM d, yyyy")}
                              </p>
                            </div>
                            <div className="flex flex-shrink-0 gap-1">
                              <Button type="button" size="icon" variant="ghost" aria-label={`Preview ${doc.title}`} onClick={() => openPreview(doc)}><Eye className="h-4 w-4" /></Button>
                              <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${doc.title}`} onClick={() => setEditing(doc)}><Pencil className="h-4 w-4" /></Button>
                              <Button type="button" size="icon" variant="ghost" aria-label={`Replace ${doc.title}`} disabled={progress !== undefined}
                                onClick={() => replaceInputs.current[doc.id]?.click()}>
                                {progress !== undefined ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                              </Button>
                              <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${doc.title}`} disabled={progress !== undefined} onClick={() => setRemoving(doc)}><Trash2 className="h-4 w-4" /></Button>
                              <input
                                ref={el => { replaceInputs.current[doc.id] = el; }} type="file" accept={rules.accept} className="hidden" aria-label={`New file for ${doc.title}`}
                                onChange={e => { replace(doc, e.target.files?.[0]); e.target.value = ""; }}
                              />
                            </div>
                          </div>
                          {progress !== undefined && (
                            <div className="mt-2 flex items-center gap-2" aria-live="polite">
                              <Progress value={progress} className="h-1.5 flex-1" aria-label={`Replacing ${doc.title}`} />
                              <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{progress}%</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </TabsContent>
            );
          })}
        </Tabs>
      )}

      <p className="text-xs text-muted-foreground">
        {formatBytes(usedBytes)} of {formatBytes(MAX_TOTAL_BYTES)} used. Adding, replacing or removing a file, or changing who can see it, is saved as a new version of your pitch.
      </p>

      <EditMaterialDialog
        doc={editing} onClose={() => setEditing(null)}
        onSaved={updated => { setDocs(current => current.map(d => (d.id === updated.id ? updated : d))); setEditing(null); }}
      />

      <MaterialPreviewDialog doc={previewing} url={previewing ? urls[previewing.id] : undefined} onClose={() => setPreviewing(null)} />

      <AlertDialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this file?</AlertDialogTitle>
            <AlertDialogDescription>
              "{removing?.title}" will no longer be available to anyone. The removal is recorded as a new version of your pitch, and the earlier versions keep its fingerprint.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={confirmRemove}>
              Remove file
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
});
MaterialsEditor.displayName = "MaterialsEditor";

const EditMaterialDialog = ({ doc, onClose, onSaved }: { doc: OwnDocument | null; onClose: () => void; onSaved: (doc: OwnDocument) => void }) => {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("other");
  const [access, setAccess] = useState<MaterialAccess>("confidential");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!doc) return;
    setTitle(doc.title);
    setCategory(doc.category);
    setAccess(doc.access);
  }, [doc]);

  const save = async () => {
    if (!doc || saving) return;
    setSaving(true);
    try {
      const updated = await updateMaterial(doc.id, { title, category, access });
      toast.success("Changes saved");
      onSaved(updated);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setSaving(false);
  };

  return (
    <Dialog open={!!doc} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit file details</DialogTitle>
          <DialogDescription>{doc ? `${kindLabel(doc.mimeType)} · ${formatBytes(doc.sizeBytes)}` : ""}</DialogDescription>
        </DialogHeader>
        {doc && (
          <div className="space-y-4">
            <div>
              <Label htmlFor="material-title">Title</Label>
              <Input id="material-title" value={title} maxLength={120} onChange={e => setTitle(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
            </div>
            <div>
              <Label htmlFor="material-category">Category</Label>
              <CategorySelect kind={doc.kind} value={category} onChange={setCategory} id="material-category" label="Category" />
            </div>
            <div className="space-y-2">
              <Label>Who can see it</Label>
              <div><AccessChoice value={access} onChange={setAccess} label="Who can see it" /></div>
              {access !== doc.access && (
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                  {access === "public"
                    ? "Anyone who can see this pitch will be able to view and download the original file."
                    : "From now on only approved investors who accepted your confidentiality terms can open it. Copies people already downloaded cannot be taken back."}
                </p>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={save} disabled={saving || !title.trim()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
