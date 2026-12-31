// Scores every transcript line against every question with the ranking model the app uses (web/js/ranker.js), and writes
// one file for ask_fit.py (through ask_features.mjs) and ask_eval.mjs --ranks. Needs: npm i --no-save @huggingface/transformers
// Usage: node ask_ranks.mjs OUT.json [ask_sets/FILE.json …]      no files: the sample meetings + the three development sets
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AutoModelForSequenceClassification, AutoTokenizer } from "@huggingface/transformers";
import { RANK_MODEL } from "../../web/js/ranker.js";
import { sampleSets } from "./ask_eval.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), [out, ...files] = process.argv.slice(2);
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8")).meetings.map((m) => ({ name: m.id, group: path.basename(f, ".json"), segments: m.segments, questions: m.questions }));
const sets = files.length ? files.flatMap(read) : [...sampleSets().map((m) => ({ ...m, group: "samples" })), ...["dev-1", "dev-2", "dev-3"].flatMap((n) => read(path.join(here, "ask_sets", `${n}.json`)))];
const options = { revision: RANK_MODEL.revision, dtype: "q8" };
const tokenizer = await AutoTokenizer.from_pretrained(RANK_MODEL.repo, options), model = await AutoModelForSequenceClassification.from_pretrained(RANK_MODEL.repo, options);
const score = async (q, lines) => [...(await model(tokenizer(lines.map(() => q), { text_pair: lines, padding: true, truncation: true }))).logits.data];
for (const m of sets) {
  m.scores = [];
  for (const q of m.questions) {
    const lines = m.segments.slice(0, (q.until ?? Infinity) + 1).map((s) => s.text);
    m.scores.push({ alone: await score(q.q, lines), prev: await score(q.q, lines.map((x, i) => (i ? `${lines[i - 1]} ` : "") + x)) });
  }
}
fs.writeFileSync(out, JSON.stringify(sets));
