import express from 'express';
import multer from 'multer';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const PIN_LIST = (process.env.PIN_LIST || 'STAR01,STAR02,STAR03').split(',').map(p => p.trim().toUpperCase());
const MAX_USES = parseInt(process.env.MAX_USES_PER_PIN || '10');
const pinUsage = {};
PIN_LIST.forEach(p => { pinUsage[p] = 0; });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg','image/png','image/webp','application/pdf'];
    ok.includes(file.mimetype) ? cb(null, true) : cb(new Error('Only JPG, PNG, WEBP, PDF'));
  }
});

app.post('/api/verify-pin', (req, res) => {
  const pin = (req.body.pin || '').trim().toUpperCase();
  if (!PIN_LIST.includes(pin)) return res.json({ ok: false, message: 'PIN is incorrect. Please try again.' });
  if (pinUsage[pin] >= MAX_USES) return res.json({ ok: false, message: `This PIN has reached its limit of ${MAX_USES} uses.` });
  res.json({ ok: true, remaining: MAX_USES - pinUsage[pin] });
});

function buildPrompt(mode) {
  const domains = `
Assess across 6 domains for Pre-K3 IB:
1. Personal, Social & Emotional Development
2. Communication, Language & Early Literacy
3. Mathematical Thinking
4. Physical Development (gross + fine motor)
5. Inquiry & Cognitive Development
6. Creative Expression
Scale: Thriving | On Track | Emerging | Needs Attention
IB Learner Profile (10): Inquirer · Knowledgeable · Thinker · Communicator · Principled · Open-minded · Caring · Risk-taker · Balanced · Reflective`;

  const design = `
DESIGN: Single HTML file, all CSS+JS embedded. Chart.js from https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js
Warm pastel colors (purples, teals, corals). Rounded cards. Mobile-friendly. Print-ready A4.
"Save as PDF" button calling window.print(). No numerical % scores. No diagnosis. Tone: celebratory, never alarming.`;

  if (mode === 'single') return `You are an expert IB early childhood development specialist and visual report designer.
CONTEXT: IB World School · Pre-K3 · Age 3.5–4.5 · Play-based inquiry pedagogy
${domains}
TASK: Analyze the attached Pre-K3 report. Generate a complete HTML infographic with:
1. Profile Card — child name placeholder, overall impression (2 sentences)
2. Radar Chart — 6 domains vs benchmark (Chart.js hexagonal)
3. Domain Cards ×6 — status badge, progress bar, teacher observation, IB connection, 1 home activity
4. IB Learner Profile Snapshot — 10 attributes, highlight active with evidence
5. Celebration Highlights — top 3 strengths
6. Growth Opportunities — home activities, teacher conference questions, specialist threshold
7. Parent Summary — warm, encouraging paragraph
${design}`;

  return `You are an expert IB early childhood development specialist and visual report designer.
CONTEXT: IB World School · Pre-K3 · TWO reports: Semester 1 (first file) + Semester 2 (second file)
${domains}
TASK: Analyze BOTH reports. Generate 3-part HTML document:

PART A — SEMESTER 1 (soft blue palette):
Profile Card · Radar Chart · 6 Domain Cards · IB Snapshot · Celebrations · Growth Opportunities

PART B — SEMESTER 2 (soft teal palette):
Same structure. Note teacher language changes showing growth.

PART C — FULL YEAR COMPARISON (soft rose palette):
- Overlay radar (Sem1 dashed / Sem2 solid / Benchmark dotted)
- Growth Delta Table: Domain | Sem1 | Sem2 | Trend ↑↔↓ | Key Change
- IB Profile Evolution — new/deepened attributes
- Top 5 Year Highlights
- Pre-K4 Readiness: academic · social-emotional · physical · IB disposition
- Parent Summary — full year, warm encouragement

Navigation: [Part A] [Part B] [Part C] at top. Each Part: page-break-before for PDF.
${design}`;
}

app.post('/api/analyze', upload.fields([
  { name: 'sem1', maxCount: 1 },
  { name: 'sem2', maxCount: 1 }
]), async (req, res) => {
  try {
    if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'API key not configured.' });

    const pin = (req.body.pin || '').trim().toUpperCase();
    if (!PIN_LIST.includes(pin)) return res.status(401).json({ error: 'Invalid PIN.' });
    if (pinUsage[pin] >= MAX_USES) return res.status(403).json({ error: `PIN has reached its ${MAX_USES}-use limit.` });

    const sem1 = req.files?.['sem1']?.[0];
    const sem2 = req.files?.['sem2']?.[0];
    if (!sem1) return res.status(400).json({ error: 'Please upload at least one report.' });

    pinUsage[pin]++;

    const toBlock = (buf, mime, label) => mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') }, title: label }
      : { type: 'image', source: { type: 'base64', media_type: mime, data: buf.toString('base64') } };

    const mode = sem2 ? 'dual' : 'single';
    const content = mode === 'dual'
      ? [{ type:'text', text:'Semester 1 report:' }, toBlock(sem1.buffer, sem1.mimetype, 'Sem1'),
         { type:'text', text:'Semester 2 report:' }, toBlock(sem2.buffer, sem2.mimetype, 'Sem2'),
         { type:'text', text:'Generate the complete 3-part HTML infographic.' }]
      : [{ type:'text', text:'Pre-K3 progress report:' }, toBlock(sem1.buffer, sem1.mimetype, 'Report'),
         { type:'text', text:'Generate the complete HTML infographic.' }];

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`data: ${JSON.stringify({ type:'info', remaining: MAX_USES - pinUsage[pin] })}\n\n`);

    const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5',
        max_tokens: 16000,
        system: buildPrompt(mode),
        messages: [{ role: 'user', content }],
        stream: true
      })
    });

    if (!apiRes.ok) {
      const err = await apiRes.json();
      pinUsage[pin]--;
      res.write(`data: ${JSON.stringify({ type:'error', message: err.error?.message || 'API error' })}\n\n`);
      return res.end();
    }

    const reader = apiRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        try {
          const ev = JSON.parse(line.slice(6));
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta')
            res.write(`data: ${JSON.stringify({ type:'text', content: ev.delta.text })}\n\n`);
          if (ev.type === 'message_stop')
            res.write(`data: ${JSON.stringify({ type:'done' })}\n\n`);
        } catch {}
      }
    }
    res.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: err.message });
    else { res.write(`data: ${JSON.stringify({ type:'error', message: err.message })}\n\n`); res.end(); }
  }
});

app.get('/api/admin/pins', (req, res) => {
  if (req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return res.status(401).json({ error: 'Unauthorized' });
  res.json({
    stats: PIN_LIST.map(p => ({ pin: p, used: pinUsage[p], remaining: MAX_USES - pinUsage[p], status: pinUsage[p] >= MAX_USES ? 'exhausted' : 'active' })),
    maxPerPin: MAX_USES,
    total_uses: Object.values(pinUsage).reduce((a,b) => a+b, 0)
  });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.listen(PORT, () => console.log(`🎓 Pre-K3 Analyzer → http://localhost:${PORT}`));
