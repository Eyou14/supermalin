import React from 'react';
import { BadgeEuro, Gavel, Handshake, Zap } from 'lucide-react';
import { motion } from 'motion/react';

/**
 * Ce qu'on gagne à acheter sur le site plutôt que sur les marketplaces.
 * ⚠️ Ce sont des engagements commerciaux : à garder vrais dans la pratique.
 */
const PERKS = [
  {
    icon: BadgeEuro,
    title: 'Le meilleur prix, c’est ici',
    text: 'Pas de commission de marketplace sur le site : nos prix y sont les plus bas de tous nos canaux de vente.',
  },
  {
    icon: Zap,
    title: 'Les arrivages en avant-première',
    text: 'Chaque nouveau lot est publié ici d’abord. Les meilleures pièces partent souvent avant d’arriver ailleurs.',
  },
  {
    icon: Gavel,
    title: 'Nos enchères maison',
    text: 'Misez sur nos lots au prix que vous voulez, ou achetez immédiatement quand l’option est proposée.',
  },
  {
    icon: Handshake,
    title: 'Retrait gratuit',
    text: 'Récupérez votre commande sur rendez-vous à Chauconin-Neufmontiers (77), sans frais de port.',
  },
];

export const SiteExclusives: React.FC = () => (
  <section className="container mx-auto px-4">
    <div className="max-w-2xl mb-10">
      <p className="text-orange-600 font-black text-sm tracking-[0.18em] uppercase mb-3">Exclusivités du site</p>
      <h2 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight">
        Vous nous connaissez peut-être déjà ailleurs.
        <span className="text-gray-400"> Ici, c’est mieux.</span>
      </h2>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
      {PERKS.map((perk, idx) => (
        <motion.div
          key={perk.title}
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ delay: idx * 0.08, duration: 0.45 }}
          className="group bg-white border border-gray-200 rounded-3xl p-6 hover:border-orange-300 hover:shadow-xl hover:shadow-orange-100/60 transition-all"
        >
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mb-5 group-hover:bg-orange-600 group-hover:text-white transition-colors">
            <perk.icon size={22} />
          </div>
          <h3 className="font-black text-lg text-gray-900 mb-2 leading-snug">{perk.title}</h3>
          <p className="text-gray-600 text-sm leading-relaxed">{perk.text}</p>
        </motion.div>
      ))}
    </div>
  </section>
);
