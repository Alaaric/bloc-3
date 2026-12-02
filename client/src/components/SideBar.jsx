import React, { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './../styles/sidebar.css'
import './../styles/loans.css'
const base = import.meta.env.VITE_BASE_URL || '/'

const Sidebar = ({userT}) => {
    const [user, setUser] = useState(null);
    const [lateCount, setLateCount] = useState(0);
    const location = useLocation();

    // Nombre d'emprunts en retard de l'utilisateur connecté (rappel affiché sur toutes les pages)
    const loadLateCount = useCallback(() => {
        fetch(base+'api/loans/me', { credentials: 'include' })
            .then(response => response.ok ? response.json() : [])
            .then(loans => setLateCount(loans.filter(loan => loan.en_retard).length))
            .catch(() => setLateCount(0))
    }, [])

    // À chaque changement de page (et dès que l'utilisateur est connu)
    useEffect(() => {
        if (user?.role) loadLateCount()
        else setLateCount(0)
    }, [user, location.pathname, loadLateCount])

    // Après un emprunt ou un retour fait sans changer de page (événement émis par MyLoans)
    useEffect(() => {
        window.addEventListener('loans-changed', loadLateCount)
        return () => window.removeEventListener('loans-changed', loadLateCount)
    }, [loadLateCount])

    useEffect(() => {
        fetch(base+'api/session', {
            credentials: 'include'
        })
        .then(response => {
            if(response.status === 200) return response.json()
            else throw new Error("Account not found")
        })
        .then(data => {
            console.log(data)
            setUser(data.user)
        })
            .catch(error => setUser(null))
    }, [])
    useEffect(() => {
        console.log(userT)
        fetch(base+'api/session', {
            credentials: 'include'
        })
            .then(response => {
                if(response.status === 200) return response.json()
                else throw new Error("Account not found")
            })
            .then(data => setUser(data.user))
            .catch(error => setUser(null))
    }, [userT])

    const handleLogout = () => {
        fetch(base+'api/logout', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include'
        })
            .then(() => {
                setUser(null);
                window.location.href = '/';
            })
    }

    return (
        <nav id="sidebar">
            <ul>
                {user?.role ? (
                    <>
                        <li>Bonjour {user.email}</li>
                        <li style={{textAlign: 'right'}}><i>{user.role}</i></li>
                        <li><Link to="/books">Voir la liste des livres</Link></li>
                        <li><Link to="/loans">Mes emprunts</Link></li>
                        {lateCount > 0 && (
                            <li role="alert">
                                <Link to="/loans" className="sidebar-late">
                                    ⚠ {lateCount} livre{lateCount > 1 ? 's' : ''} en retard
                                </Link>
                            </li>
                        )}
                        <li><Link to="/profile">Mon profil</Link></li>
                        <li><button onClick={handleLogout}>Déconnexion</button></li>
                    </>
                ) : (
                    <>
                        <li><Link to="/login">Connexion</Link></li>
                        <li><Link to="/register">Inscription</Link></li>
                    </>
                )}
            </ul>
        </nav>
    )
}

export default Sidebar