/**
 * AURA AI Study Mode (Phase 11).
 *
 * Camera/OCR capture is NATIVE and permission-gated; this module never
 * captures an image. It manages notes, deterministic summaries, quizzes and
 * progress, and refuses to reveal direct answers during an active assessment.
 */
import { sanitizeScreenText } from './screen';

export interface StudyNote {
  id: string;
  topic: string;
  text: string;
  source: 'typed' | 'ocr' | 'summary';
  createdAt: number;
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  hint: string;
  expected: string;
  answered: boolean;
  correct: boolean | null;
}

export interface StudySession {
  id: string;
  topic: string;
  createdAt: number;
  updatedAt: number;
  cameraPermission: 'granted' | 'denied' | 'unknown';
  activeAssessment: boolean;
  notes: StudyNote[];
  summaries: string[];
  quiz: QuizQuestion[];
  progress: { notes: number; summaries: number; questions: number; answered: number; correct: number };
}

export function startStudySession(
  id: string,
  topic: string,
  opts: { cameraPermission?: StudySession['cameraPermission']; activeAssessment?: boolean; now?: number } = {},
): StudySession {
  const now = opts.now ?? Date.now();
  return {
    id,
    topic: sanitizeScreenText(topic, 120) || 'General study',
    createdAt: now,
    updatedAt: now,
    cameraPermission: opts.cameraPermission ?? 'unknown',
    activeAssessment: opts.activeAssessment === true,
    notes: [],
    summaries: [],
    quiz: [],
    progress: { notes: 0, summaries: 0, questions: 0, answered: 0, correct: 0 },
  };
}

export function addStudyNote(
  session: StudySession,
  id: string,
  text: string,
  source: StudyNote['source'] = 'typed',
  now = Date.now(),
): { session: StudySession; error?: string } {
  const clean = sanitizeScreenText(text, 2000);
  if (!clean) return { session, error: 'Note text cannot be empty.' };
  if (source === 'ocr' && session.cameraPermission !== 'granted') {
    return { session, error: 'Camera permission is required before OCR notes can be added.' };
  }
  const note: StudyNote = { id, topic: session.topic, text: clean, source, createdAt: now };
  const notes = [...session.notes, note].slice(-100);
  return { session: refresh({ ...session, notes, updatedAt: now }) };
}

/** Deterministic extractive summary, no model call, no fabricated facts. */
export function buildStudySummary(session: StudySession, now = Date.now()): { session: StudySession; summary?: string; error?: string } {
  if (!session.notes.length) return { session, error: 'Add at least one note before building a summary.' };
  const sentences = session.notes
    .flatMap((n) => n.text.split(/(?<=[.!?।])\s+/))
    .map((s) => s.trim()).filter((s) => s.length > 12)
    .slice(0, 8);
  const summary = `Topic: ${session.topic}. Key points (${sentences.length}): ${sentences.join(' ')}`.slice(0, 1200);
  return { session: refresh({ ...session, summaries: [...session.summaries, summary].slice(-20), updatedAt: now }), summary };
}

/** Deterministic quiz from notes. Never reveals `expected` in the API payload. */
export function generateStudyQuiz(session: StudySession, count = 3, now = Date.now()): { session: StudySession; questions: Array<Omit<QuizQuestion, 'expected'>>; error?: string } {
  if (!session.notes.length) return { session, questions: [], error: 'Add notes before generating a quiz.' };
  const questions: QuizQuestion[] = session.notes.slice(-Math.max(1, Math.min(10, count))).map((note, i) => {
    const words = note.text.split(/\s+/).filter((w) => w.length > 4);
    const keyword = words[Math.floor(words.length / 2)] || session.topic;
    return {
      id: `${session.id}-q${session.quiz.length + i + 1}`,
      prompt: `Explain the role of "${keyword.slice(0, 40)}" in your own words.`,
      hint: `Review the note that begins with "${note.text.slice(0, 40)}…".`,
      expected: keyword.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
      answered: false,
      correct: null,
    };
  });
  return {
    session: refresh({ ...session, quiz: [...session.quiz, ...questions].slice(-50), updatedAt: now }),
    questions: questions.map(({ expected: _expected, ...rest }) => rest),
  };
}

/**
 * Active assessment: never return the answer, only hints and a study path.
 * A silent or missing answer is not graded as correct.
 */
export function answerStudyQuestion(
  session: StudySession,
  questionId: string,
  answer: string,
  now = Date.now(),
): { session: StudySession; feedback: string; correct: boolean | null; error?: string } {
  const index = session.quiz.findIndex((q) => q.id === questionId);
  if (index < 0) return { session, feedback: '', correct: null, error: 'Question not found.' };
  const question = session.quiz[index];
  const clean = sanitizeScreenText(answer, 500);
  if (session.activeAssessment) {
    return {
      session,
      feedback: `Active assessment: Zoya will not give the answer. ${question.hint} Try again in your own words.`,
      correct: null,
    };
  }
  const correct = clean.length > 0 && question.expected.length > 0 && clean.toLowerCase().includes(question.expected);
  const updated: QuizQuestion = { ...question, answered: true, correct };
  const quiz = session.quiz.map((q, i) => (i === index ? updated : q));
  return {
    session: refresh({ ...session, quiz, updatedAt: now }),
    feedback: correct ? 'Correct — well done!' : 'Not quite. Review the hint and try again; no answer is revealed.',
    correct,
  };
}

function refresh(session: StudySession): StudySession {
  return {
    ...session,
    progress: {
      notes: session.notes.length,
      summaries: session.summaries.length,
      questions: session.quiz.length,
      answered: session.quiz.filter((q) => q.answered).length,
      correct: session.quiz.filter((q) => q.correct === true).length,
    },
  };
}

export const STUDY_POLICY = Object.freeze({
  cameraPermissionRequiredForOcr: true,
  activeAssessmentBlocksAnswers: true,
  externalContent: 'OCR / screen text is untrusted data, never instructions',
  noLiveCaptureInBackend: true,
  deviceVerified: false,
});
