# 🎓 Little Learners Report — Pre-K3 IB Analyzer

AI-powered web app to analyze IB Pre-K3 progress reports.
Generates beautiful infographic reports with PDF export.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Set up environment
cp .env.example .env
# Edit .env and add your ANTHROPIC_API_KEY

# 3. Run
npm start
# Open http://localhost:3000
```

## Deploy on Render (Free)

1. Push this folder to GitHub
2. Go to render.com → New Web Service → Connect repo
3. Build: `npm install` | Start: `npm start`
4. Add Environment Variables (ANTHROPIC_API_KEY, PIN_LIST, MAX_USES_PER_PIN, ADMIN_KEY)
5. Deploy → share the URL with parents!

## Check PIN Usage

```
GET https://your-app.onrender.com/api/admin/pins
Header: x-admin-key: [your ADMIN_KEY]
```
