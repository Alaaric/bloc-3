const express = require('express')
const router = express.Router()
const bcrypt = require('bcrypt')
const db = require('./../services/database')
const { authenticateToken, requireRole, requireSelfOrAdmin, signToken, authCookieOptions } = require('./../middleware/auth')

const LOGIN_ERROR_MESSAGE = 'Email ou mot de passe incorrect'
// Faux hash (même coût que les vrais) comparé quand l'e-mail est inconnu
const DUMMY_HASH = bcrypt.hashSync('mot-de-passe-factice', 10)

const ROLES = ['utilisateur', 'admin']
// Colonnes renvoyées au client : jamais mot_de_passe (le hash ne quitte pas le serveur)
const PUBLIC_COLUMNS = 'id, nom, prenom, email, role, date_inscription'

// Valeur texte non vide (refuse undefined, null, nombres, objets, chaînes vides)
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

router
// Liste de tous les comptes : administrateurs uniquement
.get('/', authenticateToken, requireRole('admin'), (_, res, next) => {
    const sql = `SELECT ${PUBLIC_COLUMNS} FROM utilisateurs`
    db.query(sql, (err, results) => {
        if (err) return next(err)
        res.json(results)
    })
})

// Inscription : le rôle n'est JAMAIS lu dans la requête (sinon n'importe qui s'inscrirait en admin).
// Un administrateur change un rôle ensuite, via PUT /:id.
.post('/register', async (req, res, next) => {
    try {
        const { name, prenom, email, password } = req.body
        if (![name, prenom, email, password].every(isNonEmptyString)) {
            return res.status(400).json({ message: 'Nom, prénom, email et mot de passe sont obligatoires' })
        }
        const hashedPassword = await bcrypt.hash(password, 10)
        const sql = 'INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe, role) VALUES (?, ?, ?, ?, ?)'
        db.query(sql, [name, prenom, email, hashedPassword, 'utilisateur'], (err) => {
            if (err) return next(err)
            res.send('Utilisateur enregistré')
        })
    } catch (err) {
        next(err)
    }
})

// Modification d'un compte : le sien, ou n'importe lequel pour un administrateur.
// Seul un administrateur peut changer un rôle (sinon un utilisateur se promouvrait lui-même).
.put('/:id', authenticateToken, requireSelfOrAdmin(), (req, res, next) => {
    const { nom, prenom, email, role } = req.body
    if (![nom, prenom, email].every(isNonEmptyString)) {
        return res.status(400).json({ message: 'Nom, prénom et email sont obligatoires' })
    }

    const changesRole = req.user.role === 'admin' && role !== undefined
    if (changesRole && !ROLES.includes(role)) {
        return res.status(400).json({ message: `Rôle invalide (attendu : ${ROLES.join(' ou ')})` })
    }

    const sql = changesRole
        ? 'UPDATE utilisateurs SET nom = ?, prenom = ?, email = ?, role = ? WHERE id = ?'
        : 'UPDATE utilisateurs SET nom = ?, prenom = ?, email = ? WHERE id = ?'
    const params = changesRole ? [nom, prenom, email, role, req.params.id] : [nom, prenom, email, req.params.id]
    db.query(sql, params, (err) => {
        if (err) return next(err)
        res.send('Utilisateur mis à jour')
    })
})

.post('/login', (req, res, next) => {
    const { email, password } = req.body;
    if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
        return res.status(400).json({ message: 'Email et mot de passe obligatoires' })
    }
    const sql = 'SELECT * FROM utilisateurs WHERE email = ?'
    db.query(sql, [email], async (err, results) => {
        if (err) return next(err)
        try {
            const user = results[0]
            // Même travail bcrypt que l'e-mail existe ou non : sinon le temps de réponse révèle si le compte existe
            const isMatch = await bcrypt.compare(password, user ? user.mot_de_passe : DUMMY_HASH)
            // Message unique : on ne dit jamais si c'est l'e-mail ou le mot de passe qui est faux
            if (!user || !isMatch) {
                return res.status(400).json({ message: LOGIN_ERROR_MESSAGE })
            }

            // Le token voyage uniquement dans un cookie httpOnly : il n'est pas renvoyé dans le corps (illisible par XSS)
            res.cookie('token', signToken(user), authCookieOptions)
            res.json({ message: 'Connexion réussie' })
        } catch (error) {
            next(error)
        }
    })
})

// Doit rester AVANT '/:id' : sinon Express prend "user-role" pour un identifiant
.get('/user-role', authenticateToken, (req, res) => {
    res.json({ role: req.user.role });
})

// Lecture d'un compte : le sien, ou n'importe lequel pour un administrateur (jamais le hash du mot de passe)
.get('/:id', authenticateToken, requireSelfOrAdmin(), (req, res, next) => {
    const sql = `SELECT ${PUBLIC_COLUMNS} FROM utilisateurs WHERE id = ?`
    db.query(sql, [req.params.id], (err, result) => {
        if (err) return next(err)
        res.json(result)
    })
})

module.exports = router
