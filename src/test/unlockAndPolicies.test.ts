import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alertKey, badgeText, shouldAlertNewMessage, unreadLabel } from "@/lib/notifications";
import { accessState, canRequestAccess, describeEvent, UNLOCK_STATUS_LABELS } from "@/lib/pitchAccess";
import { emptyParticipationForm } from "@/lib/participation";
import { MIN_UNLOCK_MESSAGE, allAcknowledged, nextSteps, noAcknowledgements, unlockArgs, validateUnlock } from "@/lib/unlock";
import {
  POLICY_VERSIONS, acceptPoliciesArgs, currentAcceptance, fullConsent, hasAcceptedCurrent, noConsent, signupConsentMetadata,
} from "@/lib/legal";
import { LEGAL_CONTENT } from "@/lib/legalContent";

const MIGRATION = readFileSync(join(__dirname, "../../supabase/migrations/20261202090000_unlock_requests_and_policies.sql"), "utf8");

describe("message notifications", () => {
  const note = { id: "n1", type: "message", link: "/app/messages?with=abc", read_at: null, created_at: "2026-11-30T10:00:00Z" };

  it("pops up a new message unless that conversation is already open", () => {
    expect(shouldAlertNewMessage(note, "/app/discover")).toBe(true);
    expect(shouldAlertNewMessage(note, "/app/messages?with=abc")).toBe(false);
    expect(shouldAlertNewMessage(note, "/app/messages?with=other")).toBe(true);
  });

  it("does not pop up read notifications or other kinds", () => {
    expect(shouldAlertNewMessage({ ...note, read_at: "2026-11-30T10:01:00Z" }, "/app")).toBe(false);
    expect(shouldAlertNewMessage({ ...note, type: "proposal" }, "/app")).toBe(false);
    expect(shouldAlertNewMessage(null, "/app")).toBe(false);
  });

  it("treats each new message in a conversation as its own arrival", () => {
    expect(alertKey(note)).not.toBe(alertKey({ ...note, created_at: "2026-11-30T10:05:00Z" }));
  });

  it("caps the badge but tells screen readers the real number", () => {
    expect(badgeText(3)).toBe("3");
    expect(badgeText(27)).toBe("9+");
    expect(unreadLabel(27)).toBe("Notifications, 27 unread");
    expect(unreadLabel(0)).toBe("Notifications");
  });
});

describe("unlock request states", () => {
  it("keeps an idea locked until the request is approved and the NDA is accepted", () => {
    expect(accessState(null)).toBe("none");
    expect(accessState({ status: "pending", ndaAcceptedAt: null, proposalStatus: "pending" })).toBe("pending");
    expect(accessState({ status: "pending", ndaAcceptedAt: null, proposalStatus: "countered" })).toBe("countered");
    expect(accessState({ status: "approved", ndaAcceptedAt: null })).toBe("needs_nda");
    expect(accessState({ status: "approved", ndaAcceptedAt: "2026-11-30T10:00:00Z", proposalStatus: "accepted" })).toBe("granted");
    expect(accessState({ status: "withdrawn", ndaAcceptedAt: null, proposalStatus: "withdrawn" })).toBe("withdrawn");
  });

  it("allows a new request only when nothing is open", () => {
    expect(["none", "rejected", "revoked", "withdrawn"].every(s => canRequestAccess(s as never))).toBe(true);
    expect(["pending", "countered", "needs_nda", "granted"].some(s => canRequestAccess(s as never))).toBe(false);
  });

  it("names the statuses the participant sees", () => {
    expect([UNLOCK_STATUS_LABELS.pending, UNLOCK_STATUS_LABELS.granted, UNLOCK_STATUS_LABELS.rejected, UNLOCK_STATUS_LABELS.countered])
      .toEqual(["Pending", "Accepted", "Rejected", "Counter-proposal"]);
  });

  it("describes a withdrawn request in the founder's activity log", () => {
    expect(describeEvent("access_withdrawn", "Priya", "Lumen")).toBe("Priya withdrew their request to read Lumen");
  });
});

describe("the unlock form", () => {
  const coFounder = () => ({
    ...emptyParticipationForm("co_founder"), roleTitle: "CTO", responsibilities: "Build the product and lead engineering",
    equity: "10", message: "I have shipped three SaaS products and expect a fair share.",
  });

  it("needs the contribution and expectations on top of the participation terms", () => {
    expect(validateUnlock(coFounder())).toEqual({});
    expect(validateUnlock({ ...coFounder(), message: "short" }).message).toMatch(`at least ${MIN_UNLOCK_MESSAGE}`);
    expect(validateUnlock({ ...coFounder(), roleTitle: "" }).roleTitle).toBeDefined();
  });

  it("sends only the chosen type's terms, and accepts the terms only when every box is ticked", () => {
    const acks = { nda: true, nonBinding: true, platformTerms: true };
    expect(unlockArgs("idea-1", coFounder(), "nda-v1", acks)).toEqual({
      _idea_id: "idea-1", _participation_type: "co_founder", _amount: null, _equity: 10,
      _terms: { role_title: "CTO", responsibilities: "Build the product and lead engineering" },
      _message: "I have shipped three SaaS products and expect a fair share.", _nda_version: "nda-v1", _accept_terms: true,
    });
    expect(unlockArgs("idea-1", coFounder(), "nda-v1", { ...acks, platformTerms: false })._accept_terms).toBe(false);
    expect(allAcknowledged(noAcknowledgements())).toBe(false);
  });

  it("never sends an amount for a contractor and explains that nothing is binding until signed", () => {
    const contractor = { ...emptyParticipationForm("contractor"), amount: "500", services: "Design the app", deliverables: "UI kit", timeline: "6 weeks", compensationTerms: "Fixed fee", message: "x".repeat(25) };
    expect(unlockArgs("i", contractor, "nda-v1", noAcknowledgements())._amount).toBeNull();
    const steps = nextSteps(contractor).join(" ");
    expect(steps).toContain("Contractor Agreement");
    expect(steps).toMatch(/no equity, ownership, payment or other obligation exists, until you have both signed/);
  });
});

describe("policy acceptance", () => {
  it("uses the same versions as the database", () => {
    expect(MIGRATION).toContain(`WHEN 'terms_of_service' THEN '${POLICY_VERSIONS.terms_of_service}'`);
    expect(MIGRATION).toContain(`WHEN 'privacy_policy' THEN '${POLICY_VERSIONS.privacy_policy}'`);
    expect(signupConsentMetadata()).toEqual({ terms_version: POLICY_VERSIONS.terms_of_service, privacy_version: POLICY_VERSIONS.privacy_policy });
    expect(acceptPoliciesArgs()).toEqual({ _terms_version: POLICY_VERSIONS.terms_of_service, _privacy_version: POLICY_VERSIONS.privacy_policy });
  });

  it("needs the current version of both documents", () => {
    const t = { document: "terms_of_service", version: POLICY_VERSIONS.terms_of_service };
    const p = { document: "privacy_policy", version: POLICY_VERSIONS.privacy_policy };
    expect(hasAcceptedCurrent([t, p])).toBe(true);
    expect(hasAcceptedCurrent([t])).toBe(false);
    expect(hasAcceptedCurrent([t, { ...p, version: "2020-01-01" }])).toBe(false);
    expect(hasAcceptedCurrent(null)).toBe(false);
  });

  it("finds when the current version was accepted", () => {
    const rows = [
      { document: "terms_of_service", version: "2020-01-01", accepted_at: "2020-01-02T00:00:00Z", source: "signup" },
      { document: "terms_of_service", version: POLICY_VERSIONS.terms_of_service, accepted_at: "2026-11-30T09:00:00Z", source: "in_app" },
    ];
    expect(currentAcceptance(rows, "terms_of_service")?.accepted_at).toBe("2026-11-30T09:00:00Z");
    expect(currentAcceptance(rows, "privacy_policy")).toBeNull();
  });

  it("needs both signup boxes", () => {
    expect(fullConsent(noConsent())).toBe(false);
    expect(fullConsent({ terms_of_service: true, privacy_policy: false })).toBe(false);
    expect(fullConsent({ terms_of_service: true, privacy_policy: true })).toBe(true);
  });
});

describe("the policy documents", () => {
  const text = (doc: "terms_of_service" | "privacy_policy") =>
    LEGAL_CONTENT[doc].sections.map(s => `${s.title} ${s.blocks.flat().join(" ")}`).join(" ").toLowerCase();

  it("cover every required topic between them", () => {
    const all = `${text("terms_of_service")} ${text("privacy_policy")}`;
    for (const topic of [
      "user account", "profile information", "pitch and business information", "uploaded documents and media", "stored",
      "confidentiality", "acceptable use", "intellectual property", "investor and entrepreneur interactions",
      "electronic signatures", "payments", "account security", "changes to",
    ]) expect(all, topic).toContain(topic);
  });

  it("do not promise legal protection or enforceability", () => {
    const all = `${text("terms_of_service")} ${text("privacy_policy")}`;
    expect(all).toContain("does not guarantee that any agreement is legally enforceable in every jurisdiction");
    expect(all).toContain("does not by itself create, prove or protect ownership");
    expect(all).not.toMatch(/guarantees? (legal protection|that your idea is protected)/);
  });

  it("say that nothing is agreed until both sign", () => {
    expect(text("terms_of_service")).toContain("equity, ownership, payment and other obligations exist only as written in an agreement that every party has signed");
  });

  it("have unique section anchors", () => {
    for (const doc of ["terms_of_service", "privacy_policy"] as const) {
      const ids = LEGAL_CONTENT[doc].sections.map(s => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
