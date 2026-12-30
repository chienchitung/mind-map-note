// What the notes on the home page's pictures say.
export interface Sample {
  locale: string;
  folders: Record<string, string[]>;
  name: string;
  note: string;
  transcript: string;
  question: string;
  answer: string;
}

export const samples: Record<'zh' | 'en', Sample> = {
  zh: {
    locale: 'zh-TW',
    folders: { 會議: ['週一產品會議', '客戶訪談整理', '年度計畫討論'], 課程筆記: ['面試怎麼準備', '統計學期中整理'], 讀書心得: ['原子習慣', '快思慢想'] },
    name: '週一產品會議',
    note: `# 週一產品會議

## 這週決定的事

- 新版首頁**週五上線**
- 先上手機版，電腦版下週再上

## 待辦事項

- [x] 完成首頁文案：Emma，週二前
- [ ] 確認設計稿：Kevin，週三前
- [ ] 測試手機版：Ryan，週四前

## 還沒解決的問題

- 價格方案要不要分級
- 上線後客服由誰回

## 下次會議

- 下週一早上十點，看上線後的數據
`,
    transcript: `[00:04] 好，人到齊了，我們先看新版首頁。
[00:11] 手機版差不多好了，電腦版還要再調。
[00:19] 那就先上手機版。
[00:31] 新版首頁預計週五正式上線。
[00:38] Emma，麻煩你週二前完成首頁文案。
[00:52] Kevin，設計稿週三前再確認一下。
[01:06] Ryan 週四前完成手機版測試。
[01:15] 價格方案要不要分級，今天先不決定。
[01:24] 還有上線以後，客服要由誰來回？
[01:33] 這兩件事下次再討論。
[01:41] 那就下週一早上十點，一起看上線後的數據。`,
    question: '還有哪些事沒做完？',
    answer: `還有兩件待辦沒完成：

1. **確認設計稿**：Kevin，週三前
2. **測試手機版**：Ryan，週四前

首頁文案已經完成。另外，價格方案和客服分工還沒有定案。`,
  },
  en: {
    locale: 'en-US',
    folders: { Meetings: ['Monday product meeting', 'Customer interviews', 'Plans for the year'], Lectures: ['Preparing for interviews', 'Statistics midterm'], Books: ['Atomic Habits', 'Thinking, Fast and Slow'] },
    name: 'Monday product meeting',
    note: `# Monday product meeting

## Decided this week

- The new home page goes live **on Friday**
- Phones first, computers next week

## To do

- [x] Home page copy: Emma, by Tuesday
- [ ] Review the design: Kevin, by Wednesday
- [ ] Test on phones: Ryan, by Thursday

## Still open

- Whether to have more than one price plan
- Who answers support after launch

## Next meeting

- Monday at 10, to look at the first numbers
`,
    transcript: `[00:04] Right, everyone's here. Let's start with the new home page.
[00:11] The phone version is nearly there. The computer one needs more work.
[00:19] So we launch on phones first.
[00:31] The new home page goes live on Friday.
[00:38] Emma, please finish the copy by Tuesday.
[00:52] Kevin, review the design by Wednesday.
[01:06] Ryan, finish mobile testing by Thursday.
[01:15] More than one price plan? Let's not decide that today.
[01:24] And after launch, who answers support?
[01:33] We'll come back to both of those next time.
[01:41] So, Monday at ten, and we'll look at the first numbers together.`,
    question: "What's still left to do?",
    answer: `Two things are still to do:

1. **Review the design**: Kevin, by Wednesday
2. **Test on phones**: Ryan, by Thursday

The home page copy is done. Price plans and support are still undecided.`,
  },
};
