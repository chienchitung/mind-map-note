<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">MindMapNote</h1>

<p align="center"><strong>Turn recordings into notes and mind maps.</strong></p>

<p align="center">
  <a href="https://mindmapnote.vercel.app"><b>Open the app</b></a> ·
  <a href="docs/guide.md">User guide</a> ·
  <a href="docs/data.md">Your data</a> ·
  <a href="docs/development.md">Development</a>
</p>

<p align="center"><b>English</b> · <a href="README.zh-TW.md">繁體中文</a></p>

<p align="center">
  <a href="https://github.com/chienchitung/mind-map-note/actions/workflows/check.yml"><img alt="Status of the automatic checks" src="https://github.com/chienchitung/mind-map-note/actions/workflows/check.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="https://mindmapnote.vercel.app"><img src="docs/images/home-en.webp" alt="The home page: from recording to transcript, notes, split view and AI tasks" width="100%"></a>
</p>

Record a class or meeting, and AI writes it up as a note with headings and key points. The same note is also a mind map, and clicking a line of the transcript plays the recording from there. You can write notes from scratch too, and they follow your account to every device.

## Features

- 🎙️ **Recordings to notes**: record in the browser, or import audio and video up to 500 MB each.
- 🗺️ **One note, two views**: headings and lists become a mind map as you type. Edit either one and the other follows. Choose from four layouts: mind map, logic chart, org chart and tree.
- 🔁 **Transcript that plays**: click a time to hear that line again.
- ✨ **AI assistant**: summaries, quizzes and answers from one note or a whole folder. Folder answers link to the notes they came from.
- ✍️ **Rich text or Markdown**: images, math and highlighted code included.
- ✅ **To-dos you can tick**: in the note or on the mind map, which shows how many are done. Action items from a meeting come with checkboxes.
- 📖 **Focus reading**: hide everything but the note with one click.
- ☁️ **Sync**: edits from two devices are merged, and signing in opens the note you last had open.
- 📴 **Works offline**: install it on a phone or computer and keep writing without a connection.
- 🔍 **Search everything**: find any note from a few words with `⌘K`.
- 📤 **Take it with you**: export to Markdown, PDF or JPG, or back up the whole workspace in one file.

The [user guide](docs/guide.md) covers every feature and all keyboard shortcuts.

## Quick start

1. Open [mindmapnote.vercel.app](https://mindmapnote.vercel.app) and sign up with Google or email. Notes and mind maps work right away.
2. To use AI and recordings, add your own keys: the app asks for them the first time you press the microphone. Both have a free allowance.
   - [Gemini](https://aistudio.google.com/apikey) writes notes and answers questions.
   - [Groq](https://console.groq.com/keys) turns recordings into text.
3. Click the microphone, record, and stop. The note is created for you.

MindMapNote is free for now.

## How it looks

### From rambling to readable

A minute of a meeting as it was said, and the note made from it.

<p align="center">
  <img src="docs/images/compare-en.webp" alt="A rambling passage with the filler words crossed out, next to a short list of three to-dos" width="720">
</p>

### Write it as a note

Format with buttons as in a word processor, or switch to Markdown.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/write-en-dark.webp">
    <img src="public/landing/write-en-light.webp" alt="The note editor, with headings, bullet points and to-dos" width="720">
  </picture>
</p>

### Keep the note and map side by side

On a computer, edit the note while following its structure in the map.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/split-en-dark.webp">
    <img src="public/landing/split-en-light.webp" alt="Meeting note and mind map side by side" width="720">
  </picture>
</p>

### See it as a mind map

Headings and lists become branches. Change one side and the other follows.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/map-en-dark.webp">
    <img src="public/landing/map-en-light.webp" alt="A meeting note shown as a mind map" width="720">
  </picture>
</p>

### Listen to any line again

The transcript highlights what is being played and scrolls along.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/voice-en-dark.webp">
    <img src="public/landing/voice-en-light.webp" alt="A transcript with the current line highlighted and a player below" width="720">
  </picture>
</p>

### Ask about what you wrote

Get quizzed before an exam, or list the action items after a meeting. When a task matches a unique line in the transcript, select its timestamp to replay that part of the recording.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/ai-en-dark.webp">
    <img src="public/landing/ai-en-light.webp" alt="The AI assistant beside a note, listing the to-dos still open" width="720">
  </picture>
</p>

### On your phone

Notes open for reading, so a stray tap can't change them; press Edit to write. The mind map is one tap away, laid out as a tree that reads from the top down.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-en-dark.webp">
    <img src="public/landing/phone-en-light.webp" alt="A note open for reading on a phone" width="220">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-map-en-dark.webp">
    <img src="public/landing/phone-map-en-light.webp" alt="The same note as a tree on a phone" width="220">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-ai-en-dark.webp">
    <img src="public/landing/phone-ai-en-light.webp" alt="The AI assistant on a phone" width="220">
  </picture>
</p>

## Your data

Notes are stored in your browser and in your cloud account, where access rules keep other accounts out. They are not separately encrypted. Recordings stay in the browser you recorded with, unless you link your own Google Drive.

AI features send content to Google Gemini and Groq only when you use them. Recordings pass through this project's server on the way to Groq and are deleted once processed. [Read the details](docs/data.md) or the [privacy policy](https://mindmapnote.vercel.app/privacy.html).

## Run it locally

You need Node.js 22 or later.

```bash
git clone https://github.com/chienchitung/mind-map-note.git
cd mind-map-note
npm install
npm run dev
```

Open `http://localhost:3000`. Recordings also need the audio service in `backend/`; the [development guide](docs/development.md) covers that, deployment and tests.

Built with React, TypeScript, Vite, Tailwind CSS, D3, Tiptap, Neon and FastAPI.

## Contributing

Found a bug or have an idea? [Open an issue](https://github.com/chienchitung/mind-map-note/issues). Before sending a pull request, run `npm run typecheck` and `npm test`.

## License

[MIT](LICENSE)
