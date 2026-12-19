// A new ticket's first wrap-up, tool-call markup refusal and doubled dates (2026-12-03, Command Center
// permission prompts on hand writes of STATUS and DECISIONS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendDecision, writeStatus } from "../writer.js";
import { BUILT_MARK, statusEntries, parseFrontmatter } from "../context.js";

const BRIEF = `---
type: brief
project: INC-1 - Printer jam - Pat
status: active
last-updated: 2026-12-01
owner: Justin
---

# Project Brief: INC-1 Printer jam

## Overview
x
`;

function ticket(brief: string | null = BRIEF, flat = false): string {
  const dir = mkdtempSync(join(tmpdir(), "wsmcp-c-"));
  if (brief !== null) {
    if (!flat) mkdirSync(join(dir, "context"));
    writeFileSync(join(dir, flat ? "" : "context", "PROJECT_BRIEF.md"), brief);
  }
  return dir;
}

test("status_write creates a missing STATUS.md from the template, frontmatter from the BRIEF", () => {
  const dir = ticket();
  const r = writeStatus(dir, { date: "2026-12-03", label: "First look", summary: "Jam cleared, waiting on Pat.", nextSteps: ["Ask Pat"] });
  assert.equal(r.created, true);
  assert.equal(r.action, "inserted");
  assert.equal(r.path, join(dir, "context", "STATUS.md"));
  const t = readFileSync(r.path, "utf8");
  const fm = parseFrontmatter(t);
  assert.equal(fm.data.type, "status");
  assert.equal(fm.data.project, "INC-1 - Printer jam - Pat");
  assert.equal(fm.data.status, "active");
  assert.equal(fm.data["last-updated"], "2026-12-03");
  assert.match(fm.body, /^\n# Status: INC-1 Printer jam\n\n## Current State\n\n/);
  assert.ok(t.includes(BUILT_MARK));
  assert.match(t, /\*\*Next:\*\*\n- Ask Pat/);
  assert.equal(t.match(/^---\s*$/gm)!.length, 3, "frontmatter pair plus one rule under Current State");
  assert.equal(statusEntries(fm.body)[0].heading, "2026-12-03, First look");
  // the second call is an ordinary update of the file it made
  const r2 = writeStatus(dir, { date: "2026-12-04", label: "Done", completed: ["Closed"] });
  assert.equal(r2.created, undefined);
  assert.equal(statusEntries(parseFrontmatter(readFileSync(r.path, "utf8")).body).length, 2);
});

test("status_write on a folder with no STATUS still needs a summary, and leaves no file when refused", () => {
  const dir = ticket();
  assert.throws(() => writeStatus(dir, { date: "2026-12-03", label: "S", completed: ["x"] }), /needs a summary/);
  assert.equal(existsSync(join(dir, "context", "STATUS.md")), false);
});

test("a new file with no BRIEF and no vault: context/ folder made, no frontmatter, folder name as title", () => {
  const dir = ticket(null);
  const r = writeStatus(dir, { date: "2026-12-03", label: "S", summary: "Started." });
  assert.equal(r.path, join(dir, "context", "STATUS.md"));
  assert.match(readFileSync(r.path, "utf8"), /^# Status: wsmcp-c-/);
});

test("a flat-root BRIEF puts the new files beside it", () => {
  const dir = ticket(BRIEF, true);
  assert.equal(writeStatus(dir, { date: "2026-12-03", label: "S", summary: "Started." }).path, join(dir, "STATUS.md"));
  assert.equal(appendDecision(dir, { title: "T", date: "2026-12-03", context: "c", decision: "d" }).path, join(dir, "DECISIONS.md"));
});

test("inside an Obsidian vault, a BRIEF-less folder still gets frontmatter", () => {
  const vault = mkdtempSync(join(tmpdir(), "wsmcp-v-"));
  mkdirSync(join(vault, ".obsidian"));
  const dir = join(vault, "tickets", "INC-2 - Thing");
  mkdirSync(dir, { recursive: true });
  const t = readFileSync(writeStatus(dir, { date: "2026-12-03", label: "S", summary: "Started." }).path, "utf8");
  assert.equal(parseFrontmatter(t).data.project, "INC-2 - Thing");
});

test("decision_append creates a missing DECISIONS.md and appends the entry under the intro", () => {
  const dir = ticket();
  const r = appendDecision(dir, { title: "Swap the fuser", date: "2026-12-03", context: "Jams daily.", decision: "Swap it.", alternatives: "Clean it." });
  assert.equal(r.created, true);
  const t = readFileSync(r.path, "utf8");
  assert.equal(parseFrontmatter(t).data.type, "decisions");
  assert.match(t, /# Decisions: INC-1 Printer jam\n\nApproach decisions[^\n]*\n\n---\n\n### Swap the fuser, 2026-12-03\n\n\*\*Context:\*\* Jams daily\.\n\*\*Decision:\*\* Swap it\.\n\*\*Alternatives considered:\*\* Clean it\.\n$/);
  const r2 = appendDecision(dir, { title: "Order a spare", date: "2026-12-04", context: "c", decision: "d" });
  assert.equal(r2.created, undefined);
  assert.match(readFileSync(r.path, "utf8"), /Clean it\.\n\n### Order a spare, 2026-12-04/);
});

test("decision_append drops a 'No decisions recorded yet.' placeholder", () => {
  const dir = ticket();
  writeFileSync(join(dir, "context", "DECISIONS.md"), "# Decisions: X\n\nNo decisions recorded yet.\n");
  appendDecision(dir, { title: "First", date: "2026-12-03", context: "c", decision: "d" });
  assert.doesNotMatch(readFileSync(join(dir, "context", "DECISIONS.md"), "utf8"), /No decisions/);
});

test("tool-call markup inside a field is refused with nothing written", () => {
  const dir = ticket();
  // the 2026-11-30 shape: the next parameter typed inside the previous field's value
  assert.throws(
    () => appendDecision(dir, { title: "T", date: "2026-12-03", context: "c", decision: "d", alternatives: 'leave it.</alternatives>\n<parameter name="implications">Nothing' }),
    /alternatives contains tool-call markup/,
  );
  assert.throws(
    () => appendDecision(dir, { title: "T", date: "2026-12-03", context: 'x</context>\n<invoke name="Edit">', decision: "d" }),
    /context contains tool-call markup/,
  );
  assert.equal(existsSync(join(dir, "context", "DECISIONS.md")), false);
  assert.throws(() => writeStatus(dir, { date: "2026-12-03", label: "S", summary: "ok", nextSteps: ["a</parameter>"] }), /nextSteps contains/);
  assert.equal(existsSync(join(dir, "context", "STATUS.md")), false);
  // ordinary angle brackets and HTML-ish words are fine
  appendDecision(dir, { title: "T", date: "2026-12-03", context: "Use <hostname> in the path; 3 < 4.", decision: "Keep the <context> wording." });
});

test("a lone closing tag at the end of its own field is stripped with a warning", () => {
  const dir = ticket();
  const r = appendDecision(dir, { title: "T", date: "2026-12-03", context: "c", decision: "d", implications: "Nothing else.</implications>" });
  assert.equal(r.action, "appended");
  assert.ok(r.warnings.some((w) => /implications ended with a stray/.test(w)));
  const text = readFileSync(join(dir, "context", "DECISIONS.md"), "utf8");
  assert.match(text, /\*\*Implications:\*\* Nothing else\.\n/);
  assert.doesNotMatch(text, /<\/implications>/);
});

test("a closing tag for a different field is still refused", () => {
  const dir = ticket();
  assert.throws(
    () => appendDecision(dir, { title: "T", date: "2026-12-03", context: "c", decision: "d", alternatives: "x</implications>" }),
    /alternatives contains tool-call markup/,
  );
});

test("a date typed into the title or label is not doubled", () => {
  const dir = ticket();
  const r = appendDecision(dir, { title: "Reinstalled FSP600_829, 2026-12-02", date: "2026-12-02", context: "c", decision: "d" });
  assert.equal(r.heading, "Reinstalled FSP600_829, 2026-12-02");
  assert.doesNotMatch(readFileSync(r.path, "utf8"), /2026-12-02, 2026-12-02/);
  // the title's date is used when no date is sent; a disagreeing date param wins with a warning
  assert.equal(appendDecision(dir, { title: "Moved on (2026-11-30)", context: "c", decision: "d" }).heading, "Moved on, 2026-11-30");
  const w = appendDecision(dir, { title: "Other, 2026-11-01", date: "2026-12-03", context: "c", decision: "d" });
  assert.equal(w.heading, "Other, 2026-12-03");
  assert.match(w.warnings.join(" "), /title carried 2026-11-01/);
  // a date in prose at the end of a title is left alone
  assert.equal(appendDecision(dir, { title: "Cutover moved to 2026-12-10", date: "2026-12-03", context: "c", decision: "d" }).heading, "Cutover moved to 2026-12-10, 2026-12-03");
  const s = writeStatus(dir, { date: "2026-12-03", label: "2026-12-03, Wrap", summary: "x" });
  assert.equal(s.heading, "2026-12-03, Wrap");
});
