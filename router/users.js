const express = require('express')
const router = express.Router()
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const db = require('./../services/database')

const JWT_SECRET = "HelloThereImObiWan"

function authenticateToken(req, res, next) {
    const token = req.cookies.token
    if (!token) return res.sendStatus(401)

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.sendStatus(403)
        req.user = user
        next()
    })
}

const LOGIN_ERROR_MESSAGE = 'Email ou mot de passe incorrect'
// Faux hash (même coût que les vrais) comparé quand l'e-mail est inconnu
const DUMMY_HASH = bcrypt.hashSync('mot-de-passe-factice', 10)

// Valeur texte non vide (refuse undefined, null, nombres, objets, chaînes vides)
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

function isAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
        return res.status(403).send('Accès interdit');
    }
    next();
}

router
.get('/',authenticateToken, isAdmin, (_, res, next) => {
    const sql = 'SELECT * FROM utilisateurs'
    db.query(sql, (err, results) => {
        if (err) return next(err)
        res.json(results)
    })
})

.post('/register', async (req, res, next) => {
    try {
        const { name, prenom, email, password, role } = req.body
        if (![name, prenom, email, password].every(isNonEmptyString)) {
            return res.status(400).json({ message: 'Nom, prénom, email et mot de passe sont obligatoires' })
        }
        const hashedPassword = await bcrypt.hash(password, 10)
        const sql = 'INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe, role) VALUES (?, ?, ?, ?, ?)'
        db.query(sql, [name, prenom, email, hashedPassword, role || 'utilisateur'], (err) => {
            if (err) return next(err)
            res.send('Utilisateur enregistré')
        })
    } catch (err) {
        next(err)
    }
})
.get('/pass/:pass', async (req, res)=> {
    //For Test Only
    const hashedPassword = await bcrypt.hash(req.params.pass, 10)
    res.send(hashedPassword)
})

.put('/:id', authenticateToken, (req, res, next) => {
    const { nom, prenom, email, role } = req.body
    if (![nom, prenom, email, role].every(isNonEmptyString)) {
        return res.status(400).json({ message: 'Nom, prénom, email et rôle sont obligatoires' })
    }
    const sql = 'UPDATE utilisateurs SET nom = ?, prenom = ?, email = ?, role = ? WHERE id = ?'
    db.query(sql, [nom, prenom, email, role, req.params.id], (err) => {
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

            const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '2h' })
            res.cookie('token', token, {
                httpOnly: true,
                secure: false, // Utiliser 'true' si HTTPS
                sameSite: 'lax'
            })
            res.json({ token })
        } catch (error) {
            next(error)
        }
    })
})

// Doit rester AVANT '/:id' : sinon Express prend "user-role" pour un identifiant
.get('/user-role', authenticateToken, (req, res) => {
    res.json({ role: req.user.role });
})

.get('/:id', authenticateToken, (req, res, next) => {
    const sql = 'SELECT * FROM utilisateurs WHERE id = ?'
    db.query(sql, [req.params.id], (err, result) => {
        if (err) return next(err)
        res.json(result)
    })
})

module.exports = router