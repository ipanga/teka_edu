// Educator desk-review generator. Reads repository content only; never edits content, approves or publishes.
// Run from the repository root:
//   node docs/v2-phase05/educator-review.mjs                 print the coverage report, write nothing
//   node docs/v2-phase05/educator-review.mjs write           write docs/v2-phase05/educator-pack-*.md
//   node docs/v2-phase05/educator-review.mjs write <dir>     also link local files listed in <dir>/manifest.json
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const OUT = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(OUT, "../..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const GRADES = ["PS", "MS", "GS"];
const [mode, mediaRoot] = process.argv.slice(2);

const registry = json("content/v2/foundations/cycle1-objectives.json");
const objectives = new Map(registry.objectives.map((o) => [o.id, o]));
const [head, ...lines] = read("docs/v2-phase04/SEPTEMBER-COVERAGE.tsv").trimEnd().split("\n");
const matrix = lines.map((l) => Object.fromEntries(l.split("\t").map((v, i) => [head.split("\t")[i], v])));
const eligible = read("content/v2/foundations/drc-calendar-2026-27.csv")
  .split("\n").map((l) => l.split(",")).filter((c) => c[0].startsWith("2026-09-") && c[5] === "1").map((c) => c[0]);

const files = [
  ...readdirSync(join(ROOT, "content/v2/pilot")).filter((f) => /^(ps|ms|gs)-.*\.json$/.test(f)).map((f) => `content/v2/pilot/${f}`),
  ...readdirSync(join(ROOT, "content/v2/september")).filter((d) => /^2026-09-\d\d$/.test(d))
    .flatMap((d) => GRADES.map((g) => `content/v2/september/${d}/${g}.json`).filter((p) => existsSync(join(ROOT, p)))),
];
const pilotMedia = json("content/v2/pilot/media-requests.json").requests;
const lessons = files.map((path) => {
  const raw = json(path);
  const fixture = raw.fixture?.lesson ? raw.fixture : raw;
  return {
    path,
    sha256: createHash("sha256").update(read(path)).digest("hex"),
    pilot: path.startsWith("content/v2/pilot/"),
    grade: fixture.grade,
    date: fixture.plannedDate,
    lesson: fixture.lesson,
    media: new Map((raw.media?.requests ?? pilotMedia).map((r) => [`${r.mediaId}@${r.version}`, r])),
  };
}).sort((a, b) => a.date.localeCompare(b.date) || GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade));

const local = new Map();
if (mediaRoot) {
  const ext = { "image/webp": "webp", "image/png": "png", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav" };
  for (const a of JSON.parse(readFileSync(join(mediaRoot, "manifest.json"), "utf8")).assets) {
    const file = resolve(mediaRoot, `${a.sha256}.${ext[a.mime]}`);
    if (existsSync(file)) local.set(`${a.mediaId}@${a.version}`, pathToFileURL(file).href);
  }
}

// Coverage and consistency (mechanical facts only; not an educational judgement).
const issues = [];
const slot = (x) => `${x.date} ${x.grade}`;
const rows = new Map(matrix.map((r) => [`${r.date} ${r.grade}`, r]));
for (const d of eligible) for (const g of GRADES) {
  const n = lessons.filter((l) => slot(l) === `${d} ${g}`).length;
  if (n !== 1) issues.push(`${d} ${g}: ${n} lessons`);
  if (!rows.has(`${d} ${g}`)) issues.push(`${d} ${g}: no matrix row`);
}
for (const l of lessons) {
  const row = rows.get(slot(l));
  if (!eligible.includes(l.date)) issues.push(`${slot(l)}: not an eligible date`);
  if (!row) continue;
  if (row.title !== l.lesson.titleFr) issues.push(`${slot(l)}: title differs from matrix`);
  if (row.objective_ids !== l.lesson.objectiveIds.join(",")) issues.push(`${slot(l)}: objectives differ from matrix`);
  for (const id of l.lesson.objectiveIds) {
    const o = objectives.get(id);
    if (!o) issues.push(`${slot(l)}: unknown objective ${id}`);
    else if (o.grade !== l.grade || o.months.introduce !== "2026-09") issues.push(`${slot(l)}: ${id} wrong grade or month`);
  }
}

const label = (o) => o.labelFr;
function expected(a) {
  const p = a.params;
  switch (a.kind) {
    case "listen_and_choose": return label(p.choices.find((c) => c.key === p.correctKey));
    case "sort_by_group": return p.items.map((i) => `${label(i)} → ${label(p.groups.find((g) => g.key === i.groupKey))}`).join("; ");
    case "compare_quantities": {
      const q = (p.target === "most" ? Math.max : Math.min)(...p.groups.map((g) => g.quantity));
      return `${p.target}: ${label(p.groups.find((g) => g.quantity === q))} (${q})`;
    }
    case "order_sequence": return p.items.map(label).join(" → ");
    case "build_collection": return p.targets.map((t) => `${label(t)}: ${t.count}`).join("; ") + ` (supply ${p.supply})`;
    case "match_equal_sets": return p.groups.filter((g) => g.quantity === p.model.quantity).map((g) => `${label(g)} (${g.quantity})`).join(" or ");
    case "guided_practice": return "none: acknowledged only, never judged";
    default: throw new Error(`unknown kind ${a.kind}`);
  }
}
function offered(a) {
  const p = a.params;
  const one = (o) => `${label(o)}${o.quantity ? ` [${o.quantity}${o.distribution ? `, ${o.distribution}` : ""}]` : ""}`;
  switch (a.kind) {
    case "listen_and_choose": return p.choices.map(one).join(" / ");
    case "sort_by_group": return `groups: ${p.groups.map(one).join(" / ")}; items: ${p.items.map(one).join(" / ")}`;
    case "compare_quantities": return p.groups.map(one).join(" / ");
    case "order_sequence": return `offered as: ${p.startOrder.map((k) => label(p.items.find((i) => i.key === k))).join(" / ")}`;
    case "build_collection": return `token: ${label(p.token)}; places: ${p.targets.map(label).join(" / ")}; numbers shown: ${p.showNumbers}; model: ${p.model?.quantity ?? "none"}`;
    case "match_equal_sets": return `model: ${one(p.model)}; options: ${p.groups.map(one).join(" / ")}`;
    case "guided_practice": return p.steps.map(one).join(" / ");
    default: throw new Error(`unknown kind ${a.kind}`);
  }
}
// Every {mediaId, version} found in the activity, with the path that uses it.
function refs(node, at = "", out = []) {
  if (node && typeof node === "object") {
    if (node.mediaId) out.push([at, `${node.mediaId}@${node.version}`]);
    else for (const [k, v] of Object.entries(node)) refs(v, at ? `${at}.${v?.key ?? k}` : (v?.key ?? k), out);
  }
  return out;
}
function mediaLine(l, [at, key]) {
  const r = l.media.get(key);
  if (!r) issues.push(`${slot(l)}: ${key} has no media request`);
  const name = local.has(key) ? `[${key}](${local.get(key)})` : `${key} (no local file linked)`;
  const text = r?.kind === "illustration" ? `alt: ${r.altFr}${r.contentDetail ? ` | brief: ${r.contentDetail}` : ""}` : `transcript: ${r?.transcriptFr ?? "MISSING"}`;
  return `  - ${at}: ${name}; ${text}`;
}

function activity(l, a, n) {
  const mode = a.kind === "guided_practice" ? "GUIDED (adult-led, no judgement)" : "INDEPENDENT response after demonstration (derived from kind)";
  const media = refs(a);
  return [
    `#### ${n}. \`${a.key}\`: ${a.kind}: ${mode}`,
    `- Objective: ${a.objectiveId}`,
    `- Example / demonstration: ${a.introFr}`,
    `- Prompt: ${a.promptFr}`,
    `- Offered: ${offered(a)}`,
    `- Correct answer: ${expected(a)}`,
    ...(a.params.adultPromptFr ? [`- Adult prompt: ${a.params.adultPromptFr}`] : []),
    `- Help: ${a.helpFr}`,
    `- Positive: ${a.positiveFr}`,
    `- Retry: ${a.retryFr}${a.kind === "guided_practice" ? " (never used for guided practice)" : ""}`,
    "- Media:",
    ...media.map((m) => mediaLine(l, m)),
  ].join("\n");
}

function pack(grade) {
  const mine = lessons.filter((l) => l.grade === grade);
  const out = [`# September 2026 educator review pack: ${grade}`, "", "Generated by educator-review.mjs. Nothing here is approved. Do not edit by hand.", ""];
  const ids = [...new Set(mine.flatMap((l) => l.lesson.objectiveIds))].sort();
  for (const domain of [...new Set(ids.map((i) => i.split(".")[0]))]) {
    out.push(`## Domain ${domain}`, "");
    for (const id of ids.filter((i) => i.startsWith(`${domain}.`))) {
      const o = objectives.get(id);
      out.push(`## ${id}: ${o?.objective}`, "", `Evidence mode ${o?.evidence}. Limit: ${o?.evidenceLimit} Registry status: ${o?.review}.`, "");
      for (const l of mine.filter((x) => x.lesson.objectiveIds.includes(id))) {
        const row = rows.get(slot(l));
        out.push(
          `### ${l.date}: ${l.lesson.titleFr}${l.pilot ? " (pilot)" : ""}`, "",
          `Source: \`${l.path}\` sha256 \`${l.sha256}\``,
          `Intent: ${row?.learning_intent}. Enrichment (matrix): ${row?.enrichment_family}, ${row?.enrichment_mode}, ${row?.enrichment_context}.`,
          `Parent summary: ${l.lesson.parentSummaryFr}`, "",
          ...l.lesson.activities.filter((a) => a.objectiveId === id).flatMap((a, i) => [activity(l, a, i + 1), ""]),
          "Reviewer: [ ] keep  [ ] revise  [ ] reject. Name, date, notes:", "",
        );
      }
    }
  }
  return out.join("\n");
}

const packs = GRADES.map((g) => [g, pack(g)]);
const kinds = (list) => {
  const c = {};
  for (const a of list.flatMap((l) => l.lesson.activities)) c[a.kind] = (c[a.kind] ?? 0) + 1;
  return Object.entries(c).sort().map(([k, v]) => `${k} ${v}`).join(", ");
};
const report = [
  "# September 2026 coverage matrix (generated)", "",
  `Lessons: ${lessons.length}. Eligible dates: ${eligible.length}. Matrix rows: ${matrix.length}. Local media files linked: ${local.size}.`, "",
  "| Date | PS | MS | GS |", "| --- | --- | --- | --- |",
  ...eligible.map((d) => `| ${d} | ${GRADES.map((g) => lessons.filter((l) => slot(l) === `${d} ${g}`).map((l) => `${l.lesson.objectiveIds.join(", ")} (${l.lesson.activities.length})`).join("; ") || "MISSING").join(" | ")} |`),
  "", "| Objective | Evidence | Lessons | Activities |", "| --- | --- | --- | --- |",
  ...registry.objectives.filter((o) => o.months.introduce === "2026-09" && GRADES.includes(o.grade)).map((o) => {
    const ls = lessons.filter((l) => l.lesson.objectiveIds.includes(o.id));
    return `| ${o.id} | ${o.evidence} | ${ls.length} | ${ls.flatMap((l) => l.lesson.activities).filter((a) => a.objectiveId === o.id).length} |`;
  }),
  "", ...GRADES.map((g) => `- ${g} activity kinds: ${kinds(lessons.filter((l) => l.grade === g))}`),
  "", "## Consistency issues", "", ...(issues.length ? [...new Set(issues)].map((i) => `- ${i}`) : ["- none found by these checks"]), "",
].join("\n");

if (mode === "write") {
  for (const [g, text] of packs) writeFileSync(join(OUT, `educator-pack-${g}.md`), text);
  writeFileSync(join(OUT, "educator-coverage.md"), report);
}
console.log(report);
