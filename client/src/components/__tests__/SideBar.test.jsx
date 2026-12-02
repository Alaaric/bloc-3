// Tests de composant : menu latéral et rappel des livres en retard. fetch est simulé.
// Convention : AAA (Arrange / Act / Assert).
import React from 'react'
import { render, screen, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import Sidebar from '../SideBar'
import { mockFetch, reply } from '../../test/mockFetch'

const loggedIn = reply(200, { user: { email: 'marc@test.local', role: 'utilisateur' } })
const loans = (lateFlags) => reply(200, lateFlags.map((late, i) => ({ id_emprunt: i + 1, en_retard: late })))

const renderBar = () => render(<MemoryRouter><Sidebar /></MemoryRouter>)

// Le composant journalise la session : on coupe le bruit dans la sortie des tests
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}) })

describe('Sidebar — menu', () => {
  test('visiteur : propose Connexion et Inscription, pas de lien vers les emprunts', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': reply(401, {}) })

    // Act
    renderBar()

    // Assert
    expect(await screen.findByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Inscription' })).toHaveAttribute('href', '/register')
    expect(screen.queryByRole('link', { name: 'Mes emprunts' })).not.toBeInTheDocument()
  })

  test('utilisateur connecté : affiche son e-mail et le lien « Mes emprunts »', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': loans([]) })

    // Act
    renderBar()

    // Assert
    expect(await screen.findByText('Bonjour marc@test.local')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mes emprunts' })).toHaveAttribute('href', '/loans')
  })
})

describe('Sidebar — rappel de retard', () => {
  test('aucun rappel quand aucun emprunt n’est en retard', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': loans([false, false]) })

    // Act
    renderBar()

    // Assert
    await screen.findByRole('link', { name: 'Mes emprunts' })
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/loans/me', { credentials: 'include' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('affiche « 1 livre en retard » au singulier', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': loans([true, false]) })

    // Act
    renderBar()

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('1 livre en retard')
  })

  test('affiche « 2 livres en retard » au pluriel', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': loans([true, true, false]) })

    // Act
    renderBar()

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('2 livres en retard')
  })

  test('le rappel mène à la page « Mes emprunts »', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': loans([true]) })

    // Act
    renderBar()

    // Assert
    const alert = await screen.findByRole('alert')
    expect(alert.querySelector('a')).toHaveAttribute('href', '/loans')
  })

  test('visiteur : les emprunts ne sont pas demandés', async () => {
    // Arrange
    const fetchMock = mockFetch({ 'GET /api/session': reply(401, {}) })

    // Act
    renderBar()
    await screen.findByRole('link', { name: 'Connexion' })

    // Assert
    expect(fetchMock).not.toHaveBeenCalledWith('/api/loans/me', expect.anything())
  })

  test('erreur de l’API des emprunts : pas de rappel, pas de plantage', async () => {
    // Arrange
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': reply(500, {}) })

    // Act
    renderBar()

    // Assert
    expect(await screen.findByRole('link', { name: 'Mes emprunts' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('met le rappel à jour après un retour (événement « loans-changed » émis par MyLoans)', async () => {
    // Arrange : un livre en retard au départ, plus aucun après le retour
    mockFetch({ 'GET /api/session': loggedIn, 'GET /api/loans/me': [loans([true]), loans([false])] })
    renderBar()
    await screen.findByRole('alert')

    // Act
    act(() => { window.dispatchEvent(new Event('loans-changed')) })

    // Assert
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})
