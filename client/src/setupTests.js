// Exécuté avant chaque fichier de test : matchers jest-dom (toBeInTheDocument, toBeDisabled...)
// et nettoyage du DOM + des mocks entre deux tests.
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
