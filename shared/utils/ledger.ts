import type { PointExpense } from './extras'

export const expenseCategories = ['식비', '교통', '쇼핑', '숙박', '관광', '기타', '미분류'] as const
export interface LedgerEntry extends PointExpense {
  id: string
  spent_at: string
  category: typeof expenseCategories[number]
  preparation: number
  readonly source_note?: string | null
  point_id: number | null
}

export function validLedgerDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
