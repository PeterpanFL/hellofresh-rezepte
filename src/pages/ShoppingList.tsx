import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { usePantry } from '../lib/queries'
import { buildList, shopping, toText, useShopping, type Persons } from '../lib/shopping'
import { supabase } from '../lib/supabase'
import type { Recipe, RecipeIngredient } from '../lib/types'

const SHORTCUT_KEY = 'hf-shortcut-name'

export default function ShoppingList() {
  const state = useShopping()
  const ids = state.recipes.map((r) => r.id)
  const { data: pantry = [] } = usePantry()
  const [showPantry, setShowPantry] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [shortcut, setShortcut] = useState(() => localStorage.getItem(SHORTCUT_KEY) ?? 'Einkaufsliste')

  const { data, isLoading, error } = useQuery({
    queryKey: ['shopping', [...ids].sort()],
    enabled: ids.length > 0,
    queryFn: async () => {
      const [r, i] = await Promise.all([
        supabase.from('recipes').select('id,title,card_number').in('id', ids),
        supabase.from('recipe_ingredients').select('*').in('recipe_id', ids).order('position'),
      ])
      if (r.error) throw r.error
      if (i.error) throw i.error
      return { recipes: r.data as Pick<Recipe, 'id' | 'title' | 'card_number'>[], ingredients: i.data as RecipeIngredient[] }
    },
  })

  const titles = new Map(data?.recipes.map((r) => [r.id, r.title]) ?? [])
  const selected = state.recipes.filter((r) => titles.has(r.id)).map((r) => ({ ...r, title: titles.get(r.id)! }))
  const all = useMemo(() => buildList(selected, data?.ingredients ?? []), [JSON.stringify(selected), data]) // eslint-disable-line react-hooks/exhaustive-deps
  const have = new Set(pantry.map((p) => p.toLowerCase()))
  const items = all.filter((i) => showPantry || !i.isPantry)
  const open = items.filter((i) => !state.done.includes(i.key) && !have.has(i.key))
  const text = toText(open)

  function flash(msg: string) {
    setNote(msg)
    setTimeout(() => setNote(null), 4000)
  }
  async function copy() {
    await navigator.clipboard.writeText(text)
    flash('Kopiert. In Erinnerungen einfügen: jede Zeile wird ein eigener Eintrag.')
  }
  async function share() {
    try {
      await navigator.share({ title: 'Einkaufsliste', text })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') copy()
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'einkaufsliste.txt' })
    a.click()
    URL.revokeObjectURL(url)
  }
  function toReminders() {
    localStorage.setItem(SHORTCUT_KEY, shortcut)
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(shortcut)}&input=text&text=${encodeURIComponent(text)}`
  }

  if (ids.length === 0) {
    return (
      <div className="space-y-2 rounded-2xl bg-white p-6 text-sm ring-1 ring-stone-200">
        <h1 className="text-lg font-semibold">Einkaufsliste</h1>
        <p className="text-stone-600">Noch leer. Öffne ein <Link to="/" className="underline">Rezept</Link> und tippe auf „Auf die Einkaufsliste“.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-lg font-semibold">Einkaufsliste</h1>
          <button className="btn-ghost text-red-700" onClick={() => confirm('Einkaufsliste leeren?') && shopping.clear()}>Leeren</button>
        </div>
        <ul className="divide-y divide-stone-100 rounded-2xl bg-white text-sm ring-1 ring-stone-200">
          {state.recipes.map((r) => (
            <li key={r.id} className="flex items-center gap-2 px-4 py-2">
              <Link to={`/rezept/${r.id}`} className="mr-auto line-clamp-1 hover:underline">{titles.get(r.id) ?? 'Lädt …'}</Link>
              <div className="inline-flex rounded-lg bg-stone-200 p-0.5">
                {([2, 3, 4] as Persons[]).map((p) => (
                  <button key={p} onClick={() => shopping.setPersons(r.id, p)} className={`rounded-md px-2.5 py-0.5 ${p === r.persons ? 'bg-white shadow-sm' : 'text-stone-600'}`}>{p} P</button>
                ))}
              </div>
              <button className="btn-ghost px-2" aria-label="Entfernen" onClick={() => shopping.remove(r.id)}>✕</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">{open.length} Zutaten</h2>
          <label className="flex items-center gap-1 text-xs text-stone-600">
            <input type="checkbox" checked={showPantry} onChange={(e) => setShowPantry(e.target.checked)} /> Basiszutaten zeigen
          </label>
        </div>
        {isLoading && <p className="text-sm text-stone-500">Lädt …</p>}
        {error && <p className="text-sm text-red-700">{(error as Error).message}</p>}
        <ul className="divide-y divide-stone-100 rounded-2xl bg-white text-sm ring-1 ring-stone-200">
          {items.map((i) => {
            const inPantry = have.has(i.key)
            const off = inPantry || state.done.includes(i.key)
            return (
              <li key={i.key}>
                <label className={`flex cursor-pointer items-start gap-3 px-4 py-2 ${off ? 'text-stone-400' : ''}`}>
                  <input type="checkbox" className="mt-1" checked={!off} disabled={inPantry} onChange={() => shopping.toggleDone(i.key)} />
                  <span className="flex-1">
                    <span className={off ? 'line-through' : ''}>{i.name}</span>
                    {inPantry && <span className="chip ml-2 bg-lime-100 text-lime-900">im Vorrat</span>}
                    {i.isPantry && <span className="chip ml-2 bg-stone-100 text-stone-600">Basis</span>}
                    {i.recipes.length > 1 && <span className="block text-xs text-stone-500">{i.recipes.join(', ')}</span>}
                  </span>
                  <span className="text-right tabular-nums">{i.amount}</span>
                </label>
              </li>
            )
          })}
        </ul>
        <p className="text-xs text-stone-500">Durchgestrichene Zutaten (abgewählt oder im Vorrat bei „Was koche ich?“) kommen nicht in den Export.</p>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="font-semibold">Exportieren</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={toReminders} disabled={!open.length}>In Erinnerungen</button>
          {'share' in navigator && <button className="btn-ghost" onClick={share} disabled={!open.length}>Teilen …</button>}
          <button className="btn-ghost" onClick={copy} disabled={!open.length}>Kopieren</button>
          <button className="btn-ghost" onClick={download} disabled={!open.length}>Als Textdatei</button>
        </div>
        {note && <p className="text-sm text-lime-800">{note}</p>}
        <details className="text-sm text-stone-600">
          <summary className="cursor-pointer">„In Erinnerungen“ einrichten (einmalig, iPhone/Mac)</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>App <b>Kurzbefehle</b> öffnen, neuen Kurzbefehl anlegen und <b>{shortcut}</b> nennen.</li>
            <li>Aktion <b>„Text teilen“</b> hinzufügen: Eingabe = <i>Kurzbefehl-Eingabe</i>, teilen bei <i>Zeilenumbrüche</i>.</li>
            <li>Aktion <b>„Wiederholen mit jedem“</b> hinzufügen, darin <b>„Erinnerung hinzufügen“</b> mit <i>Wiederholungsobjekt</i> und deiner Liste (z. B. „Einkauf“).</li>
            <li>In den Details „Eingabe empfangen: Text“ einschalten.</li>
          </ol>
          <label className="mt-2 flex items-center gap-2">
            Name des Kurzbefehls
            <input className="input max-w-48" value={shortcut} onChange={(e) => setShortcut(e.target.value)} />
          </label>
          <p className="mt-1">Ohne Kurzbefehl: „Kopieren“ und in einer Erinnerungsliste einfügen.</p>
        </details>
      </section>
    </div>
  )
}
