// Utilitaires partagés par les tests de composants : faux fetch, aucun serveur ni base.
import { vi } from 'vitest'

// Réponse HTTP simulée
export const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

// Remplace fetch. `routes` associe « MÉTHODE url » (GET par défaut) à une réponse, ou à une liste de
// réponses successives (la dernière est répétée). Un appel non prévu fait échouer le test.
export function mockFetch(routes) {
  const queues = Object.fromEntries(Object.entries(routes).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]))
  const fn = vi.fn(async (url, options = {}) => {
    const key = `${options.method || 'GET'} ${url}`
    const queue = queues[key]
    if (!queue) throw new Error(`Appel inattendu : ${key}`)
    return queue.length > 1 ? queue.shift() : queue[0]
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
