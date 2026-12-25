// The emails sent for an account: a code to confirm the address on sign-up,
// and one to reset a forgotten password. Neon doesn't say which language
// the person uses, so each has Chinese first and English below.
//
// Mail apps ignore stylesheets and SVG: hence tables, inline styles and a
// PNG logo.
const SITE = 'https://mindmapnote.vercel.app';

export type EmailKind = 'email-verification' | 'forget-password';

const COPY = {
    'email-verification': {
        subject: '你的註冊驗證碼',
        title: '歡迎使用 MindMapNote',
        body: '請在 App 裡輸入下面的驗證碼，完成註冊。',
        ignore: '如果你沒有註冊 MindMapNote，請忽略這封信，帳號不會啟用。',
        en: 'Welcome to MindMapNote. Enter this code in the app to finish signing up. It works for 5 minutes. If you didn’t sign up, ignore this email.',
    },
    'forget-password': {
        subject: '你的重設密碼驗證碼',
        title: '重設密碼',
        body: '請在 App 裡輸入下面的驗證碼，並設定新密碼。',
        ignore: '如果你沒有要重設密碼，請忽略這封信，原本的密碼不會改變。',
        en: 'Enter this code in the app to set a new password. It works for 5 minutes. If you didn’t ask for this, ignore this email; your password stays the same.',
    },
} as const;

const EXPIRY = '驗證碼 5 分鐘內有效。請不要把驗證碼告訴任何人，我們也不會向你索取。';

export const renderEmail = (kind: EmailKind, code: string): { subject: string; html: string; text: string } => {
    if (!/^\d{4,8}$/.test(code)) throw new Error('Unexpected code format');
    const copy = COPY[kind];
    const font = "font-family:-apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC','Microsoft JhengHei','Segoe UI',Arial,sans-serif;";
    const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${copy.subject}</title>
<style>
@media (prefers-color-scheme: dark) {
  .page { background:#000000 !important; }
  .card { background:#1c1c1e !important; border-color:#3a3a3c !important; }
  .main { color:#f5f5f7 !important; }
  .soft { color:#a1a1a6 !important; }
  .code { background:#2c2c2e !important; color:#f5f5f7 !important; }
  .rule { border-color:#3a3a3c !important; }
}
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#f5f5f7;">
<div style="display:none;max-height:0;overflow:hidden;">${copy.body}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e5e5ea;border-radius:18px;">
<tr><td style="padding:32px 28px;${font}">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${SITE}/pwa-192.png" width="36" height="36" alt="" style="display:block;border-radius:9px;"></td>
<td class="main" style="padding-left:10px;font-size:17px;font-weight:600;color:#1d1d1f;${font}">MindMap<span style="color:#0a84ff;">Note</span></td>
</tr></table>
<h1 class="main" style="margin:28px 0 8px;font-size:22px;line-height:1.35;font-weight:600;color:#1d1d1f;">${copy.title}</h1>
<p class="main" style="margin:0 0 20px;font-size:15px;line-height:1.7;color:#1d1d1f;">${copy.body}</p>
<div class="code" style="padding:18px 8px;border-radius:12px;background:#f2f2f7;color:#1d1d1f;text-align:center;font-family:Menlo,Consolas,monospace;font-size:32px;line-height:1.2;font-weight:700;letter-spacing:8px;text-indent:8px;">${code}</div>
<p class="soft" style="margin:16px 0 0;font-size:13px;line-height:1.7;color:#6e6e73;">${EXPIRY}<br>${copy.ignore}</p>
<p class="soft rule" lang="en" style="margin:24px 0 0;padding-top:20px;border-top:1px solid #e5e5ea;font-size:13px;line-height:1.6;color:#6e6e73;">${copy.en}</p>
</td></tr>
</table>
<p class="soft" style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#6e6e73;${font}"><a href="${SITE}" class="soft" style="color:#6e6e73;">MindMapNote</a> · <a href="${SITE}/privacy.html" class="soft" style="color:#6e6e73;">隱私權政策</a></p>
</td></tr>
</table>
</body>
</html>`;
    const text = `${copy.title}\n\n${copy.body}\n\n${code}\n\n${EXPIRY}\n${copy.ignore}\n\n---\n${copy.en}\n\nMindMapNote ${SITE}\n`;
    return { subject: `${code} 是${copy.subject}`, html, text };
};
