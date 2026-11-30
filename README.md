# Claude Cert Prep

A local study app for the Claude certification exams:

| Code | Exam | Guide used |
|---|---|---|
| CCAR-F | Claude Certified Architect – Foundations | v1.1 (Nov 2026) |
| CCDV-F | Claude Certified Developer – Foundations | v1.1 (effective Dec 7, 2026) |
| CCAR-P | Claude Certified Architect – Professional | v1.1 (effective Dec 7, 2026) |
| CCDV-P | Claude Certified Developer – Professional | v1.0 (Nov 2026) |

What's inside:

- **Exams**: every exam is split into its domains, with the guide's weights. Each domain has its objectives, flashcards and a quiz that explains every option.
- **Timed mocks**: questions drawn from each domain according to its weight, at real exam pace, with flagging, navigation and a full review at the end.
- **Insights**: readiness weighted by domain (target 80%), weakest objectives and recent sessions, plus export and import of your progress.
- **Plan**: enter your exam dates and the app builds a day-by-day study plan for you (rules below).
- **Resources**: study videos from `resources/videos/`.
- **Cheat sheet**: the patterns that decide most questions.

About 250 practice questions. All are original and written in the style of the exam scenarios, except for the sample questions from the official guides, which are labeled **Official sample**. None are live exam items.

## Run it

You need Node.js 18 or newer. There are no dependencies to install.

**Without cloning:**

```bash
npx github:Jose-Guevara44/claude-cert-platform
```

**From a clone** (recommended if you want the videos):

```bash
git clone https://github.com/Jose-Guevara44/claude-cert-platform.git
cd claude-cert-platform
npm start
```

The app opens at <http://127.0.0.1:4321/>. Options:

```bash
npm start -- --port 5000      # another port
npm start -- --no-open        # don't open the browser automatically
npm start -- --host 0.0.0.0   # reachable from other devices on your network
```

### Where progress is stored

Progress is saved in your browser for that address (for example `127.0.0.1:4321`). If you change port or browser, use **Insights → Export progress** and then **Import progress** to move it.

## The study plan

Go to **Plan**, tick the exams you are taking and set their dates. You can also set a start date, time per day (1, 1.5 or 2 hours) and whether to rest on weekends. The plan updates as soon as you change anything.

Rules, applied in order:

1. **Exam day** for each exam.
2. **Final review** the day before each exam. If that day is itself an exam day, you get a light evening review instead.
3. **Rest days** on weekends, if you chose that option.
4. **One full mock** per exam, on the latest free day within the 5 days before its final review. If no day is free, a shorter mock is folded into the final review.
5. **Study days** for the remaining days:
   - Each exam gets a share in proportion to its number of domains, using only days before that exam's date.
   - The share grows when your readiness for that exam is low.
   - Days are filled earliest-exam first.
6. **Inside each exam**, domains go heaviest first:
   - With more days than domains, the heaviest domains get extra deep-practice days.
   - With fewer days, domains are packed by weight. A day with 3 or more domains switches to triage: quiz first, read only where you miss.
7. **Tasks scale with your time**:
   - From 1.5 hours a day, a hands-on exercise is added.
   - At 2 hours a day, you also retry missed questions.
   - Final reviews show your weakest objectives at that moment.

The rules live in `genPlan()` in `public/app.js`.

## Adding videos

1. Put `.mp4` or `.webm` files in `resources/videos/`.
2. Name them `<exam>-d<domain>-<topic>.mp4` so they're tagged automatically, e.g. `ccar-f-d1-agentic-loops.mp4`. Files without an exam prefix appear under **General**.
3. Reload the page. The local server lists the folder on its own.

Optional: add titles, descriptions, external links or "coming soon" placeholders in `resources/manifest.json`:

```json
{
  "videos": [
    { "file": "ccar-f-d1-agentic-loops.mp4", "title": "Agentic loops in 10 minutes", "description": "stop_reason, tool results, anti-patterns." },
    { "file": "ccdv-p-d3-observability.mp4", "title": "Observability for agents" },
    { "url": "https://example.com/talk", "title": "Recorded team session", "cert": "ccar-p", "domain": 5 }
  ]
}
```

A manifest entry whose file isn't in the folder yet shows as **Coming soon**.

**About file size:** GitHub rejects files over 100 MB and warns above 50 MB. For larger videos, use Git LFS (see `.gitattributes`). With LFS, teammates should clone the repo instead of using `npx`, because `npx github:` downloads LFS pointers instead of the videos.

## Editing questions

Questions live in `public/data/<exam>.json`, and exam metadata and weights in `public/data/certs.json`. Each quiz item looks like this:

```json
{
  "t": "Topic name, exactly as listed in the domain's topics",
  "s": "Optional scenario label",
  "q": "Question stem (`code` is rendered inline)",
  "c": "Optional code / config / trace snippet",
  "o": ["Option A", "Option B", "Option C", "Option D"],
  "a": [1],
  "x": "Why the answer is right and why each other option fails"
}
```

Use `"a": [0, 2]` for "choose 2" items. Run `npm run check` to validate the packs before committing.

Guidelines for new questions:

- Keep options of similar length.
- Vary the position of the correct answer.
- Explain every distractor.

**Do not add real exam questions.** The exams are under a confidentiality agreement. Write from the public exam guides and your own experience.
