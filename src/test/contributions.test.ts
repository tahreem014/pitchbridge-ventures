import { describe, it, expect } from "vitest";
import {
  buildTimeline, emptyContribution, emptyMilestone, historyError, isNoAccess, parseHistory, sortContributions, summarizeHistory,
  validateContribution, validateMilestone,
} from "@/lib/contributions";
import { FOUNDER, INVESTOR, PARTNER, founderHistory, partnerHistory } from "./historyFixtures";

describe("parseHistory", () => {
  it("reads the founder's view of an idea's history", () => {
    const h = parseHistory(founderHistory());
    expect(h.viewer).toMatchObject({ isFounder: true, canContribute: true, seesConfidential: true });
    expect(h.origin).toMatchObject({ creatorId: FOUNDER, creatorName: "Fiza Founder", pitchVersion: 2, source: "submission", creatorIsFounder: true });
    expect(h.origin?.snapshot.details?.business_model).toBe("Per-clinic subscription");
    expect(h.origin?.snapshot.documents).toHaveLength(1);
    expect(h.versions.map(v => v.version)).toEqual([3, 2, 1]);
    expect(h.versions[0]).toMatchObject({ isMajor: true, note: "Moved from subscriptions to pay per booking", changes: ["Business model"] });
    expect(h.participants.map(p => [p.name, p.participationType, p.terms?.equityPercent])).toEqual([["Parvez Partner", "co_founder", 10], ["Iqra Investor", "investor", 5]]);
    expect(h.participants[1].terms?.amount).toBe(25000);
    expect(h.contributions.map(c => c.status)).toEqual(["pending", "acknowledged", "recorded", "withdrawn"]);
    expect(h.milestones.map(m => [m.kind, m.status])).toEqual([["milestone", "completed"], ["task", "planned"]]);
  });

  it("keeps the confidential parts out for a participant without NDA access", () => {
    const h = parseHistory(partnerHistory());
    expect(h.viewer).toMatchObject({ isFounder: false, isParticipant: true, seesConfidential: false, participationTypes: ["co_founder"] });
    expect(h.origin?.snapshot).toMatchObject({ restricted: true, details: null, hasDetails: true, documentCount: 1 });
    expect(h.participants[0]).toMatchObject({ isYou: true, agreementId: "agr-partner" });
    expect(h.participants[1]).toMatchObject({ agreementId: null, terms: null, responsibilities: "Provide the funds" });
  });

  it("copes with missing or unexpected values", () => {
    const h = parseHistory({ idea: { id: "x" }, participants: [{ participation_type: "mystery" }], contributions: [{ category: "nope", status: "odd" }] });
    expect(h.origin).toBeNull();
    expect(h.participants).toEqual([]);
    expect(h.contributions[0]).toMatchObject({ category: "other", status: "pending", contributorName: "A former participant" });
    expect(parseHistory(null).versions).toEqual([]);
  });
});

describe("the timeline", () => {
  it("lists the original submission, later versions, completed milestones and contributions that count, newest first", () => {
    const entries = buildTimeline(parseHistory(founderHistory()));
    expect(entries.map(e => e.kind)).toEqual(["version", "milestone", "contribution", "contribution", "version", "origin"]);
    expect(entries.some(e => e.kind === "version" && e.version.version === 1)).toBe(false);   // the origin stands for version 1
    expect(entries.filter(e => e.kind === "contribution").map(e => e.kind === "contribution" && e.contribution.id)).toEqual(["c-ack", "c-mine"]);
  });

  it("shows only important changes when asked", () => {
    const entries = buildTimeline(parseHistory(founderHistory()), true);
    expect(entries.map(e => e.kind)).toEqual(["version", "milestone", "origin"]);
  });
});

describe("summaries and order", () => {
  it("counts what matters", () => {
    expect(summarizeHistory(parseHistory(founderHistory()))).toEqual({
      versions: 3, important: 1, contributions: 2, waiting: 1, milestonesDone: 1, milestonesOpen: 1, participants: 2,
    });
  });

  it("puts what needs the viewer first: a review for the founder, their own pending one for a participant", () => {
    const founder = parseHistory(founderHistory());
    expect(sortContributions(founder.contributions, true)[0].id).toBe("c-pending");
    expect(sortContributions(founder.contributions, true).at(-1)?.id).toBe("c-withdrawn");
    const partner = parseHistory(partnerHistory());
    expect(sortContributions(partner.contributions, false)[0].contributorId).toBe(PARTNER);
  });
});

describe("checking input like the database does", () => {
  const good = { ...emptyContribution(), category: "technical" as const, title: "Built the API", description: "Built the REST API for bookings." };
  it("accepts a complete contribution", () => expect(validateContribution(good, "2026-11-26")).toBeNull());
  it.each([
    [{ category: "" as const }, /category/],
    [{ title: "AB" }, /title of 3 to 120/],
    [{ title: "x".repeat(121) }, /title of 3 to 120/],
    [{ description: "short" }, /at least 10/],
    [{ description: "x".repeat(4001) }, /at most 4000/],
    [{ contributedOn: "2026-12-01" }, /future/],
    [{ contributedOn: "01/12/2026" }, /valid date/],
  ])("refuses %o", (change, message) => {
    expect(validateContribution({ ...good, ...change }, "2026-11-26")).toMatch(message);
  });

  it("checks milestones", () => {
    expect(validateMilestone({ ...emptyMilestone(), title: "Pilot" })).toBeNull();
    expect(validateMilestone({ ...emptyMilestone(), title: "  " })).toMatch(/title/);
    expect(validateMilestone({ ...emptyMilestone(), title: "Pilot", description: "x".repeat(2001) })).toMatch(/2000/);
  });
});

describe("errors", () => {
  it("tells a refusal of access apart from other failures", () => {
    expect(isNoAccess({ code: "PB001", message: "Idea not found" })).toBe(true);
    expect(isNoAccess({ message: "Only the founder and people with a signed agreement on this idea can see its history" })).toBe(true);
    expect(isNoAccess({ message: "network down" })).toBe(false);
    expect(historyError({ message: "Say why you are declining the contribution" })).toBe("Say why you are declining the contribution");
    expect(historyError(null)).toMatch(/Something went wrong/);
  });
});

it("keeps the investor's terms out of a participant's view", () => {
  const h = parseHistory(partnerHistory());
  expect(h.participants.find(p => p.userId === INVESTOR)?.terms).toBeNull();
});
