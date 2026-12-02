// Accès aux données des emprunts : uniquement du SQL, aucune règle métier.
// Les méthodes qui reçoivent `connection` s'exécutent dans la transaction de l'appelant.
const db = require('./../services/database').promise()

async function findBookForUpdate(connection, bookId) {
    // Verrouille la ligne du livre : deux emprunts simultanés ne peuvent pas passer ensemble
    const [rows] = await connection.query('SELECT id, statut FROM livres WHERE id = ? FOR UPDATE', [bookId])
    return rows[0] || null
}

async function insertLoan(connection, { userId, bookId, loanDate, returnDate }) {
    const [result] = await connection.query(
        'INSERT INTO emprunts (id_utilisateur, id_livre, date_emprunt, date_retour_prevue) VALUES (?, ?, ?, ?)',
        [userId, bookId, loanDate, returnDate]
    )
    return result.insertId
}

async function setBookStatus(connection, bookId, status) {
    await connection.query('UPDATE livres SET statut = ? WHERE id = ?', [status, bookId])
}

async function findLoanForUpdate(connection, loanId) {
    // Verrouille l'emprunt : deux retours simultanés ne peuvent pas passer ensemble
    const [rows] = await connection.query(
        `SELECT id_emprunt, id_utilisateur, id_livre,
                DATE_FORMAT(date_emprunt, '%Y-%m-%d') AS date_emprunt,
                DATE_FORMAT(date_retour_prevue, '%Y-%m-%d') AS date_retour_prevue,
                date_retour_effective
         FROM emprunts WHERE id_emprunt = ? FOR UPDATE`,
        [loanId]
    )
    return rows[0] || null
}

async function markReturned(connection, loanId, returnDate) {
    await connection.query('UPDATE emprunts SET date_retour_effective = ? WHERE id_emprunt = ?', [returnDate, loanId])
}

// Emprunts en cours d'abord (le plus urgent en premier), puis les emprunts rendus.
async function findByUser(userId) {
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
        [userId]
    )
    return rows
}

module.exports = { findBookForUpdate, insertLoan, setBookStatus, findLoanForUpdate, markReturned, findByUser }
