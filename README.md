# Mwalimu Hub

Mobile-first web workspace for Kenyan Competency-Based Curriculum (CBC) schools, built with React, TypeScript, Vite, Tailwind CSS, and Supabase.

## Features

- **Learners (`/learn`)**: Daily timetable overview, published CBC results (EE1–BE2 levels and 1–8 points), timed assignments & quizzes, filtered resource library, teacher messaging, and account password management.
- **Teachers (`/teach`)**: Assigned grade/subject overview, learner rosters, debounced autosave marks entry, merit lists & CBC analysis with print views, assignments & quizzes, term calendar, timetable, resource lab, and schemes of work generator/editor.
- **Head Teachers (Admin)**: Exam lifecycle management, staff accounts & password reset requests, school profile & report settings, and full school-wide oversight.

## Prerequisites

- Node.js 20+ and npm
- Access to the configured Supabase project (`https://ljibrxmcxmnlpxvcwoxv.supabase.co`) and its public **anon** key

## Environment Variables

Copy `.env.example` to `.env` in the project root and provide the two client variables:

```env
VITE_SUPABASE_URL="https://ljibrxmcxmnlpxvcwoxv.supabase.co"
VITE_SUPABASE_ANON_KEY="<YOUR_SUPABASE_ANON_KEY>"
```

- `VITE_SUPABASE_URL`: Existing Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: Public Supabase anonymous/publishable key.

> Never place a Supabase `service_role` key or any private secret in `.env` or client code.

## Setup & Local Development

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env` from `.env.example` and set `VITE_SUPABASE_ANON_KEY`:

   ```bash
   cp .env.example .env
   ```

3. Start the development server on port 3000:

   ```bash
   npm run dev
   ```

4. Run TypeScript checks and build for production:

   ```bash
   npm run lint
   npm run build
   ```

## Deployment

Build the static bundle with `npm run build` (output directory: `dist/`).

Because Mwalimu Hub uses client-side routing (`react-router`), `wrangler.jsonc` configures Cloudflare Workers Static Assets with `"not_found_handling": "single-page-application"`.

This ensures deep links such as `/teach/marks` or `/learn/results` serve `index.html` cleanly without redirect loops during `wrangler deploy`.
