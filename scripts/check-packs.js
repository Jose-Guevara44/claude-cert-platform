#!/usr/bin/env node
/* Validates the question packs: topics exist, 4 options, answers in range, no duplicate stems.
   Run with: npm run check */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'public', 'data');
const reg = JSON.parse(fs.readFileSync(path.join(dir, 'certs.json'), 'utf8'));
let problems = 0, total = 0;
for (const c of reg.certs) {
  const pack = JSON.parse(fs.readFileSync(path.join(dir, c.id + '.json'), 'utf8'));
  const sum = c.domains.reduce((s, d) => s + d.weight, 0);
  if (sum !== 100) { console.log(`${c.id}: domain weights add up to ${sum}, not 100`); problems++; }
  const stems = new Set();
  for (const d of pack.domains) {
    if (!c.domains.some(m => m.num === d.num)) { console.log(`${c.id} D${d.num}: domain missing from certs.json`); problems++; }
    const topics = new Set(d.topics.map(t => t.name));
    d.quiz.forEach((q, i) => {
      total++;
      const where = `${c.id} D${d.num} quiz #${i + 1}`;
      if (!topics.has(q.t)) { console.log(`${where}: unknown topic "${q.t}"`); problems++; }
      if (!Array.isArray(q.o) || q.o.length !== 4) { console.log(`${where}: needs exactly 4 options`); problems++; }
      if (!Array.isArray(q.a) || !q.a.length || q.a.some(a => a < 0 || a >= q.o.length)) { console.log(`${where}: bad answer index`); problems++; }
      if (!q.x) { console.log(`${where}: missing explanation`); problems++; }
      if (stems.has(q.q)) { console.log(`${where}: duplicate question text`); problems++; }
      stems.add(q.q);
    });
    d.flashcards.forEach((f, i) => { if (!topics.has(f.t)) { console.log(`${c.id} D${d.num} flashcard #${i + 1}: unknown topic "${f.t}"`); problems++; } });
  }
}
console.log(problems ? `${problems} problem(s) in ${total} questions.` : `All ${total} questions look valid.`);
process.exit(problems ? 1 : 0);
