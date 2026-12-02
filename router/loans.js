const express = require('express')
const router = express.Router()
const db = require('./../services/database').promise()

const MAX_LOAN_DAYS = 30
const MS_PER_DAY = 24 * 60 * 60 * 1000

// Date locale au format YYYY-MM-DD (évite le décalage de fuseau de toISOString)
function formatDate(date) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
}

// Vérifie "YYYY-MM-DD" et que la date existe vraiment (refuse 2026-02-31)
function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
    const [y, m, d] = value.split('-').map(Number)
    const date = new Date(y, m - 1, d)
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
    return date
}

// POST /api/loans — emprunter un livre (utilisateur authentifié, voir server.js)
router.post('/', async (req, res) => {
    const idLivre = Number(req.body.id_livre)
    const retourPrevue = parseDate(req.body.date_retour_prevue)

    if (!Number.isInteger(idLivre) || idLivre <= 0) {
        return res.status(400).json({ message: "Identifiant de livre invalide" })
    }
    if (!retourPrevue) {
        return res.status(400).json({ message: "Date de retour prévue invalide (format attendu : AAAA-MM-JJ)" })
    }

    // Règle métier : retour prévu entre aujourd'hui et +30 jours
    const now = new Date()
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const joursEmprunt = Math.round((retourPrevue - today) / MS_PER_DAY)
    if (joursEmprunt < 0) {
        return res.status(400).json({ message: "La date de retour prévue ne peut pas être dans le passé" })
    }
    if (joursEmprunt > MAX_LOAN_DAYS) {
        return res.status(400).json({ message: `Un emprunt est limité à ${MAX_LOAN_DAYS} jours` })
    }

    // L'utilisateur vient du token (jamais du corps de la requête)
    const idUtilisateur = req.user.id
    const dateEmprunt = formatDate(today)
    const dateRetourPrevue = formatDate(retourPrevue)

    const connection = await db.getConnection()
    try {
        await connection.beginTransaction()

        // Verrouille la ligne du livre : deux emprunts simultanés ne peuvent pas passer ensemble
        const [livres] = await connection.query('SELECT id, statut FROM livres WHERE id = ? FOR UPDATE', [idLivre])
        if (livres.length === 0) {
            await connection.rollback()
            return res.status(404).json({ message: "Livre introuvable" })
        }
        if (livres[0].statut !== 'disponible') {
            await connection.rollback()
            return res.status(409).json({ message: "Ce livre n'est pas disponible" })
        }

        const [result] = await connection.query(
            'INSERT INTO emprunts (id_utilisateur, id_livre, date_emprunt, date_retour_prevue) VALUES (?, ?, ?, ?)',
            [idUtilisateur, idLivre, dateEmprunt, dateRetourPrevue]
        )
        await connection.query("UPDATE livres SET statut = 'emprunté' WHERE id = ?", [idLivre])

        await connection.commit()
        res.status(201).json({
            id_emprunt: result.insertId,
            id_utilisateur: idUtilisateur,
            id_livre: idLivre,
            date_emprunt: dateEmprunt,
            date_retour_prevue: dateRetourPrevue,
            date_retour_effective: null
        })
    } catch (err) {
        await connection.rollback()
        console.error('Erreur emprunt :', err)
        res.status(500).json({ message: "Erreur serveur lors de l'emprunt" })
    } finally {
        connection.release()
    }
})

// GET /api/loans/me — historique des emprunts de l'utilisateur connecté
// Emprunts en cours d'abord (le plus urgent en premier), puis les emprunts rendus.
// en_retard = livre non rendu dont la date de retour prévue est dépassée
// (comme elle est au plus à +30 jours, l'alerte est déclenchée au plus tard au 31ᵉ jour).
router.get('/me', async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT e.id_emprunt, e.id_livre,
                    l.titre, l.auteur, l.photo_url,
                    DATE_FORMAT(e.date_emprunt, '%Y-%m-%d') AS date_emprunt,
                    DATE_FORMAT(e.date_retour_prevue, '%Y-%m-%d') AS date_retour_prevue,
                    DATE_FORMAT(e.date_retour_effective, '%Y-%m-%d') AS date_retour_effective,
                    CASE WHEN e.date_retour_effective IS NULL
                         THEN GREATEST(DATEDIFF(CURDATE(), e.date_retour_prevue), 0)
                         ELSE 0 END AS jours_retard
             FROM emprunts e
             JOIN livres l ON l.id = e.id_livre
             WHERE e.id_utilisateur = ?
             ORDER BY (e.date_retour_effective IS NOT NULL), e.date_retour_prevue ASC, e.id_emprunt DESC`,
            [req.user.id]
        )
        res.json(rows.map(row => ({ ...row, en_retard: row.jours_retard > 0 })))
    } catch (err) {
        console.error('Erreur historique :', err)
        res.status(500).json({ message: "Erreur serveur lors de la lecture des emprunts" })
    }
})

// PUT /api/loans/:id/return — déclarer le retour d'un livre (uniquement par son emprunteur)
router.put('/:id/return', async (req, res) => {
    const idEmprunt = Number(req.params.id)
    if (!Number.isInteger(idEmprunt) || idEmprunt <= 0) {
        return res.status(400).json({ message: "Identifiant d'emprunt invalide" })
    }

    const connection = await db.getConnection()
    try {
        await connection.beginTransaction()

        // Verrouille l'emprunt : deux retours simultanés ne peuvent pas passer ensemble
        const [emprunts] = await connection.query(
            `SELECT id_emprunt, id_utilisateur, id_livre,
                    DATE_FORMAT(date_emprunt, '%Y-%m-%d') AS date_emprunt,
                    DATE_FORMAT(date_retour_prevue, '%Y-%m-%d') AS date_retour_prevue,
                    date_retour_effective
             FROM emprunts WHERE id_emprunt = ? FOR UPDATE`,
            [idEmprunt]
        )
        if (emprunts.length === 0) {
            await connection.rollback()
            return res.status(404).json({ message: "Emprunt introuvable" })
        }
        const emprunt = emprunts[0]

        // L'utilisateur vient du token : on ne peut rendre que ses propres emprunts
        if (emprunt.id_utilisateur !== req.user.id) {
            await connection.rollback()
            return res.status(403).json({ message: "Cet emprunt ne vous appartient pas" })
        }
        if (emprunt.date_retour_effective !== null) {
            await connection.rollback()
            return res.status(409).json({ message: "Ce livre a déjà été rendu" })
        }

        const now = new Date()
        const dateRetour = formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()))

        await connection.query('UPDATE emprunts SET date_retour_effective = ? WHERE id_emprunt = ?', [dateRetour, idEmprunt])
        await connection.query("UPDATE livres SET statut = 'disponible' WHERE id = ?", [emprunt.id_livre])

        await connection.commit()
        res.json({ ...emprunt, date_retour_effective: dateRetour })
    } catch (err) {
        await connection.rollback()
        console.error('Erreur retour :', err)
        res.status(500).json({ message: "Erreur serveur lors du retour" })
    } finally {
        connection.release()
    }
})

module.exports = router
