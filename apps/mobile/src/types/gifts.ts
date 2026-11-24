export type SpiritualGiftCode =
  | 'pastoreio'
  | 'ensino'
  | 'sabedoria'
  | 'conhecimento'
  | 'exortacao'
  | 'discernimento'
  | 'contribuicao'
  | 'socorro_ajuda'
  | 'misericordia'
  | 'missionario_apostolado'
  | 'evangelismo'
  | 'hospitalidade'
  | 'fe'
  | 'lideranca'
  | 'administracao'
  | 'cura'
  | 'intercessao'
  | 'servico_pratico';

export interface SpiritualGiftDefinition {
  id: SpiritualGiftCode;
  name: string;
  description: string;
  profile: string;
  strengths: string[];
  warnings: string[];
  development: string[];
  ministrySuggestions: string[];
  churchMinistries: string[];
  careers: string[];
  biblicalExamples: string[];
  reflectionQuestion: string;
  verses: { reference: string; text: string }[];
  compatibility: string[];
}

export interface GiftQuestion {
  id: number;
  text: string;
  giftId: SpiritualGiftCode;
}

export type LikertScore = 0 | 1 | 2 | 3;

export interface GiftAnswer {
  questionId: number;
  score: LikertScore;
}

export interface GiftScoreItem {
  id: SpiritualGiftCode;
  name: string;
  score: number;
  maxScore: number;
  percentage: number;
  ministrySuggestions: string[];
}

export interface SpiritualGiftsTestResult {
  id: string;
  personId: string;
  churchId: string;
  completedAt: string;
  scores: GiftScoreItem[];
  topGifts: GiftScoreItem[];
  recommendedMinistries: string[];
  rawAnswers?: Record<string, number>;
  syncStatus?: 'synced' | 'pending_link' | 'sync_failed';
  lastSyncError?: string;
}
