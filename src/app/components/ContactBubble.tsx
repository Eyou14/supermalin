import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Mail, MessageCircle, Phone, X } from 'lucide-react';

/**
 * Bouton « Une question ? » : remplace l'ancien faux chat automatique.
 * Il propose de vrais moyens de contact, et ne s'affiche pas dans l'admin.
 */
export const ContactBubble: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  if (pathname.startsWith('/admin') || pathname.startsWith('/checkout')) return null;

  return (
    // bottom-20 sur mobile : au-dessus de la barre de navigation du bas
    <div className="fixed right-4 bottom-20 md:bottom-6 z-40 flex flex-col items-end gap-2">
      {open && (
        <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 p-4 w-64 space-y-2">
          <p className="font-black text-gray-900">Une question ?</p>
          <p className="text-xs text-gray-500 mb-1">On vous répond en général dans la journée.</p>
          <button
            onClick={() => { setOpen(false); navigate('/contact'); }}
            className="w-full flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-3 py-2.5 rounded-xl text-sm font-bold"
          >
            <MessageCircle size={16} /> Écrire un message
          </button>
          <a href="mailto:contact@supermalin.fr" className="w-full flex items-center gap-2 bg-gray-50 hover:bg-gray-100 px-3 py-2.5 rounded-xl text-sm font-bold text-gray-700">
            <Mail size={16} /> contact@supermalin.fr
          </a>
          <a href="tel:0977454776" className="w-full flex items-center gap-2 bg-gray-50 hover:bg-gray-100 px-3 py-2.5 rounded-xl text-sm font-bold text-gray-700">
            <Phone size={16} /> 09 77 45 47 76
          </a>
        </div>
      )}
      <button
        onClick={() => setOpen(!open)}
        aria-label={open ? 'Fermer' : 'Une question ?'}
        className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-orange-600 hover:bg-orange-700 text-white shadow-xl shadow-orange-900/20 flex items-center justify-center transition-transform hover:scale-105"
      >
        {open ? <X size={22} /> : <MessageCircle size={22} />}
      </button>
    </div>
  );
};
