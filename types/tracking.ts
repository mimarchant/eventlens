import type { Provider } from './analytics';

export const fieldTypes = ['string', 'number', 'boolean'] as const;
export type FieldType = typeof fieldTypes[number];
export type ObservedType = FieldType | 'null' | 'object' | 'array' | 'invalid' | 'missing';
export interface Rule {
  name: string;
  provider: Provider;
  fields: { key: string; type: FieldType }[];
}
export interface Plan {
  version: 1;
  events: Rule[];
}
export interface Validation {
  plan: Plan;
  started: boolean;
  sampledLayer: boolean;
  counts: {
    seen: number;
    failed: number;
    fields: Partial<Record<ObservedType, number>>[];
  }[];
}
