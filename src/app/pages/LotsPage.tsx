import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Gavel, ShieldCheck, Truck, Undo2 } from 'lucide-react';
import { CuratedLot, curatedLotsApi, PRICING_SUMMARY } from '../services/curatedLots';
import { LotCard } from '../components/lots/LotCard';
import { useSeo } from '../utils/seo';

const HOW = [
  { icon: Gavel, title: 'Vous fixez votre enchère max', text: 'On valide votre budget ou on vous propose un montant plus réaliste.' },
  { icon: ShieldCheck, title: 'On enchérit pour vous', text: 'À votre place, sans jamais dépasser le maximum que vous avez fixé.' },
  { icon: Undo2, title: 'Lot perdu = rien à payer', text: 'Si l’enchère nous échappe, vous ne payez rien : votre carte est libérée ou remboursée intégralement.' },
  { icon: Truck, title: 'On livre chez vous', text: 'Enlèvement sur place, transport, livraison : on s’occupe de tout.' },
];

export const LotsPage: React.FC = () => {
  useSeo({ title: 'Lots à saisir aux enchères en Europe', description: 'Lots de liquidation sélectionnés sur les ventes aux enchères en Belgique et aux Pays-Bas. Nous enchérissons pour vous et livrons chez vous. Lot perdu : rien à payer.', path: '/lots-a-saisir' });
  const navigate = useNavigate();
  const [lots, setLots] = useState<CuratedLot[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    curatedLotsApi.list().then(setLots).catch(() => setLots([])).finally(() => setLoading(false));
  }, []);

  return (
    <div className="pb-20">
      <section className="bg-gray-950 relative overflow-hidden">
        <div className="absolute -top-24 -left-24 w-[26rem] h-[26rem] bg-orange-600/25 rounded-full blur-3xl pointer-events-none" />
        <div className="container mx-auto px-4 py-14 md:py-20 relative">
          <p className="text-orange-400 font-black text-sm tracking-[0.18em] uppercase mb-3">Lots à saisir</p>
          <h1 className="text-4xl md:text-5xl font-black text-white tracking-tight max-w-3xl mb-5">
            Notre sélection de lots aux enchères. <span className="text-orange-400">On enchérit et on livre pour vous.</span>
          </h1>
          <p className="text-gray-300 text-lg max-w-2xl">
            Chaque semaine, nous repérons les meilleurs lots dans les ventes de liquidation européennes. Choisissez,
            fixez votre budget, on s’occupe du reste.
          </p>
          {/* Sur mobile, les lots passent avant les explications (reprises plus bas) */}
          <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-10">
            {HOW.map((h) => (
              <div key={h.title} className="bg-white/[0.06] border border-white/10 rounded-2xl p-5">
                <h.icon size={20} className="text-orange-400 mb-3" />
                <p className="text-white font-bold mb-1">{h.title}</p>
                <p className="text-gray-400 text-sm">{h.text}</p>
              </div>
            ))}
          </div>
          <p className="hidden sm:block text-gray-500 text-xs mt-6">
            Service SuperMalin, dû seulement si le lot est remporté : {PRICING_SUMMARY}. S’ajoutent les frais de la maison de vente et la livraison, détaillés sur chaque lot.
          </p>
        </div>
      </section>

      <section className="container mx-auto px-4 pt-12">
        {loading ? (
          <div className="flex justify-center py-24">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-600" />
          </div>
        ) : lots.length === 0 ? (
          <div className="text-center py-20 max-w-md mx-auto">
            <Gavel size={44} className="text-gray-200 mx-auto mb-4" />
            <p className="font-black text-xl text-gray-900 mb-2">Prochaine sélection très bientôt</p>
            <p className="text-gray-500 mb-6">Inscrivez-vous aux alertes pour être prévenu dès qu’un lot est publié.</p>
            <button onClick={() => navigate('/#alertes')} className="bg-orange-600 hover:bg-orange-500 text-white px-6 py-3 rounded-xl font-bold">
              M’alerter
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {lots.map((lot) => (
              <LotCard key={lot.id} lot={lot} onClick={() => navigate(`/lots-a-saisir/${lot.id}`)} />
            ))}
          </div>
        )}
      </section>

      <section className="sm:hidden container mx-auto px-4 pt-10 space-y-3">
        <p className="font-black text-lg">Comment ça marche</p>
        {HOW.map((h) => (
          <div key={h.title} className="flex gap-3 bg-gray-50 rounded-2xl p-4">
            <h.icon size={20} className="text-orange-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-gray-900">{h.title}</p>
              <p className="text-gray-600 text-sm">{h.text}</p>
            </div>
          </div>
        ))}
        <p className="text-gray-500 text-xs">
          Service SuperMalin, dû seulement si le lot est remporté : {PRICING_SUMMARY}. S’ajoutent les frais de la maison de vente et la livraison, détaillés sur chaque lot.
        </p>
      </section>
    </div>
  );
};
