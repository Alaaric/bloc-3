const express = require('express')
const router = express.Router()
const db = require('./../services/database')
const { authenticateToken, requireRole } = require('./../middleware/auth')

// Champs obligatoires absents (undefined/null) : MySQL refuserait l'écriture, on répond 400 avant
const missingFields = (body, fields) => fields.filter(field => body[field] === undefined || body[field] === null)

const badRequest = (res, messages) => res.status(400).json({ message: messages.join(' ; '), errors: messages })

// Valeur trop longue, date invalide… : c'est une erreur de saisie (400), pas une panne serveur
const isInvalidDataError = (err) => err.code === 'ER_DATA_TOO_LONG' || err.code === 'ER_TRUNCATED_WRONG_VALUE'

// Lecture publique (liste et fiche) ; ajout, modification et suppression réservés aux administrateurs
router

.get('/', (_, res, next) => {
    const sql = 'SELECT * FROM livres'
    db.query(sql, (err, results) => {
        if (err) return next(err)
        res.json(results)
    })
})

.post('/', authenticateToken, requireRole('admin'), (req, res, next) => {
    const missing = missingFields(req.body, ['title', 'author', 'date_publication', 'isbn', 'description', 'cover'])
    if (missing.length > 0) return badRequest(res, missing.map(field => `Champ manquant : ${field}`))

    const { title, author, date_publication, isbn, description, status, cover } = req.body
    const sql = 'INSERT INTO livres (titre, auteur, date_publication, isbn, description, statut, photo_url) VALUES (?, ?, ?, ?, ?, ?, ?)'
    db.query(sql, [title, author, date_publication, isbn, description, status || "disponible", cover], (err) => {
        if (err) {
            if (isInvalidDataError(err)) return badRequest(res, ["Données invalides (valeur trop longue ou format incorrect)"])
            return next(err)
        }
        res.send('Livre ajouté')
    })
})

.get('/:id', (req, res, next) => {
    const sql = 'SELECT * FROM livres WHERE id = ?'
    db.query(sql, [req.params.id], (err, result) => {
        if (err) return next(err)
        res.json(result)
    })
})

.put('/:id', authenticateToken, requireRole('admin'), (req, res, next) => {
    const missing = missingFields(req.body, ['title', 'author', 'published_date', 'isbn', 'description', 'status', 'photo_url'])
    if (missing.length > 0) return badRequest(res, missing.map(field => `Champ manquant : ${field}`))

    const { title, author, published_date, isbn, description, status, photo_url } = req.body
    const sql = 'UPDATE livres SET titre = ?, auteur = ?, date_publication = ?, isbn = ?, description = ?, statut = ?, photo_url = ? WHERE id = ?'
    db.query(sql, [title, author, published_date, isbn, description, status, photo_url, req.params.id], (err) => {
        if (err) {
            if (isInvalidDataError(err)) return badRequest(res, ["Données invalides (valeur trop longue ou format incorrect)"])
            return next(err)
        }
        res.send('Livre mis à jour')
    })
})

.delete('/:id', authenticateToken, requireRole('admin'), (req, res, next) => {
    const sql = 'DELETE FROM livres WHERE id = ?'
    db.query(sql, [req.params.id], (err) => {
        if (err) {
            // Clé étrangère : le livre a un historique d'emprunts, on le conserve
            if (err.code === 'ER_ROW_IS_REFERENCED_2') {
                const message = "Ce livre a des emprunts enregistrés : il ne peut pas être supprimé"
                return res.status(409).json({ message, errors: [message] })
            }
            return next(err)
        }
        res.send('Livre supprimé')
    })
})

module.exports = router
