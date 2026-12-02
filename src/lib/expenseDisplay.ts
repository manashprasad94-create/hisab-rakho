import {
  UtensilsCrossed,
  ShoppingBag,
  Plane,
  Film,
  GraduationCap,
  MoreHorizontal,
} from 'lucide-react'

export interface ExpenseRecord {
  id: string
  amount: number | string
  category: string
  note?: string | null
  spent_on: string
  payment_mode?: 'cash' | 'online' | string | null
}

export const CATEGORY_ICONS: Record<string, typeof UtensilsCrossed> = {
  food: UtensilsCrossed,
  lunch: UtensilsCrossed,
  shopping: ShoppingBag,
  travel: Plane,
  entertainment: Film,
  dinner: UtensilsCrossed,
  education: GraduationCap,
  other: MoreHorizontal,
}

export function formatOrdinalDate(isoDate: string): string {
  const [yearStr, monthStr, dayStr] = isoDate.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (!year || !month || !day) return isoDate

  const mod100 = day % 100
  let suffix = 'th'
  if (mod100 < 11 || mod100 > 13) {
    if (day % 10 === 1) suffix = 'st'
    else if (day % 10 === 2) suffix = 'nd'
    else if (day % 10 === 3) suffix = 'rd'
  }

  const monthName = new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
  })
  return `${day}${suffix} ${monthName} ${year}`
}
