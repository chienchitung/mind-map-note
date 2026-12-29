# Where your data is kept

English | [繁體中文](data.zh-TW.md)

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

[← Back to the README](../README.md)
