import { Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { POLICY_PATHS, POLICY_TITLES, PolicyConsent, PolicyDocument } from "@/lib/legal";

// The two separate acceptance boxes, each with a link that opens the document in a new tab (so a half-filled form is
// not lost). Used on the signup form and on the screen that asks existing accounts to accept.
export const PolicyConsentFields = ({ value, onChange, idPrefix, showError = false }: {
  value: PolicyConsent;
  onChange: (next: PolicyConsent) => void;
  idPrefix: string;
  showError?: boolean;
}) => {
  const row = (doc: PolicyDocument) => {
    const id = `${idPrefix}-${doc}`;
    const missing = showError && !value[doc];
    return (
      <div className="flex items-start gap-3">
        <Checkbox
          id={id} checked={value[doc]} className="mt-0.5" aria-invalid={missing}
          // Named by the sentence AND the document, so a screen reader can tell the two boxes apart.
          aria-labelledby={`${id}-text ${id}-link`} aria-describedby={missing ? `${id}-error` : undefined}
          onCheckedChange={v => onChange({ ...value, [doc]: v === true })}
        />
        <div className="text-sm leading-snug">
          {/* The label is only the text, so clicking the link opens the document instead of ticking the box. */}
          <label id={`${id}-text`} htmlFor={id} className="cursor-pointer">I have read and agree to the </label>
          <Link id={`${id}-link`} to={POLICY_PATHS[doc]} target="_blank" rel="noopener" className="font-medium text-primary underline-offset-2 hover:underline">
            {POLICY_TITLES[doc]}
          </Link>
          {missing && <span id={`${id}-error`} className="mt-0.5 block text-xs text-destructive">Please accept the {POLICY_TITLES[doc]} to continue.</span>}
        </div>
      </div>
    );
  };
  return (
    <fieldset className="space-y-2.5">
      <legend className="sr-only">Terms of Service and Privacy Policy</legend>
      {row("terms_of_service")}
      {row("privacy_policy")}
    </fieldset>
  );
};
