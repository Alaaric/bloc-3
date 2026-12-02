const express = require('express')
const router = express.Router()
const { createLoanService } = require('./../services/loanService')
const loanRepository = require('./../repositories/loanRepository')
const { withTransaction } = require('./../repositories/transaction')
const { AppError } = require('./../errors/AppError')

// Assemblage : le service reçoit le vrai repository et les vraies transactions
const loanService = createLoanService({ loans: loanRepository, transaction: withTransaction })

// Couche HTTP uniquement : lit la requête, appelle le service, écrit la réponse.
// Les erreurs métier (AppError) deviennent leur statut ; le reste part au gestionnaire central (500).
const asyncRoute = (handler) => async (req, res, next) => {
    try {
        await handler(req, res)
    } catch (err) {
        if (err instanceof AppError) return res.status(err.status).json({ message: err.message })
        next(err)
    }
}

// POST /api/loans — emprunter un livre (utilisateur authentifié, voir server.js)
// L'utilisateur vient du token (jamais du corps de la requête)
router.post('/', asyncRoute(async (req, res) => {
    const loan = await loanService.borrowBook({
        userId: req.user.id,
        bookId: req.body.id_livre,
        returnDate: req.body.date_retour_prevue
    })
    res.status(201).json(loan)
}))

// GET /api/loans/me — historique des emprunts de l'utilisateur connecté
router.get('/me', asyncRoute(async (req, res) => {
    res.json(await loanService.listUserLoans(req.user.id))
}))

// PUT /api/loans/:id/return — déclarer le retour d'un livre (uniquement par son emprunteur)
router.put('/:id/return', asyncRoute(async (req, res) => {
    res.json(await loanService.returnBook({ userId: req.user.id, loanId: req.params.id }))
}))

module.exports = router
