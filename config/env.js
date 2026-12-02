// Configuration lue depuis le fichier .env (jamais commité) : secrets et identifiants ne sont plus dans le code.
// Modèle des variables : .env.example. Le serveur refuse de démarrer si une variable obligatoire manque.
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true })

function required(name) {
    const value = process.env[name]
    if (!value) throw new Error(`Variable d'environnement manquante : ${name} (voir .env.example)`)
    return value
}

module.exports = {
    JWT_SECRET: required('JWT_SECRET'),
    db: {
        host: process.env.DB_HOST || 'localhost',
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: process.env.DB_NAME || 'library'
    },
    // true derrière HTTPS : le cookie de session n'est alors envoyé qu'en HTTPS
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    // Origines autorisées pour les requêtes qui modifient des données (CORS + contrôle anti-CSRF)
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'https://exam.andragogy.fr')
        .split(',').map(origin => origin.trim()).filter(Boolean)
}
