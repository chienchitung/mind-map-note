# Development

English | [繁體中文](development.zh-TW.md)

## Getting started

**Requires:** Node.js 22 or later

```bash
# 1. Install dependencies
npm install

# 2. Start the development server
npm run dev
```

Open it in your browser and sign in. To use the AI Study Partner, open settings and paste in your own [Gemini API key](https://aistudio.google.com/apikey). The key is never bundled into the code; it is saved to your account, so you don't have to enter it again on another device. This step is optional and doesn't affect the editor, mind map or files.

Voice notes from recordings also need a [Groq API key](https://console.groq.com/keys), entered in the same place and stored the same way. Click the microphone in the top bar to start recording. When you stop, the recording is uploaded, transcribed and turned into a new note. You can also upload audio or **video** files up to 500 MB (the backend extracts the audio from video, so there is no need to convert it first). While recording, you can also capture the sound of a shared tab, such as a video call, and keep its picture: each slide that appeared is placed in the matching part of the note by time, and any the AI didn't place are collected at the end under "Other slides". Imported videos work the same way, and slides are recognised entirely in the browser. Once a recording is done, or if transcription fails, you can download the original file.

Voice notes need the audio service in `backend/` running as well (it normalises and splits the audio and calls Groq). For local development, run it in another terminal:

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

The frontend runs at `http://localhost:3000` and looks for the backend at `http://localhost:8000`. If yours is elsewhere, copy `.env.example` to `.env` and change `VITE_BACKEND_URL`. In production, the backend can be deployed to [Render](https://render.com/) (see `render.yaml` in the project root). Set `VITE_BACKEND_URL` on the frontend to the deployed backend's URL, and `ALLOWED_ORIGINS` on the backend to the frontend's full URL (for example `https://mindmapnote.vercel.app`).

Backing up recordings to Google Drive needs a Google OAuth client ID (`VITE_GOOGLE_CLIENT_ID`, which is not a secret): enable the Google Drive API in Google Cloud, add the `drive.file` scope to the OAuth consent screen, and add the site's URL to "Authorized JavaScript origins". To let people link their Drive just once, also set that client's secret as the Vercel environment variable `GOOGLE_CLIENT_SECRET` (in Vercel only) and publish the consent screen to production, since authorizations expire after 7 days in testing. Without it, people have to authorize again every hour. The same secret is used to encrypt AI keys: without it, keys stay on the person's device and are not saved to the account. If you replace it, stored keys are saved again from a device that still has them, and Google Drive has to be linked again.

## Other commands

```bash
npm run build    # Build for production
npm run preview  # Preview the production build
npm run typecheck  # Check types
npm run screenshots  # Retake the introduction page's pictures (public/landing) and the README's (docs/images) after changing the interface
npm test         # Run the tests (first time: npx playwright install chromium)
```

The tests use a simulated cloud and never connect to the real database. Every push to GitHub runs the type check, frontend tests, backend tests and database rule checks (`.github/workflows/check.yml`).

The cloud database's structure and how to rebuild it are described in [`database/README.md`](../database/README.md) (in Chinese).

## Built with

[React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Vite](https://vite.dev/) · [Tailwind CSS](https://tailwindcss.com/) · [D3.js](https://d3js.org/) (mind map layout and interaction) · [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify) (Markdown preview) · [@google/genai](https://ai.google.dev/) (AI Study Partner, writing voice notes) · [Groq](https://groq.com/) (transcription) · [Tiptap](https://tiptap.dev/) (rich text editing) · [Neon](https://neon.tech/) (sign-in, cloud database) · [FastAPI](https://fastapi.tiangolo.com/) (audio backend) · [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (installing, offline use)

[← Back to the README](../README.md)
