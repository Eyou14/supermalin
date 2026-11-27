import React, { useState, useEffect } from "react";
import { ArrowRight, Bell, Camera, Gavel, Package, RotateCcw, ShieldCheck, Sparkles, Truck } from "lucide-react";
import { motion } from "motion/react";
import { projectId, publicAnonKey } from '/utils/supabase/info';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

/** Texte affiché si aucun message n'est configuré dans l'admin (Personnalisation). */
const DEFAULT_BANNER = 'Nouveaux lots chaque semaine';

/** Les 3 étapes illustrées à droite du hero : d'où viennent les bonnes affaires. */
const LOT_JOURNEY = [
  {
    icon: Gavel,
    step: '01',
    title: 'Lot remporté aux enchères',
    text: 'Liquidations, fins de série, surplus d’entreprises en Europe',
    tone: 'from-orange-500 to-amber-500',
  },
  {
    icon: Camera,
    step: '02',
    title: 'Trié et photographié',
    text: 'Photos réelles, état décrit honnêtement',
    tone: 'from-sky-500 to-blue-600',
  },
  {
    icon: Sparkles,
    step: '03',
    title: 'En ligne ici en premier',
    text: 'Avant nos autres canaux, au meilleur prix',
    tone: 'from-emerald-500 to-green-600',
  },
];

const TRUST = [
  { icon: Camera,      label: 'Photos réelles',    sub: 'État décrit lot par lot' },
  { icon: ShieldCheck, label: 'Paiement sécurisé', sub: 'Stripe — CB, Apple Pay' },
  { icon: Truck,       label: 'Livraison offerte', sub: 'Dès 50 € d’achat' },
  { icon: RotateCcw,   label: 'Retours 14 jours',  sub: 'Satisfait ou remboursé' },
];

export const Hero = ({ onNavigate }: { onNavigate: (page: string) => void }) => {
  const [banner, setBanner] = useState({ message1: DEFAULT_BANNER, message2: '' });

  useEffect(() => {
    const loadBannerMessages = async () => {
      try {
        const response = await fetch(`${API_URL}/sections`, {
          headers: { 'Authorization': `Bearer ${publicAnonKey}` }
        });
        if (response.ok) {
          const config = await response.json();
          setBanner({
            message1: config.bannerMessage1 || DEFAULT_BANNER,
            message2: config.bannerMessage2 || '',
          });
        }
      } catch (error) {
        console.error('Error loading banner messages:', error);
      }
    };
    loadBannerMessages();
  }, []);

  const scrollToAlerts = () => {
    document.getElementById('alertes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="relative bg-gray-950 overflow-hidden">
      {/* Fond : halos + trame discrète */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute -top-24 -left-24 w-[28rem] h-[28rem] bg-orange-600/25 rounded-full blur-3xl" />
        <div className="absolute bottom-[-8rem] right-[-4rem] w-[26rem] h-[26rem] bg-amber-500/10 rounded-full blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
      </div>

      <div className="container mx-auto px-4 relative z-10 pt-12 pb-14 md:pt-20 md:pb-20">
        <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-12 lg:gap-16 items-center">
          {/* Colonne texte */}
          <div>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 bg-orange-500/10 border border-orange-400/25 text-orange-300 px-4 py-1.5 rounded-full text-sm font-bold mb-6"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-orange-400" />
              </span>
              <span>{banner.message1}</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="text-4xl md:text-6xl font-black text-white leading-[1.05] tracking-tight mb-6"
            >
              Les liquidations européennes,{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-400 via-amber-300 to-orange-500">
                à prix SuperMalin.
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="text-gray-300 text-base md:text-xl leading-relaxed mb-7 md:mb-9 max-w-xl"
            >
              Nous remportons des lots aux enchères professionnelles : fins de série, surplus,
              liquidations d’entreprises. On trie, on vérifie, on photographie.{" "}
              <span className="text-white font-semibold">Vous, vous faites la bonne affaire.</span>
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.3 }}
              className="flex flex-col sm:flex-row gap-3 mb-8 md:mb-12"
            >
              <button
                onClick={() => onNavigate('new-arrivals')}
                className="bg-orange-600 hover:bg-orange-500 text-white px-7 py-4 rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-all hover:-translate-y-0.5 shadow-lg shadow-orange-900/40"
              >
                <Package size={18} />
                Voir les arrivages
                <ArrowRight size={18} />
              </button>
              <button
                onClick={scrollToAlerts}
                className="bg-white/5 hover:bg-white/10 text-white border border-white/15 px-7 py-4 rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-all"
              >
                <Bell size={17} className="text-orange-400" />
                Être alerté des nouveaux lots
              </button>
            </motion.div>

            <motion.ul
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5, duration: 0.7 }}
              className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-5"
            >
              {TRUST.map((item) => (
                <li key={item.label} className="flex flex-col gap-1.5">
                  <item.icon className="text-orange-400" size={20} />
                  <p className="text-white font-bold text-sm">{item.label}</p>
                  <p className="text-gray-500 text-xs">{item.sub}</p>
                </li>
              ))}
            </motion.ul>
          </div>

          {/* Colonne visuelle : le parcours d'un lot (ordinateur seulement, pour raccourcir le haut de page sur mobile) */}
          <div className="relative hidden lg:block">
            <div className="absolute -inset-6 bg-gradient-to-br from-orange-500/10 to-transparent rounded-[2.5rem] blur-2xl pointer-events-none" />
            <div className="relative space-y-4">
              {LOT_JOURNEY.map((item, idx) => (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, x: 30 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.25 + idx * 0.15, duration: 0.55, ease: 'easeOut' }}
                  className={`flex items-center gap-4 bg-white/[0.06] backdrop-blur-sm border border-white/10 rounded-2xl p-4 md:p-5 ${
                    idx === 1 ? 'lg:ml-8' : idx === 2 ? 'lg:ml-16' : ''
                  }`}
                >
                  <div className={`shrink-0 w-12 h-12 rounded-xl bg-gradient-to-br ${item.tone} flex items-center justify-center shadow-lg`}>
                    <item.icon size={22} className="text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-black tracking-[0.2em] text-gray-500">ÉTAPE {item.step}</p>
                    <p className="text-white font-bold leading-snug">{item.title}</p>
                    <p className="text-gray-400 text-sm">{item.text}</p>
                  </div>
                </motion.div>
              ))}

              {banner.message2 && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.9, duration: 0.5 }}
                  className="lg:ml-24 inline-flex items-center gap-3 bg-white text-gray-900 px-4 py-3 rounded-2xl shadow-xl"
                >
                  <div className="w-8 h-8 bg-orange-100 rounded-xl flex items-center justify-center shrink-0">
                    <Package size={16} className="text-orange-600" />
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-400 font-bold uppercase tracking-widest">À la une</p>
                    <p className="text-sm font-black">{banner.message2}</p>
                  </div>
                </motion.div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
