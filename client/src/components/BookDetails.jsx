import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import './../styles/loans.css'
const base = import.meta.env.VITE_BASE_URL || '/'
const MAX_LOAN_DAYS = 30

// Date locale au format AAAA-MM-JJ, à +n jours (toISOString décalerait selon le fuseau)
const dateInDays = (n) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const BookDetails = () => {
    const { bookId } = useParams()
    const navigate = useNavigate()
    const [book, setBook] = useState(null)
    const [userRole, setUserRole] = useState('')
    const [loggedIn, setLoggedIn] = useState(false)
    const [returnDate, setReturnDate] = useState(dateInDays(MAX_LOAN_DAYS))
    const [loanError, setLoanError] = useState('')
    const [borrowing, setBorrowing] = useState(false)

    useEffect(() => {
        fetch(base + 'api/session', { credentials: 'include' })
            .then(response => setLoggedIn(response.status === 200))
            .catch(() => setLoggedIn(false))
    }, [])

    useEffect(() => {
        fetch(`${base}api/books/${bookId}`, {
            credentials: 'include'
        })
            .then(response => response.json())
            .then(data => setBook(data[0]))
            .catch(error => console.error('Erreur:', error));

        fetch(base+'api/users/user-role', {
            credentials: 'include'
        })
            .then(response => response.json())
            .then(data => setUserRole(data.role))
            .catch(error => setUserRole('Guest'));
    }, [bookId]);

    const handleBack = () => {
        navigate('/books');
    };

    const handleEdit = () => {
        navigate(`/edit_book/${bookId}`);
    };

    const handleDelete = () => {
        console.log('Supprimer le livre:', bookId);
    };

    const handleBorrow = async (e) => {
        e.preventDefault()
        setLoanError('')
        setBorrowing(true)
        try {
            const response = await fetch(base + 'api/loans', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ id_livre: book.id, date_retour_prevue: returnDate })
            })
            if (response.ok) {
                navigate('/loans')
                return
            }
            const data = await response.json().catch(() => ({}))
            setLoanError(data.message || "L'emprunt a échoué.")
        } catch {
            setLoanError("L'emprunt a échoué (serveur injoignable).")
        } finally {
            setBorrowing(false)
        }
    }

    if (!book) {
        return <p>Livre non trouvé</p>;
    }

    return (
        <div className="container">
            <div className="details">
                <h3>{book.titre}</h3>
                <img className="book-image" src={book.photo_url} alt={book.titre} />
                <p>Auteur : {book.auteur}</p>
                <p>Année de publication : {book.date_publication}</p>
                <p>ISBN : {book.isbn}</p>
                <p>URL de l'image : {book.photo_url}</p>
                <p>Statut : <strong>{book.statut}</strong></p>
            </div>
            <div className="loan-box">
                <h4>Emprunter ce livre</h4>
                {book.statut !== 'disponible' ? (
                    <p>Ce livre est actuellement emprunté. Il n'est pas disponible.</p>
                ) : !loggedIn ? (
                    <p>Vous devez être connecté pour emprunter ce livre. <Link to="/login">Connexion</Link></p>
                ) : (
                    <form className="loan-form" onSubmit={handleBorrow}>
                        <label>
                            Date de retour prévue (30 jours maximum)
                            <input
                                type="date"
                                value={returnDate}
                                min={dateInDays(0)}
                                max={dateInDays(MAX_LOAN_DAYS)}
                                onChange={(e) => setReturnDate(e.target.value)}
                                required
                            />
                        </label>
                        <button type="submit" disabled={borrowing}>
                            {borrowing ? 'Emprunt…' : 'Emprunter'}
                        </button>
                    </form>
                )}
                {loanError && <p className="loan-message loan-error" role="alert">{loanError}</p>}
            </div>
            <div className="back-button">
                <button onClick={handleBack}>Retour à la liste des livres</button>
                {userRole === 'admin' && (
                    <>
                        <button onClick={handleEdit}>Modifier le livre</button>
                        <button onClick={handleDelete}>Supprimer le livre</button>
                    </>
                )}
            </div>
        </div>
    );
};

export default BookDetails