import { describe, it, expect } from "vitest";
import {
  cleanAchievements, cleanExperience, cleanSkills, emptyExperience, formatPeriod, isValidYear, MicrositeForm, micrositePath,
  micrositeUrl, normalizeLinkedIn, readAchievements, readEducation, readExperience, readSkills, safeHttpUrl, slugify,
  validateMicrosite, validateSlug, withSuffix,
} from "@/lib/microsite";

const goodForm = (over: Partial<MicrositeForm> = {}): MicrositeForm => ({
  slug: "tahreem-nisa", is_published: true, skills: ["Strategy"], experience: [], education: [], achievements: [],
  company_role: "", company_industry: "", company_description: "", linkedin_url: "", ...over,
});

describe("page address", () => {
  it("turns a name into a valid address", () => {
    expect(slugify("Tahreem Nisa")).toBe("tahreem-nisa");
    expect(slugify("  Zoë  O'Brien-Smith!! ")).toBe("zoe-o-brien-smith");
    expect(validateSlug(slugify("Zoë O'Brien"))).toBeNull();
  });

  it("always produces something acceptable, even from nothing", () => {
    for (const input of ["", "   ", "!!!", "a", "ab", "日本語", null, undefined]) {
      expect(validateSlug(slugify(input as string))).toBeNull();
    }
  });

  it("caps the length without leaving a trailing hyphen", () => {
    const slug = slugify("word ".repeat(30));
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
    expect(validateSlug(slug)).toBeNull();
  });

  it("rejects addresses the database would reject", () => {
    for (const bad of ["ab", "UPPER-case", "has space", "double--hyphen", "-leading", "trailing-", "under_score", "a".repeat(41), "dot.dot"]) {
      expect(validateSlug(bad), bad).not.toBeNull();
    }
    for (const ok of ["abc", "a-b-c", "tahreem-nisa-4f2a", "founder1"]) expect(validateSlug(ok), ok).toBeNull();
  });

  it("makes a clash-free variant that is still valid", () => {
    const next = withSuffix("tahreem-nisa", "ZZ9!");
    expect(next).toBe("tahreem-nisa-zz9x");
    expect(validateSlug(withSuffix("a".repeat(40)))).toBeNull();
    expect(validateSlug(withSuffix("tahreem-nisa"))).toBeNull();
  });

  it("builds the public path and link", () => {
    expect(micrositePath("tahreem-nisa")).toBe("/entrepreneurs/tahreem-nisa");
    expect(micrositeUrl("tahreem-nisa", "https://pitchbridge.example")).toBe("https://pitchbridge.example/entrepreneurs/tahreem-nisa");
  });
});

describe("links", () => {
  it("only accepts plain web addresses", () => {
    expect(safeHttpUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(safeHttpUrl("example.com")).toBe("https://example.com/");
  });

  it("refuses script, data and other schemes and junk", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "mailto:a@b.co", "ftp://example.com", "vbscript:x", "//evil", "localhost", "", "   ", null, undefined]) {
      expect(safeHttpUrl(bad as string), String(bad)).toBeNull();
    }
  });

  it("accepts only https LinkedIn links, or none", () => {
    expect(normalizeLinkedIn("")).toEqual({ url: null });
    expect(normalizeLinkedIn("linkedin.com/in/tahreem").url).toBe("https://linkedin.com/in/tahreem");
    expect(normalizeLinkedIn("http://www.linkedin.com/in/tahreem").url).toBe("https://www.linkedin.com/in/tahreem");
    expect(normalizeLinkedIn("https://example.com/in/x").error).toMatch(/linkedin\.com/);
    expect(normalizeLinkedIn("https://notlinkedin.com/in/x").error).toBeTruthy();
    expect(normalizeLinkedIn("https://linkedin.com.evil.io/in/x").error).toBeTruthy();
    expect(normalizeLinkedIn("javascript:alert(1)").error).toBeTruthy();
  });
});

describe("years and periods", () => {
  it("validates four-digit years", () => {
    for (const ok of ["", "1999", "2024"]) expect(isValidYear(ok)).toBe(true);
    for (const bad of ["99", "20245", "abcd", "1800", "2101"]) expect(isValidYear(bad)).toBe(false);
  });

  it("formats a period", () => {
    expect(formatPeriod("2019", "2022")).toBe("2019 – 2022");
    expect(formatPeriod("2019", "")).toBe("2019 – Present");
    expect(formatPeriod("2019", "", "")).toBe("2019");
    expect(formatPeriod("2020", "2020")).toBe("2020");
    expect(formatPeriod("", "2022")).toBe("2022");
    expect(formatPeriod("", "")).toBe("");
  });
});

describe("reading stored values defensively", () => {
  it("returns empty lists for anything that is not a list", () => {
    for (const bad of [null, undefined, "x", 5, {}, { a: 1 }]) {
      expect(readExperience(bad)).toEqual([]);
      expect(readEducation(bad)).toEqual([]);
      expect(readAchievements(bad)).toEqual([]);
      expect(readSkills(bad)).toEqual([]);
    }
  });

  it("keeps only text fields, drops junk entries and unknown keys", () => {
    const stored = [
      { role: "CEO", organization: "Acme", start_year: "2020", end_year: null, description: "Led it", secret: "x" },
      "not an object", null, [], 7,
      { role: 5, organization: { nested: true } },
      { role: "", organization: "", description: "" },
    ];
    expect(readExperience(stored)).toEqual([{ role: "CEO", organization: "Acme", start_year: "2020", end_year: "", description: "Led it" }]);
  });

  it("trims skills and ignores non-text", () => {
    expect(readSkills([" Sales ", 3, "", null, "Ops"])).toEqual(["Sales", "Ops"]);
  });
});

describe("preparing what is saved", () => {
  it("de-duplicates skills ignoring case, trims, caps length and count", () => {
    expect(cleanSkills(["  Sales ", "sales", "Product   design", "", "   "])).toEqual(["Sales", "Product design"]);
    expect(cleanSkills(["x".repeat(60)])[0]).toHaveLength(40);
    expect(cleanSkills(Array.from({ length: 30 }, (_, i) => `skill ${i}`))).toHaveLength(20);
  });

  it("drops blank entries and trims the rest", () => {
    expect(cleanExperience([emptyExperience(), { ...emptyExperience(), role: "  CEO " }])).toEqual([{ ...emptyExperience(), role: "CEO" }]);
    expect(cleanAchievements([{ title: " ", description: "" }, { title: "Won", description: " big " }])).toEqual([{ title: "Won", description: "big" }]);
  });
});

describe("validateMicrosite", () => {
  it("accepts a good form", () => {
    expect(validateMicrosite(goodForm())).toBeNull();
  });

  it("reports a bad address, year order, year format and LinkedIn link", () => {
    expect(validateMicrosite(goodForm({ slug: "x" }))).toMatch(/address/);
    expect(validateMicrosite(goodForm({ experience: [{ ...emptyExperience(), role: "CEO", start_year: "2022", end_year: "2019" }] }))).toMatch(/before its start/);
    expect(validateMicrosite(goodForm({ experience: [{ ...emptyExperience(), role: "CEO", start_year: "22" }] }))).toMatch(/four digits/);
    expect(validateMicrosite(goodForm({ education: [{ school: "LUMS", degree: "", field: "", start_year: "abcd", end_year: "" }] }))).toMatch(/four digits/);
    expect(validateMicrosite(goodForm({ linkedin_url: "https://example.com" }))).toMatch(/linkedin/i);
  });
});
