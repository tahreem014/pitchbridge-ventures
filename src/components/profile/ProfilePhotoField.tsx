import { useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  AVATAR_ACCEPT, removeAvatarFile, resizeToSquare, uploadAvatar, validateAvatarFile,
} from "@/lib/avatar";
import { emit, PROFILE_CHANGED } from "@/lib/events";
import { cn } from "@/lib/utils";

// The profile photo with its upload / change / remove buttons. A change is saved on the profile straight away
// (not with the rest of the form), and the old file is deleted once the new one is in place.
export const ProfilePhotoField = ({ userId, avatarUrl, fallback, onChange, invalid, className }: {
  userId: string;
  avatarUrl: string | null;
  fallback: string;
  onChange: (url: string | null) => void;
  invalid?: boolean;
  className?: string;
}) => {
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const choose = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so choosing the same file again still fires
    if (!file) return;
    const problem = validateAvatarFile(file);
    if (problem) { toast.error(problem); return; }

    setBusy(true);
    try {
      const previous = avatarUrl;
      const url = await uploadAvatar(userId, await resizeToSquare(file));
      const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", userId);
      if (error) { await removeAvatarFile(url); throw error; }
      onChange(url);
      await removeAvatarFile(previous);
      emit(PROFILE_CHANGED);
      toast.success("Profile photo updated");
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? "Could not upload that photo");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!avatarUrl) return;
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", userId);
    if (error) { setBusy(false); toast.error(error.message); return; }
    await removeAvatarFile(avatarUrl);
    onChange(null);
    setBusy(false);
    emit(PROFILE_CHANGED);
    toast.success("Profile photo removed");
  };

  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-center gap-5", className)}>
      <div className="relative h-24 w-24 flex-shrink-0">
        <Avatar className={cn("h-24 w-24", invalid && "ring-2 ring-destructive ring-offset-2 ring-offset-background")}>
          {avatarUrl && <AvatarImage src={avatarUrl} alt="Your profile photo" />}
          <AvatarFallback className="bg-gradient-primary text-white text-3xl">{fallback}</AvatarFallback>
        </Avatar>
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}
      </div>
      <div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileInput} type="file" accept={AVATAR_ACCEPT} className="hidden" aria-label="Upload profile photo" onChange={choose} />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Camera className="h-3.5 w-3.5 mr-1.5" /> {avatarUrl ? "Change photo" : "Upload photo"}
          </Button>
          {avatarUrl && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Remove
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">PNG, JPG or WebP. Your photo is cropped to a square automatically.</p>
      </div>
    </div>
  );
};
