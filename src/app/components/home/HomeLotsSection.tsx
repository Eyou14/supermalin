import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronRight, Gavel } from 'lucide-react';
import { CuratedLot, curatedLotsApi, timeLeft } from '../../services/curatedLots';
import { LotCard } from '../lots/LotCard';
import { AssistedBuyingTeaser } from './AssistedBuyingTeaser';

/** Affiche les lots à saisir en cours ; à défaut, la présentation du service. */
export const HomeLotsSection: React.FC = () => {
  const navigate = useNavigate();
  const [lots, setLots] = useState<CuratedLot[] | null>(null);

  useEffect(() => {
    curatedLotsApi
      .list()
      .then((all) => setLots(all.filter((l) => !timeLeft(l.closesAt)?.closed)))
      .catch(() => setLots([]));
  }, []);

  if (lots === null) return null;
  if (lots.length === 0) return <AssistedBuyingTeaser />;

  return (
    <section className="container mx-auto px-4">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div className="max-w-2xl">
          <p className="text-orange-600 font-black text-sm tracking-[0.18em] uppercase mb-3 flex items-center gap-2">
            <Gavel size={16} /> Lots à saisir
          </p>
          <h2 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight">
            Notre sélection aux enchères.<span className="text-gray-400"> On enchérit et on livre pour vous.</span>
          </h2>
        </div>
        <button onClick={() => navigate('/lots-a-saisir')} className="text-orange-600 font-bold flex items-center gap-2 hover:gap-3 transition-all">
          Tous les lots <ChevronRight size={20} />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {lots.slice(0, 3).map((lot) => (
          <LotCard key={lot.id} lot={lot} onClick={() => navigate(`/lots-a-saisir/${lot.id}`)} />
        ))}
      </div>
    </section>
  );
};
