# User guide

English | [繁體中文](guide.zh-TW.md)

## Features

- **Voice notes** — Record with your microphone, or import audio or video files (up to 500 MB each). The backend (`backend/`) processes the audio and Groq transcribes it, then Gemini writes it up as a structured note. If you already have a transcript (txt, md, srt, vtt, or pasted text), you can make a note from it with only a Gemini key. You apply for the keys yourself, and both have a free allowance. Several files at once are queued, one note per file. If a usage limit is reached, it waits and carries on without redoing finished parts. A note made from a recording can switch between note and transcript and play the audio; the transcript highlights the line being played and scrolls along. On a phone, the microphone in the top bar starts recording with one tap, and file import is in the "⋯" menu. The panel can be minimised: the note is created in the background and you are told when it is ready. The original recording and transcript are kept in your browser (IndexedDB) so you can check them later. The "Recordings" tab shows how much space they use and lets you clear them at any time; deleting one on one device deletes it on your others too.
- **Markdown is the mind map** — Write with headings (`#`) and lists (`-`) and the mind map updates as you type, in four layouts: mind map, logic chart, org chart and tree. Phones start with the tree, which reads from the top down; phones and computers each remember your choice.
- **Edit from either side** — Change the text in the editor, or double-click a node on the map to rename it. Both stay in sync.
- **To-do lists** — press the checkbox in the toolbar, or start a bullet with `[ ]`. Tick items in the note or on the mind map, also while reading on a phone; the map shows how many are done next to what they are listed under. Action items from a recorded meeting come with a checkbox too.
- **Focus reading** — puts the sidebar, toolbar and menus away and leaves only the note, a little larger. On a computer press the corner-frame button at the top or `⌘4`, and `Esc` to leave; on a phone it is in the ⋯ menu. The note can't be changed by accident there, only to-dos ticked.
- **Files and outline** — One sidebar with tabs: browse all your notes, or browse the current note by its headings and jump to any line. Works in every view.
- **Made for phones too** — The top bar is a single row that hides as you scroll down. Switch between the note and its mind map right below it. Notes open for reading, so a stray tap can't change them; press Edit to write and Done when you're finished. The back button closes whatever is open first.
- **Search everything** — Search across all notes, grouped by date with matching excerpts, and jump straight there (`⌘K`).
- **Images** — Paste or drag images into notes and mind map nodes.
- **Export** — Export a note as `.md` or PDF, or a whole folder at once. Mind maps export as high-resolution `.jpg`.
- **Undo and redo** — Full editing history, `⌘Z` / `⌘⇧Z`.
- **Dark mode and languages** — Follows your device's appearance and language by default. Both can be fixed in settings.
- **AI Study Partner (optional)** — Uses Google Gemini to summarise, quiz you on and answer questions about the current note or a whole folder. Answers about a folder say which note they came from, and clicking opens it. It runs on your own Gemini key, and you never have to use it.
- **Sign-in and sync** — Visitors see an introduction page first; using the app requires signing in (Google or email, with password reset by emailed code). Notes are backed up to the cloud and synced to your other devices automatically, and signing in opens the note you last had open. Signing out clears the notes from that device. Edits made on two devices at once are merged; if both changed the same note, both versions are kept. The cloud also keeps the 30 most recent earlier backups, and you can delete your account and all its cloud data from the app at any time.
- **Backup and restore** — Export the whole workspace (all notes, folders and images) as one JSON file from "Account & backup", and import it again whenever you need to.
- **Installable, works offline** — Add it to your phone's home screen or your desktop as an app. You can keep editing notes with no connection.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Switch between edit, side-by-side preview (Markdown editing only) and mind map | `⌘1` / `⌘2` / `⌘3` |
| Search notes | `⌘K` |
| Find and replace in the current note | `⌘⌥F` (Windows: `Ctrl+H`) |
| Undo / redo | `⌘Z` / `⌘⇧Z` |
| Mind map: move between nodes | `↑` `↓` `←` `→` |
| Mind map: edit the selected node | `Enter` |
| Mind map: expand or collapse a node | `Space` |
| Mind map: zoom | `⌘+` / `⌘-` / `⌘0` |

Press `?` in the app at any time to see all shortcuts.

[← Back to the README](../README.md)
