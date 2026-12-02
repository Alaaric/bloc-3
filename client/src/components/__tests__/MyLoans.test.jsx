// Tests de composant (front) : page « Mes emprunts ». fetch est simulé : aucun serveur ni base.
// Lancer (dans client/) : npm test
// Convention : AAA (Arrange / Act / Assert), comme les tests du back.
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import MyLoans from '../MyLoans'
import { mockFetch, reply } from '../../test/mockFetch'

const loan = (overrides = {}) => ({
  id_emprunt: 1, id_livre: 10, titre: 'Dune', auteur: 'Frank Herbert', photo_url: 'http://img.test/dune.jpg',
  date_emprunt: '2026-12-01', date_retour_prevue: '2026-12-20', date_retour_effective: null,
  jours_retard: 0, en_retard: false,
  ...overrides
})

const renderPage = () => render(<MemoryRouter><MyLoans /></MemoryRouter>)

describe('MyLoans — affichage', () => {
  test('affiche « Chargement… » tant que la réponse n’est pas arrivée', () => {
    // Arrange : une requête qui ne se termine jamais
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))

    // Act
    renderPage()

    // Assert
    expect(screen.getByText('Chargement…')).toBeInTheDocument()
  })

  test('affiche un message et un lien vers les livres quand il n’y a aucun emprunt', async () => {
    // Arrange
    mockFetch({ 'GET /api/loans/me': reply(200, []) })

    // Act
    renderPage()

    // Assert
    expect(await screen.findByText(/n'avez encore emprunté aucun livre/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /voir la liste des livres/i })).toHaveAttribute('href', '/books')
  })

  test('affiche le statut de chaque emprunt : en cours, en retard, rendu', async () => {
    // Arrange
    mockFetch({
      'GET /api/loans/me': reply(200, [
        loan({ id_emprunt: 1, titre: 'Livre en cours' }),
        loan({ id_emprunt: 2, titre: 'Livre en retard', en_retard: true, jours_retard: 4, date_retour_prevue: '2026-11-28' }),
        loan({ id_emprunt: 3, titre: 'Livre rendu', date_retour_effective: '2026-12-02' })
      ])
    })

    // Act
    renderPage()

    // Assert
    expect(await screen.findByText('En cours')).toBeInTheDocument()
    expect(screen.getByText('En retard de 4 j')).toBeInTheDocument()
    expect(screen.getByText('Rendu le 02/12/2026')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Rendre le livre' })).toHaveLength(2)   // pas de bouton pour le livre rendu
  })

  test('affiche le bandeau de rappel quand un livre est en retard', async () => {
    // Arrange
    mockFetch({
      'GET /api/loans/me': reply(200, [loan({ en_retard: true, jours_retard: 1, date_retour_prevue: '2026-12-01' })])
    })

    // Act
    renderPage()

    // Assert
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('1 livre est en retard')
    expect(alert).toHaveTextContent('Dune — à rendre le 01/12/2026 (1 jour de retard)')
  })

  test('invite à se connecter quand l’API répond 401', async () => {
    // Arrange
    mockFetch({ 'GET /api/loans/me': reply(401, { message: 'Non connecté' }) })

    // Act
    renderPage()

    // Assert
    expect(await screen.findByText(/vous devez être connecté/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/login')
  })

  test('affiche une erreur quand le serveur répond 500', async () => {
    // Arrange
    mockFetch({ 'GET /api/loans/me': reply(500, { message: 'Erreur serveur' }) })

    // Act
    renderPage()

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de charger vos emprunts.')
  })
})

describe('MyLoans — rendre un livre', () => {
  test('envoie le retour, affiche la confirmation et recharge la liste', async () => {
    // Arrange : avant le retour le livre est en cours, après il est rendu
    const fetchMock = mockFetch({
      'GET /api/loans/me': [reply(200, [loan()]), reply(200, [loan({ date_retour_effective: '2026-12-02' })])],
      'PUT /api/loans/1/return': reply(200, {})
    })
    renderPage()
    const button = await screen.findByRole('button', { name: 'Rendre le livre' })

    // Act
    await userEvent.click(button)

    // Assert
    expect(await screen.findByText('« Dune » a bien été rendu. Merci !')).toBeInTheDocument()
    expect(await screen.findByText('Rendu le 02/12/2026')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rendre le livre' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/loans/1/return', { method: 'PUT', credentials: 'include' })
  })

  test('affiche le message de l’API quand le retour est refusé (409)', async () => {
    // Arrange
    mockFetch({
      'GET /api/loans/me': reply(200, [loan()]),
      'PUT /api/loans/1/return': reply(409, { message: 'Ce livre a déjà été rendu' })
    })
    renderPage()
    const button = await screen.findByRole('button', { name: 'Rendre le livre' })

    // Act
    await userEvent.click(button)

    // Assert
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ce livre a déjà été rendu'))
  })

  test('désactive le bouton pendant l’appel (anti double clic)', async () => {
    // Arrange : le retour reste en attente tant que nous ne le libérons pas
    let release
    const pending = new Promise(resolve => { release = resolve })
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (options.method === 'PUT') { await pending; return reply(200, {}) }
      return reply(200, [loan()])
    }))
    renderPage()
    const button = await screen.findByRole('button', { name: 'Rendre le livre' })

    // Act
    await userEvent.click(button)

    // Assert
    expect(screen.getByRole('button', { name: 'Retour…' })).toBeDisabled()
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rendre le livre' })).toBeEnabled())
  })
})
