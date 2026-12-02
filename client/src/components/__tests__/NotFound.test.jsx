// Tests de composant : page 404. Convention : AAA (Arrange / Act / Assert).
import React from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import NotFound from '../NotFound'

describe('NotFound', () => {
  test('annonce que la page est introuvable et propose de revenir à la liste des livres', () => {
    // Arrange : aucune donnée à préparer

    // Act
    render(<MemoryRouter><NotFound /></MemoryRouter>)

    // Assert
    expect(screen.getByRole('heading', { name: /page introuvable \(404\)/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voir la liste des livres' })).toHaveAttribute('href', '/books')
  })
})
