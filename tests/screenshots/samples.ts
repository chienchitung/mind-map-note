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
    folders: { 課程筆記: ['睡眠與記憶', '認知心理學導論', '統計學期中整理'], 讀書心得: ['原子習慣', '快思慢想'], 會議: ['週會 12 月第三週', '產品訪談整理'] },
    name: '睡眠與記憶',
    note: `# 睡眠與記憶

## 睡覺時大腦在做什麼

- 把白天學的內容整理成長期記憶
- 清掉清醒時累積的代謝廢物

## 睡眠的階段

- **深睡期**：多在前半夜，鞏固事實和知識
- **快速動眼期**：多在後半夜，和情緒、技巧有關

## 考前怎麼安排

- 睡前複習最難的章節
- 不要熬夜，熬夜會讓隔天更難記住新內容
- 午睡 20 分鐘就有幫助

## 下週報告

- 找兩篇睡眠剝奪的研究
- 整理成五分鐘簡報
`,
    transcript: `[00:04] 好，我們今天來談睡眠跟記憶的關係。
[00:11] 很多人覺得睡覺就是休息，其實大腦這個時候很忙。
[00:19] 它會把你白天學的內容重新整理一次，變成長期記憶。
[00:31] 睡眠大致可以分成幾個階段，今天先講兩個。
[00:38] 第一個是深睡期，多半出現在前半夜，跟事實、知識的記憶有關。
[00:52] 第二個是快速動眼期，後半夜比較多，跟情緒還有技巧有關。
[01:06] 所以考前熬夜，等於把這兩段都縮短了。
[01:15] 我會建議大家睡前先複習最難的章節，然後就去睡。
[01:24] 如果下午很累，午睡二十分鐘就有幫助。
[01:33] 下週的報告，請大家找兩篇睡眠剝奪的研究。
[01:41] 整理成五分鐘的簡報，每一組都要上台。`,
    question: '幫我出兩題，看我有沒有讀懂',
    answer: `好，根據這篇筆記：

1. 深睡期和快速動眼期，各自和哪一類記憶有關？
2. 為什麼考前熬夜反而會讓成績變差？

先試著回答，我再幫你對照筆記。`,
  },
  en: {
    locale: 'en-US',
    folders: { Lectures: ['Sleep and memory', 'Intro to cognition', 'Statistics midterm'], Books: ['Atomic Habits', 'Thinking, Fast and Slow'], Meetings: ['Weekly, third of December', 'Customer interviews'] },
    name: 'Sleep and memory',
    note: `# Sleep and memory

## The brain at night

- Turns the day's learning into long-term memory
- Clears waste that builds up while awake

## Stages of sleep

- **Deep sleep**: mostly early in the night, keeps facts and knowledge
- **REM sleep**: mostly late in the night, tied to emotion and skills

## Before an exam

- Review the hardest chapter before bed
- Don't stay up: it makes new material harder to learn
- A 20-minute nap helps

## Next week's talk

- Find two studies on sleep loss
- Turn them into a five-minute talk
`,
    transcript: `[00:04] Right, today is about sleep and memory.
[00:11] People think of sleep as rest, but the brain is busy.
[00:19] It goes back over what you learned and turns it into long-term memory.
[00:31] Sleep comes in stages. We'll look at two of them today.
[00:38] The first is deep sleep, mostly early in the night. It helps you keep facts.
[00:52] The second is REM sleep, later in the night. That one is tied to emotion and skills.
[01:06] So when you stay up before an exam, you cut both of them short.
[01:15] Review the hardest chapter before bed, then go to sleep.
[01:24] If you're tired in the afternoon, a twenty-minute nap helps.
[01:33] For next week, please find two studies on sleep loss.
[01:41] Turn them into a five-minute talk. Every group will present.`,
    question: 'Give me two questions to check I understood this',
    answer: `Here are two, based on this note:

1. Which kind of memory goes with deep sleep, and which with REM sleep?
2. Why does staying up before an exam work against you?

Have a go, and I'll check your answers against the note.`,
  },
};
