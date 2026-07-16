export interface Participant {
  id?: string;
  name: string;
  whatsapp: string;
  email: string;
  church?: string;
  city?: string;
  created_at?: string;
}

export interface TestResult {
  id?: string;
  participant_id: string;
  answers: Record<number, number>; // key: questionId, value: score (0-3)
  scores: Record<string, number>; // key: giftId, value: percentage (0-100)
  top_gifts: string[]; // array of giftIds (ordered descending)
  created_at?: string;
}

export interface Admin {
  id?: string;
  email: string;
  role: string;
  created_at?: string;
}
