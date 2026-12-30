import React from 'react';
import { formatTimestamp, type TranscriptLine } from '../utils/transcriptFile';
import { useTranslation } from '../contexts/LanguageContext';
import Icon from './WorkspaceIcon';

// Only enhance a complete, structured task list. Leave free-form Markdown,
// citations, code, and ambiguous responses to the normal renderer.
function parseTask(line: string) {
  const match = line.match(/^\s*(?:\d+[.)]|[-*])\s+(?:\[ \]\s+)?(?:\*\*)?([^:*：\[\]]{2,70}?)(?:\*\*)?[：:]\s*(?:\*\*)?([^,，*\[\]]{1,40}?)\s*[,，]\s*(.{1,40})$/u);
  if (!match || /[\x60\[\]<>]/.test(line)) return null;
  const [, title, owner, due] = match;
  if (!/(週|周|星期|明天|今天|月底|下月|日前|前$|\d|\b(?:by|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)/i.test(due)) return null;
  return { title: title.trim(), owner: owner.trim(), due: due.trim() };
}

function sourceTime(title: string, owner: string, lines: TranscriptLine[]) {
  const words = title.toLowerCase().match(/[a-z0-9]{3,}|[\u3400-\u9fff]+/g) ?? [];
  const terms = words.filter(word => !['the','and','for','review','test','finish'].includes(word));
  if (!terms.length || !owner) return null;
  const matches = lines.filter(line => {
    const text = line.text.toLowerCase();
    return line.seconds !== null && text.includes(owner.toLowerCase()) && terms.every(term => {
      if (text.includes(term)) return true;
      // Allow a verb to follow its object in spoken Chinese.
      return /^[\u3400-\u9fff]{4,}$/.test(term) && text.includes(term.slice(2)) && text.includes(term.slice(0, 2));
    });
  });
  return matches.length === 1 ? matches[0].seconds : null;
}

export function TaskReply({ text, lines, onJump, children }: {
  text: string; lines: TranscriptLine[]; onJump: (seconds: number) => void; children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const rows = text.trim().split('\n').filter(row => row.trim());
  if (rows.length > 35 || /[\x60\[\]<>]/.test(text)) return <>{children}</>;
  const tasks = rows.map(parseTask);
  if (!tasks.some(Boolean) || rows.some((row,i) => !tasks[i] && /[*#_]|^\s*(?:\d+[.)]|-)/.test(row))) return <>{children}</>;
  return <div className="task-reply">{rows.map((row,i) => {
    const task = tasks[i];
    if (!task) return <p key={i}>{row}</p>;
    const seconds = sourceTime(task.title, task.owner, lines);
    return <div key={i} className="reply-task">
      <strong>{task.title}</strong><span>{task.due}</span>
      <div><Icon name="user-round" size={15} />{task.owner}</div>
      {seconds !== null && <button type="button" onClick={() => onJump(seconds)} title={t('workspace.source')}>
        <Icon name="circle-play" size={16} />{formatTimestamp(seconds)}
      </button>}
    </div>;
  })}</div>;
}
