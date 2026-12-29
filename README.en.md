<div align="center">

<img src="public/favicon.svg" width="64" height="64" alt="MindMapNote logo" />

# MindMapNote

[繁體中文](README.md) | English

**Turn recordings into notes and mind maps.**

Record a class or meeting and AI writes it up as a note with headings and key points. Read it as a note or see it as a mind map, and click the transcript to hear any part again. You can also write notes from scratch. Sign in with Google or email and your notes follow your account to every device.

**[Start here: mindmapnote.vercel.app](https://mindmapnote.vercel.app)**

Free for now. Turning recordings into notes needs your own Gemini and Groq keys, and both have a free allowance.

<img src="public/landing/map-en-light.webp" alt="The mind map of a lecture note" width="100%" />

<img src="public/landing/write-en-light.webp" alt="The same note, with headings and bullet points" width="49%" /> <img src="public/landing/voice-en-light.webp" alt="The transcript, with the line being played highlighted" width="49%" />

</div>

## Features

- **Voice notes** — Record with your microphone, or import audio or video files (up to 500 MB each). The backend (`backend/`) processes the audio and Groq transcribes it, then Gemini writes it up as a structured note. If you already have a transcript (txt, md, srt, vtt, or pasted text), you can make a note from it with only a Gemini key. You apply for the keys yourself, and both have a free allowance. Several files at once are queued, one note per file. If a usage limit is reached, it waits and carries on without redoing finished parts. A note made from a recording can switch between note and transcript and play the audio; the transcript highlights the line being played and scrolls along. On a phone, the microphone in the top bar starts recording with one tap, and file import is in the "⋯" menu. The panel can be minimised: the note is created in the background and you are told when it is ready. The original recording and transcript are kept in your browser (IndexedDB) so you can check them later. The "Recordings" tab shows how much space they use and lets you clear them at any time; deleting one on one device deletes it on your others too.
- **Markdown is the mind map** — Write with headings (`#`) and lists (`-`) and the mind map updates as you type, in three layouts: mind map, logic chart and org chart.
- **Edit from either side** — Change the text in the editor, or double-click a node on the map to rename it. Both stay in sync.
- **Files and outline** — One sidebar with tabs: browse all your notes, or browse the current note by its headings and jump to any line. Works in every view.
- **Made for phones too** — The top bar is a single row that hides as you scroll down. Formatting buttons appear above the keyboard while you type, and everything else is in the "⋯" menu.
- **Search everything** — Search across all notes, grouped by date with matching excerpts, and jump straight there (`⌘K`).
- **Images** — Paste or drag images into notes and mind map nodes.
- **Export** — Export a note as `.md` or PDF, or a whole folder at once. Mind maps export as high-resolution `.jpg`.
- **Undo and redo** — Full editing history, `⌘Z` / `⌘⇧Z`.
- **Dark mode and languages** — Follows your device's appearance and language by default. Both can be fixed in settings.
- **AI Study Partner (optional)** — Uses Google Gemini to summarise, quiz you on and answer questions about the current note or a whole folder. Answers about a folder say which note they came from, and clicking opens it. It runs on your own Gemini key, and you never have to use it.
- **Sign-in and sync** — Visitors see an introduction page first; using the app requires signing in (Google or email, with password reset by emailed code). Notes are backed up to the cloud and synced to your other devices automatically, and signing in opens the note you last had open. Signing out clears the notes from that device. Edits made on two devices at once are merged; if both changed the same note, both versions are kept. The cloud also keeps the 30 most recent earlier backups, and you can delete your account and all its cloud data from the app at any time.
- **Backup and restore** — Export the whole workspace (all notes, folders and images) as one JSON file from "Account & backup", and import it again whenever you need to.
- **Installable, works offline** — Add it to your phone's home screen or your desktop as an app. You can keep editing notes with no connection.

## Where your data is kept

| | This browser | Cloud database |
| --- | --- | --- |
| Notes, folders, images | ✓ | ✓ |
| Voice note transcripts | ✓ | ✓ |
| Gemini and Groq keys | ✓ | ✓ (encrypted) |
| Appearance (automatic, light, dark) | ✓ | ✓ |
| Which note was open last | ✓ | ✓ |
| Voice note recordings | ✓ | — (can be backed up to your own Google Drive) |
| Version history of each note | ✓ | — |

Signing out clears everything from this browser, and signing in again brings it back from the cloud. Version history, and recordings not backed up to Google Drive, cannot be recovered; you are warned before signing out if there are any such recordings. Signing out or deleting your account only clears the device you do it on. Data on other devices stays until you sign out there.

The cloud database ([Neon](https://neon.tech/)) has access rules that let each account read and write only its own data. Keys are encrypted by the site's server before they are stored (`api/settings.ts`), so they cannot be recovered from the database alone. The encryption secret exists only in Vercel, so someone who also runs the site's server could still technically decrypt them. Notes are **not** separately encrypted: whoever administers the database can technically read them.

Backing up recordings is optional. Once linked, your browser uploads them directly to your own Google Drive, using only the `drive.file` permission (access to files this app created, nothing else). Without it, recordings exist only in your browser.

The AI features also send data to the services below. If you don't use them, nothing is sent.

- **AI Study Partner**: the current note (or every note in the folder, when you ask about a folder) and your question go directly from your browser to Google Gemini.
- **Voice notes**: the audio and your Groq key go to this project's backend, which passes them to Groq for transcription and deletes them when done. Your browser then sends the transcript to Google Gemini to be written up.

The site uses Vercel Analytics to count page views.

## Built with

[React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Vite](https://vite.dev/) · [Tailwind CSS](https://tailwindcss.com/) · [D3.js](https://d3js.org/) (mind map layout and interaction) · [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify) (Markdown preview) · [@google/genai](https://ai.google.dev/) (AI Study Partner, writing voice notes) · [Groq](https://groq.com/) (transcription) · [Tiptap](https://tiptap.dev/) (rich text editing) · [Neon](https://neon.tech/) (sign-in, cloud database) · [FastAPI](https://fastapi.tiangolo.com/) (audio backend) · [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (installing, offline use)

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

### Other commands

```bash
npm run build    # Build for production
npm run preview  # Preview the production build
npm run typecheck  # Check types
npm run screenshots  # Retake the introduction page's pictures (public/landing) after changing the interface
npm test         # Run the tests (first time: npx playwright install chromium)
```

The tests use a simulated cloud and never connect to the real database. Every push to GitHub runs the type check, frontend tests, backend tests and database rule checks (`.github/workflows/check.yml`).

The cloud database's structure and how to rebuild it are described in [`database/README.md`](database/README.md) (in Chinese).

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Switch between edit, preview and mind map | `⌘1` / `⌘2` / `⌘3` |
| Search notes | `⌘K` |
| Find and replace in the current note | `⌘⌥F` (Windows: `Ctrl+H`) |
| Undo / redo | `⌘Z` / `⌘⇧Z` |
| Mind map: move between nodes | `↑` `↓` `←` `→` |
| Mind map: edit the selected node | `Enter` |
| Mind map: expand or collapse a node | `Space` |
| Mind map: zoom | `⌘+` / `⌘-` / `⌘0` |

Press `?` in the app at any time to see all shortcuts.

## License

Released under the [MIT License](LICENSE).
