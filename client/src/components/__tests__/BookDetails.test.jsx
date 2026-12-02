// Tests de composant : fiche d'un livre et formulaire d'emprunt. fetch est simulé.
// Convention : AAA (Arrange / Act / Assert).
import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import BookDetails from '../BookDetails'
import { mockFetch, reply } from '../../test/mockFetch'

const book = (overrides = {}) => ({
  id: 10, titre: 'Dune', auteur: 'Frank Herbert', photo_url: 'http://img.test/dune.jpg',
  date_publication: '1965', isbn: '978-0441172719', statut: 'disponible', ...overrides
})

// Date locale AAAA-MM-JJ à +n jours (même calcul que le composant, sans toISOString)
const inDays = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Routes de l'API utilisées par la page ; `session` : 200 = connecté, 401 = visiteur
function routes({ bookData = book(), session = 200, extra = {} } = {}) {
  return {
    'GET /api/session': reply(session, session === 200 ? { user: { role: 'utilisateur' } } : {}),
    'GET /api/books/10': reply(200, [bookData]),
    'GET /api/users/user-role': reply(200, { role: 'utilisateur' }),
    ...extra
  }
}

const renderPage = () => render(
  <MemoryRouter initialEntries={['/book/10']}>
    <Routes>
      <Route path="/book/:bookId" element={<BookDetails />} />
      <Route path="/loans" element={<p>PAGE MES EMPRUNTS</p>} />
    </Routes>
  </MemoryRouter>
)

describe('BookDetails — formulaire d’emprunt', () => {
  test('livre disponible et utilisateur connecté : affiche le formulaire, retour proposé à +30 jours', async () => {
    // Arrange
    mockFetch(routes())

    // Act
    renderPage()

    // Assert
    const dateInput = await screen.findByLabelText(/date de retour prévue/i)
    expect(screen.getByRole('button', { name: 'Emprunter' })).toBeInTheDocument()
    expect(dateInput).toHaveValue(inDays(30))
    expect(dateInput).toHaveAttribute('min', inDays(0))
    expect(dateInput).toHaveAttribute('max', inDays(30))
  })

  test('livre déjà emprunté : pas de formulaire, message d’indisponibilité', async () => {
    // Arrange
    mockFetch(routes({ bookData: book({ statut: 'emprunté' }) }))

    // Act
    renderPage()

    // Assert
    expect(await screen.findByText(/actuellement emprunté/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Emprunter' })).not.toBeInTheDocument()
  })

  test('visiteur non connecté : invite à se connecter au lieu du formulaire', async () => {
    // Arrange
    mockFetch(routes({ session: 401 }))

    // Act
    renderPage()

    // Assert
    expect(await screen.findByText(/vous devez être connecté pour emprunter/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/login')
    expect(screen.queryByRole('button', { name: 'Emprunter' })).not.toBeInTheDocument()
  })

  test('envoie POST /api/loans avec l’id du livre et la date choisie, puis redirige vers « Mes emprunts »', async () => {
    // Arrange
    const fetchMock = mockFetch(routes({ extra: { 'POST /api/loans': reply(201, { id_emprunt: 1 }) } }))
    renderPage()
    const dateInput = await screen.findByLabelText(/date de retour prévue/i)
    fireEvent.change(dateInput, { target: { value: inDays(10) } })

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Emprunter' }))

    // Assert
    expect(await screen.findByText('PAGE MES EMPRUNTS')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/loans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id_livre: 10, date_retour_prevue: inDays(10) })
    })
  })

  test('affiche le message de l’API quand l’emprunt est refusé (409) et reste sur la fiche', async () => {
    // Arrange
    mockFetch(routes({ extra: { 'POST /api/loans': reply(409, { message: "Ce livre n'est pas disponible" }) } }))
    renderPage()
    await screen.findByLabelText(/date de retour prévue/i)

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Emprunter' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent("Ce livre n'est pas disponible")
    expect(screen.queryByText('PAGE MES EMPRUNTS')).not.toBeInTheDocument()
  })

  test('affiche un message générique quand le serveur est injoignable', async () => {
    // Arrange : le POST échoue au niveau réseau
    const fn = mockFetch(routes({ extra: { 'POST /api/loans': reply(201, {}) } }))
    const original = fn.getMockImplementation()
    fn.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') throw new TypeError('Failed to fetch')
      return original(url, options)
    })
    renderPage()
    await screen.findByLabelText(/date de retour prévue/i)

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Emprunter' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent("L'emprunt a échoué (serveur injoignable).")
  })

  test('désactive le bouton pendant l’appel (anti double emprunt)', async () => {
    // Arrange : le POST reste en attente tant que nous ne le libérons pas
    const fn = mockFetch(routes({ extra: { 'POST /api/loans': reply(409, { message: 'Déjà pris' }) } }))
    const original = fn.getMockImplementation()
    let release
    const pending = new Promise(resolve => { release = resolve })
    fn.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') await pending
      return original(url, options)
    })
    renderPage()
    await screen.findByLabelText(/date de retour prévue/i)

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Emprunter' }))

    // Assert
    expect(screen.getByRole('button', { name: 'Emprunt…' })).toBeDisabled()
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Emprunter' })).toBeEnabled())
  })
})
