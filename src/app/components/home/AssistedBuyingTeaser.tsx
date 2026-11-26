import React from 'react';
import { ArrowRight, Link2, Gavel, Truck } from 'lucide-react';

const STEPS = [
  { icon: Link2, title: 'Vous repérez un lot', text: 'Sur Troostwijk, Vavato ou Auctim, envoyez-nous le lien et votre enchère maximum.' },
  { icon: Gavel, title: 'On enchérit pour vous', text: 'On valide votre budget, on place l’enchère. Lot perdu : vous êtes remboursé.' },
  { icon: Truck, title: 'On livre chez vous', text: 'Enlèvement sur place, transport et livraison à domicile : on gère tout.' },
];

export const AssistedBuyingTeaser: React.FC = () => {
  const goToAlerts = () => {
    const el = document.getElementById('alertes');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.dispatchEvent(new CustomEvent('supermalin:interest', { detail: 'achat-assiste' }));
  };

  return (
    <section className="container mx-auto px-4">
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-gray-900 via-gray-900 to-gray-800 p-8 md:p-12">
        <div className="absolute -right-20 -top-20 w-80 h-80 bg-orange-600/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative grid lg:grid-cols-[0.9fr_1.1fr] gap-10 items-center">
          <div>
            <span className="inline-block bg-orange-500 text-white text-xs font-black uppercase tracking-widest px-3 py-1 rounded-full mb-5">
              Bientôt
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-white tracking-tight mb-4">
              Un lot vous plaît aux enchères ?
              <span className="text-orange-400"> On enchérit pour vous.</span>
            </h2>
            <p className="text-gray-300 leading-relaxed mb-8">
              Les ventes de liquidation en Belgique et aux Pays-Bas regorgent de bonnes affaires, mais il faut
              enchérir, payer, aller chercher le lot à une date imposée et le rapatrier. Bientôt, SuperMalin
              s’occupe de tout, de l’enchère jusqu’à votre porte.
            </p>
            <button
              onClick={goToAlerts}
              className="inline-flex items-center gap-2 bg-white text-gray-900 hover:bg-orange-50 px-6 py-3.5 rounded-xl font-bold transition-all hover:-translate-y-0.5"
            >
              Être prévenu du lancement
              <ArrowRight size={18} />
            </button>
          </div>

          <ol className="grid gap-4">
            {STEPS.map((step, idx) => (
              <li key={step.title} className="flex gap-4 bg-white/[0.05] border border-white/10 rounded-2xl p-5">
                <div className="shrink-0 w-11 h-11 rounded-xl bg-orange-600/20 text-orange-400 flex items-center justify-center font-black">
                  <step.icon size={20} />
                </div>
                <div>
                  <p className="text-white font-bold">
                    <span className="text-gray-500 mr-2">{idx + 1}.</span>{step.title}
                  </p>
                  <p className="text-gray-400 text-sm leading-relaxed">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
};
