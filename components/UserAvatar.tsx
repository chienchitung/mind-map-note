import React, { useState } from 'react';
import type { CloudUser } from '../services/cloudSync';

// Chinese surnames written with two characters.
const COMPOUND_SURNAMES = new Set([
  '歐陽', '司馬', '上官', '諸葛', '東方', '皇甫', '尉遲', '公孫', '慕容', '長孫',
  '宇文', '司徒', '夏侯', '令狐', '端木', '軒轅', '張簡', '范姜', '西門', '獨孤',
  '欧阳', '诸葛', '尉迟', '公孙', '长孙', '轩辕', '张简',
]);
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
// Alphabets whose initials read naturally as two letters (Latin, incl.
// Vietnamese; Greek; Cyrillic).
const INITIALS_SCRIPT = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\p{N}'’.-]+$/u;
// Thai vowels written before the consonant they follow in speech.
const THAI_LEADING_VOWELS = /^[\u0e40-\u0e44]/;

const firstGrapheme = (text: string): string => {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter) {
    for (const { segment } of new Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) return segment;
  }
  return Array.from(text)[0] ?? '';
};

// What an avatar without a photo shows:
//   Chinese              the surname        王小明 → 王, 歐陽娜娜 → 歐陽
//   Latin/Greek/Cyrillic first letters of the first and last words
//                                           Jackie Tung → JT, Иван Петров → ИП
//   anything else        the first character 김민수 → 김, 山田太郎 → 山,
//                        (Korean, Japanese, やまだ → や, สมชาย → ส
//                        Thai, Arabic, …)
//   no name              the email's first letter
export const avatarInitials = (name: string, email: string): string => {
  const trimmed = name.trim();
  if (!trimmed) return (email.trim()[0] ?? '?').toUpperCase();
  if (CJK.test(trimmed[0])) {
    const compact = trimmed.replace(/\s+/g, '');
    return compact.length >= 3 && COMPOUND_SURNAMES.has(compact.slice(0, 2)) ? compact.slice(0, 2) : compact[0];
  }
  const words = trimmed.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word));
  if (words.length === 0) return (email.trim()[0] ?? '?').toUpperCase();
  if (words.every(word => INITIALS_SCRIPT.test(word))) {
    const letters = words.map(word => Array.from(word.replace(/^[^\p{L}\p{N}]+/u, ''))[0] ?? '');
    return (words.length >= 2 ? letters[0] + letters[letters.length - 1] : letters[0]).toUpperCase();
  }
  const first = words[0].replace(THAI_LEADING_VOWELS, '');
  return firstGrapheme(first || words[0]).toUpperCase();
};

interface UserAvatarProps {
  user: CloudUser;
  className: string;
}

// The account's photo (Google sign-in), or its initials on the accent color.
const UserAvatar: React.FC<UserAvatarProps> = ({ user, className }) => {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const initials = avatarInitials(user.name, user.email);
  if (user.image && failedImage !== user.image) {
    return (
      <img
        src={user.image}
        alt=""
        // Google's photo server refuses requests that carry a referrer.
        referrerPolicy="no-referrer"
        onError={() => setFailedImage(user.image)}
        className={`${className} rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${className} rounded-full bg-accent text-white font-semibold flex items-center justify-center select-none ${initials.length > 1 ? 'tracking-tight' : ''}`}
    >
      <span className={initials.length > 1 ? 'text-[0.8em]' : ''}>{initials}</span>
    </span>
  );
};

export default UserAvatar;
