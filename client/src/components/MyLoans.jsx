import React from 'react'
import { Link } from 'react-router-dom'
import './../styles/loans.css'
import { useMyLoans } from './../hooks/useMyLoans'
import { formatDate } from './../utils/dates'

// Affichage uniquement : la logique est dans hooks/useMyLoans.js, le réseau dans services/loansApi.js
const MyLoans = () => {
    const { loans, notLogged, error, info, returningId, giveBack } = useMyLoans()

    if (notLogged) {
        return (
            <div className="container">
                <h2>Mes emprunts</h2>
                <p>Vous devez être connecté pour voir vos emprunts. <Link to="/login">Connexion</Link></p>
            </div>
        )
    }

    const lateLoans = (loans || []).filter(loan => loan.en_retard)

    return (
        <div className="container">
            <h2>Mes emprunts</h2>

            {lateLoans.length > 0 && (
                <div className="loan-alert" role="alert">
                    <p>
                        <strong>Rappel : {lateLoans.length === 1 ? '1 livre est en retard' : `${lateLoans.length} livres sont en retard`}.</strong>{' '}
                        Merci de {lateLoans.length === 1 ? 'le rapporter' : 'les rapporter'} et de déclarer son retour ci-dessous.
                    </p>
                    <ul>
                        {lateLoans.map(loan => (
                            <li key={loan.id_emprunt}>
                                {loan.titre} — à rendre le {formatDate(loan.date_retour_prevue)} ({loan.jours_retard} jour{loan.jours_retard > 1 ? 's' : ''} de retard)
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {info && <p className="loan-message loan-success" role="status">{info}</p>}
            {error && <p className="loan-message loan-error" role="alert">{error}</p>}

            {loans === null && !error && <p>Chargement…</p>}

            {loans !== null && loans.length === 0 && (
                <p>Vous n'avez encore emprunté aucun livre. <Link to="/books">Voir la liste des livres</Link></p>
            )}

            {loans !== null && loans.length > 0 && (
                <table>
                    <thead>
                        <tr>
                            <th>Image</th>
                            <th>Livre</th>
                            <th>Emprunté le</th>
                            <th>Retour prévu le</th>
                            <th>Statut</th>
                            <th>Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loans.map(loan => {
                            const returned = loan.date_retour_effective !== null
                            return (
                                <tr key={loan.id_emprunt} className={loan.en_retard ? 'loan-row-late' : ''}>
                                    <td><img className="book-image" src={loan.photo_url} alt={loan.titre} /></td>
                                    <td>
                                        <Link to={`/book/${loan.id_livre}`}>{loan.titre}</Link>
                                        <br />{loan.auteur}
                                    </td>
                                    <td>{formatDate(loan.date_emprunt)}</td>
                                    <td>{formatDate(loan.date_retour_prevue)}</td>
                                    <td>
                                        {returned && <span className="loan-badge loan-badge-returned">Rendu le {formatDate(loan.date_retour_effective)}</span>}
                                        {!returned && loan.en_retard && <span className="loan-badge loan-badge-late">En retard de {loan.jours_retard} j</span>}
                                        {!returned && !loan.en_retard && <span className="loan-badge loan-badge-ongoing">En cours</span>}
                                    </td>
                                    <td>
                                        {!returned && (
                                            <button
                                                className="loan-return-button"
                                                onClick={() => giveBack(loan)}
                                                disabled={returningId === loan.id_emprunt}
                                            >
                                                {returningId === loan.id_emprunt ? 'Retour…' : 'Rendre le livre'}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            )}
        </div>
    )
}

export default MyLoans
