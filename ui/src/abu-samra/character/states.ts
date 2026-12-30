// What Abu Samra is doing right now. Each state is set by a real event on the page (see AbuSamraPage), never by a timer.
export type AbuSamraState = 'idle' | 'listening' | 'thinking' | 'reading' | 'answering' | 'unknown' | 'offline'

/** Abu Samra is two friends: the bird (questions and database numbers) and the passport (rules, documents, photos). */
export type AbuSamraLook = 'bird' | 'passport'
/** Who is speaking. 'both' = the answer has a rules part and a numbers part. */
export type Speaker = AbuSamraLook | 'both'

export const stateLabel: Record<AbuSamraState, string> = {
  idle: 'جاهز لسؤالك',
  listening: 'بيسمع التسجيل وبيكتبه',
  thinking: 'بيدوّر وبيفكر',
  reading: 'بيقرا الصور',
  answering: 'جاوب من نتيجة قدامه',
  unknown: 'معندوش إجابة مؤكدة، فما خمّنش',
  offline: 'مش متاح دلوقتي',
}
