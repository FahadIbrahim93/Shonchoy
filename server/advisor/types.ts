export type SpecialistName = 'inventory' | 'receivables' | 'forecast' | 'payments';

export interface AdvisorMemo {
  specialist: SpecialistName;
  generatedAt: string;
  facts: Record<string, unknown>;
}

export interface AdvisorAnswer {
  answer: string;
  locale: 'en' | 'bn';
  source: 'model' | 'briefing';
  specialists: SpecialistName[];
  grounded: boolean;
}
