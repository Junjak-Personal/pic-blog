import type { CurrencyCode, PointExpense } from './extras'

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

/** 여행 기본 통화를 맨 앞에 둔다. 나머지 통화는 들어온 순서를 지킨다. */
export function primaryFirst<T extends { currency: CurrencyCode }>(totals: readonly T[], primary: CurrencyCode) {
  return [...totals].sort((a, b) => Number(b.currency === primary) - Number(a.currency === primary))
}
