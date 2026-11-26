import React from 'react';
import { Clock, MapPin, Package } from 'lucide-react';
import { CuratedLot, SIZE_LABELS, formatEuro, timeLeft } from '../../services/curatedLots';

export const LotCard: React.FC<{ lot: CuratedLot; onClick: () => void }> = ({ lot, onClick }) => {
  const left = timeLeft(lot.closesAt);
  return (
    <button
      onClick={onClick}
      className="group text-left bg-white border border-gray-200 rounded-3xl overflow-hidden hover:shadow-xl hover:shadow-orange-100/60 hover:border-orange-300 transition-all flex flex-col"
    >
      <div className="relative aspect-[4/3] bg-gray-100 overflow-hidden">
        {lot.images?.[0] ? (
          <img src={lot.images[0]} alt={lot.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-300">
            <Package size={48} />
          </div>
        )}
        {left && (
          <span
            className={`absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black shadow ${
              left.closed ? 'bg-gray-800 text-white' : left.urgent ? 'bg-red-600 text-white' : 'bg-white text-gray-900'
            }`}
          >
            <Clock size={12} /> {left.closed ? 'Terminé' : `Fin dans ${left.label}`}
          </span>
        )}
        <span className="absolute top-3 right-3 bg-gray-900/80 text-white text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full">
          {SIZE_LABELS[lot.size] || 'Colis'}
        </span>
      </div>
      <div className="p-5 flex flex-col gap-3 flex-1">
        <p className="text-xs font-bold text-gray-500 flex items-center gap-1.5">
          <MapPin size={12} /> {lot.location || 'Europe'} · via {lot.platform}
        </p>
        <h3 className="font-black text-gray-900 text-lg leading-snug line-clamp-2 group-hover:text-orange-600 transition-colors">{lot.title}</h3>
        {lot.whyGoodDeal && <p className="text-sm text-gray-600 line-clamp-2">{lot.whyGoodDeal}</p>}
        <div className="mt-auto flex items-end justify-between pt-2 border-t border-gray-100">
          <div>
            <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">Enchère actuelle</p>
            <p className="text-xl font-black text-gray-900">{lot.currentBid != null ? formatEuro(lot.currentBid) : '—'}</p>
          </div>
          {lot.estimatedValue != null && (
            <div className="text-right">
              <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">Valeur estimée</p>
              <p className="text-sm font-bold text-green-700">{formatEuro(lot.estimatedValue)}</p>
            </div>
          )}
        </div>
      </div>
    </button>
  );
};
