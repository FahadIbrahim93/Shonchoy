import type { Locale } from '../types';
import { auth } from './firebase';

export interface AssistantStoreSnapshot {
  totalRevenue: number;
  unpaidCount: number;
  unpaidTotal: number;
  unpaidCustomers: {
    invoiceNumber: string;
    customerName: string;
    total: number;
  }[];
  lowStockItems: {
    name: string;
    sku: string;
    quantity: number;
    threshold: number;
    price: number;
  }[];
  inventoryCount: number;
  recentPaymentMethods: {
    method: string;
    amount: number;
  }[];
}

export const api = {
  askAssistant: async (
    question: string,
    locale: Locale,
    snapshot: AssistantStoreSnapshot
  ): Promise<{ answer: string }> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in to ask the AI business advisor.');
    }
    const idToken = await user.getIdToken();

    const response = await fetch('/api/v1/assistant', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ question, locale, snapshot }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || `Request failed (${response.status})`);
    }
    return payload as { answer: string };
  },
};
