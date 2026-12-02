import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
const base = import.meta.env.VITE_BASE_URL || '/'

// L'API renvoie la date sous forme d'horodatage ("2023-11-13T23:00:00.000Z") :
// on la convertit en date locale AAAA-MM-JJ, le format attendu par <input type="date">
const toInputDate = (value) => {
    const date = new Date(value)
    if (!value || isNaN(date)) return ''
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const EditBook = () => {
    const { bookId } = useParams();
    const navigate = useNavigate();
    const [book, setBook] = useState({
        cover: '',
        title: '',
        author: '',
        description: '',
        date_publication: '',
        isbn: ''
    });
    const [status, setStatus] = useState('')   // statut d'emprunt : conservé tel quel, non modifiable ici
    const [loaded, setLoaded] = useState(false)
    const [errors, setErrors] = useState([]);
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        fetch(`${base}api/books/${bookId}`, {
            credentials: 'include'
        })
            .then(response => response.json())
            .then(data => {
                // L'API renvoie un tableau [livre] ; les colonnes de la base portent des noms français
                const found = Array.isArray(data) ? data[0] : null
                if (!found) {
                    setErrors(['Livre introuvable'])
                    return
                }
                setBook({
                    cover: found.photo_url,
                    title: found.titre,
                    author: found.auteur,
                    description: found.description,
                    date_publication: toInputDate(found.date_publication),
                    isbn: found.isbn
                })
                setStatus(found.statut)
                setLoaded(true)
            })
            .catch(() => setErrors(['Impossible de charger le livre']));
    }, [bookId]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setBook(prevBook => ({
            ...prevBook,
            [name]: value
        }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setErrors([]);
        setSuccess(false);

        try {
            // Noms de champs attendus par l'API (PUT /api/books/:id)
            const response = await fetch(`${base}api/books/${bookId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    title: book.title,
                    author: book.author,
                    published_date: book.date_publication,
                    isbn: book.isbn,
                    description: book.description,
                    status,
                    photo_url: book.cover
                }),
                credentials: 'include'
            });

            if (response.ok) {
                setSuccess(true);
                setTimeout(() => navigate('/books'), 2000); // Redirect after 2 seconds
            } else {
                const errorData = await response.json().catch(() => ({}));
                setErrors(errorData.errors || ['Une erreur est survenue']);
            }
        } catch (error) {
            setErrors([error.message]);
        }
    };

    return (
        <div className="container">
            {success && <p>Le livre a été mis à jour avec succès.</p>}
            {errors.length > 0 && (
                <ul>
                    {errors.map((error, index) => (
                        <li key={index}>{error}</li>
                    ))}
                </ul>
            )}
            <form onSubmit={handleSubmit}>
                <label htmlFor="cover">URL de l'image :</label>
                <input
                    type="text"
                    name="cover"
                    value={book.cover}
                    onChange={handleChange}
                    required
                />
                <label htmlFor="title">Titre :</label>
                <input
                    type="text"
                    name="title"
                    value={book.title}
                    onChange={handleChange}
                    required
                />
                <br />
                <label htmlFor="author">Auteur :</label>
                <input
                    type="text"
                    name="author"
                    value={book.author}
                    onChange={handleChange}
                    required
                />
                <br />
                <label htmlFor="description">Description :</label>
                <textarea
                    name="description"
                    value={book.description}
                    onChange={handleChange}
                    required
                />
                <br />
                <label htmlFor="date_publication">Date de Publication :</label>
                <input
                    type="date"
                    name="date_publication"
                    value={book.date_publication}
                    onChange={handleChange}
                    required
                />
                <br />
                <label htmlFor="isbn">ISBN :</label>
                <input
                    type="text"
                    name="isbn"
                    value={book.isbn}
                    onChange={handleChange}
                    required
                />
                <br />
                <button type="submit" disabled={!loaded}>Mettre à jour le Livre</button>
            </form>
        </div>
    );
};

export default EditBook