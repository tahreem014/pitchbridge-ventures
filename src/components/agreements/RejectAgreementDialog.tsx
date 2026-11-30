import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LIMITS, firstName } from "@/lib/agreements";

// Rejecting ends the agreement for good: nobody can sign it afterwards, the money does not count, and the other
// person is told why. To keep working together, a new proposal is needed.
export const RejectAgreementDialog = ({ open, otherName, busy = false, onReject, onClose }: {
  open: boolean;
  otherName: string;
  busy?: boolean;
  onReject: (reason: string) => void;
  onClose: () => void;
}) => {
  const [reason, setReason] = useState("");
  useEffect(() => { if (open) setReason(""); }, [open]);

  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject this agreement?</DialogTitle>
          <DialogDescription>
            {firstName(otherName)} will be told, with your reason. Nobody will be able to sign it, the money will not count as raised, and the proposal is
            withdrawn. To work together again, a new proposal is needed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reject-reason">Why? (optional)</Label>
          <Textarea id="reject-reason" value={reason} maxLength={LIMITS.rejectionReason} rows={4} onChange={e => setReason(e.target.value)}
            placeholder="For example: the equity is lower than we discussed." />
          <p className="text-xs text-muted-foreground">{reason.length}/{LIMITS.rejectionReason}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Keep the agreement</Button>
          <Button className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={busy} onClick={() => onReject(reason)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Reject agreement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
