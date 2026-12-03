import { describe, it, expect } from "vitest";
import { STAGES, allowedNextStages, canTransition } from "../../backend/src/modules/leads/stages.js";
import {
  companyDomain,
  hostnameFromUrl,
  normalizeEmail,
  normalizePhone,
  normalizeWebsite,
} from "../../backend/src/modules/leads/normalize.js";
import { csvCell, parseCsv, parseLeadImport, toCsv } from "../../backend/src/modules/leads/csv.js";

describe("pipeline stages", () => {
  it("has the nine agreed stages in order", () => {
    expect(STAGES).toEqual([
      "Prospect", "Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation", "Won", "Lost",
    ]);
  });

  it("allows skipping forward, one step back, Lost from any open stage", () => {
    expect(canTransition("Prospect", "Meeting")).toBe(true);
    expect(canTransition("Proposal", "Requirements")).toBe(true);
    expect(canTransition("Proposal", "Interested")).toBe(false);
    expect(canTransition("Qualified", "Lost")).toBe(true);
    expect(allowedNextStages("Prospect")).not.toContain("Prospect");
  });

  it("only allows Won from Meeting onwards; Won is final; Lost reopens as Prospect", () => {
    expect(canTransition("Interested", "Won")).toBe(false);
    expect(canTransition("Meeting", "Won")).toBe(true);
    expect(canTransition("Negotiation", "Won")).toBe(true);
    expect(allowedNextStages("Won")).toEqual([]);
    expect(allowedNextStages("Lost")).toEqual(["Prospect"]);
  });
});

describe("normalisation for dedupe keys", () => {
  it("reduces websites to a bare host", () => {
    expect(hostnameFromUrl("https://www.Example.com/about?x=1")).toBe("example.com");
    expect(hostnameFromUrl("example.co.in")).toBe("example.co.in");
    expect(hostnameFromUrl("localhost")).toBeUndefined();
    expect(hostnameFromUrl("ftp://example.com")).toBeUndefined();
    expect(normalizeWebsite("example.com")).toBe("https://example.com");
    expect(normalizeWebsite("http://example.com")).toBe("http://example.com");
  });

  it("uses the email domain only when it is a company domain", () => {
    expect(companyDomain(undefined, "owner@acme.in")).toBe("acme.in");
    expect(companyDomain(undefined, "owner@gmail.com")).toBeUndefined();
    expect(companyDomain("https://facebook.com/acme", "owner@gmail.com")).toBeUndefined();
    expect(companyDomain("https://acme.in", "x@other.com")).toBe("acme.in");
  });

  it("normalises Indian and international phone numbers", () => {
    expect(normalizePhone("98765 43210")).toBe("+919876543210");
    expect(normalizePhone("098765-43210")).toBe("+919876543210");
    expect(normalizePhone("+91 98765 43210")).toBe("+919876543210");
    expect(normalizePhone("919876543210")).toBe("+919876543210");
    expect(normalizePhone("0044 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("12345")).toBeUndefined();
    expect(normalizeEmail("  A@B.com ")).toBe("a@b.com");
  });
});

describe("CSV", () => {
  it("parses quoted fields, doubled quotes, CRLF and embedded newlines", () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\n"multi\nline",z\n\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
      ["multi\nline", "z"],
    ]);
  });

  it("maps common header aliases and refuses files without a name column", () => {
    const ok = parseLeadImport("Company Name,Work Email,Mobile,Notes\nAcme,a@acme.in,9876543210,hi\n");
    expect(ok.fatalError).toBeUndefined();
    expect(ok.rows[0].values).toEqual({ businessName: "Acme", email: "a@acme.in", phone: "9876543210" });
    expect(ok.unmappedHeaders).toEqual(["Notes"]);
    expect(parseLeadImport("Foo,Bar\n1,2\n").fatalError).toMatch(/No recognisable name column/);
  });

  it("neutralises spreadsheet formulas on export", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["a"], [["b"]])).toBe("a\r\nb\r\n");
  });
});
