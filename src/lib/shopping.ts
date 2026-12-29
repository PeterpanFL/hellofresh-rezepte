import { useSyncExternalStore } from 'react'
import type { RecipeIngredient } from './types'

export type Persons = 2 | 3 | 4

export interface ShoppingState {
  recipes: { id: string; persons: Persons }[]
  /** Keys (lower-case names) of items ticked off or excluded. */
  done: string[]
}

const KEY = 'hf-shopping-list'
const EMPTY: ShoppingState = { recipes: [], done: [] }
const listeners = new Set<() => void>()
let cache: ShoppingState | null = null

function read(): ShoppingState {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(KEY)
    cache = raw ? { ...EMPTY, ...(JSON.parse(raw) as ShoppingState) } : EMPTY
  } catch {
    cache = EMPTY
  }
  return cache
}

function write(next: ShoppingState) {
  cache = next
  localStorage.setItem(KEY, JSON.stringify(next))
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      cache = null
      listeners.forEach((l) => l())
    }
  })
}

export function useShopping() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    read,
    () => EMPTY,
  )
}

export const shopping = {
  add(id: string, persons: Persons) {
    const s = read()
    write({ ...s, recipes: [...s.recipes.filter((r) => r.id !== id), { id, persons }] })
  },
  remove(id: string) {
    const s = read()
    write({ ...s, recipes: s.recipes.filter((r) => r.id !== id) })
  },
  setPersons(id: string, persons: Persons) {
    const s = read()
    write({ ...s, recipes: s.recipes.map((r) => (r.id === id ? { ...r, persons } : r)) })
  },
  toggleDone(key: string) {
    const s = read()
    write({ ...s, done: s.done.includes(key) ? s.done.filter((k) => k !== key) : [...s.done, key] })
  },
  setDone(done: string[]) {
    write({ ...read(), done })
  },
  clear() {
    write(EMPTY)
  },
}

export interface ShoppingItem {
  key: string
  name: string
  amount: string
  recipes: string[]
  isPantry: boolean
}

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }

/** "187,5 g**" -> { value: 187.5, unit: "g" }; null when there is no leading number. */
export function parseAmount(raw: string): { value: number; unit: string } | null {
  const m = raw.replace(/\*+/g, '').trim().match(/^(\d+(?:[.,]\d+)?)?\s*([½¼¾⅓⅔])?\s*(.*)$/)
  if (!m || (!m[1] && !m[2])) return null
  const value = (m[1] ? Number(m[1].replace(',', '.')) : 0) + (m[2] ? FRACTIONS[m[2]] : 0)
  return Number.isFinite(value) ? { value, unit: m[3].trim() } : null
}

function fmt(n: number) {
  return n.toLocaleString('de-DE', { maximumFractionDigits: 2 })
}

/** Merges the same ingredient across recipes and adds up amounts that share a unit. */
export function buildList(
  selected: { id: string; persons: Persons; title: string }[],
  ingredients: RecipeIngredient[],
): ShoppingItem[] {
  const groups = new Map<string, { name: string; amounts: string[]; recipes: Set<string>; isPantry: boolean }>()
  for (const sel of selected) {
    for (const i of ingredients.filter((x) => x.recipe_id === sel.id)) {
      const name = i.name.trim() || i.original_name
      const key = name.toLowerCase()
      const amount = sel.persons === 2 ? i.amount_2p : sel.persons === 3 ? i.amount_3p : i.amount_4p
      const g = groups.get(key) ?? { name, amounts: [], recipes: new Set<string>(), isPantry: true }
      if (amount?.trim()) g.amounts.push(amount.trim())
      g.recipes.add(sel.title)
      g.isPantry = g.isPantry && i.is_pantry
      groups.set(key, g)
    }
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, name: g.name, amount: sumAmounts(g.amounts), recipes: [...g.recipes], isPantry: g.isPantry }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

export function sumAmounts(amounts: string[]): string {
  const byUnit = new Map<string, number>()
  const rest: string[] = []
  for (const a of amounts) {
    const p = parseAmount(a)
    if (p) byUnit.set(p.unit, (byUnit.get(p.unit) ?? 0) + p.value)
    else rest.push(a)
  }
  return [...[...byUnit.entries()].map(([u, v]) => (u ? `${fmt(v)} ${u}` : fmt(v))), ...rest].join(' + ')
}

/** One line per item, e.g. "Spätzle (400 g)". Reminders makes one entry per line. */
export function toText(items: ShoppingItem[]) {
  return items.map((i) => (i.amount ? `${i.name} (${i.amount})` : i.name)).join('\n')
}
