import React, { useEffect, useState } from 'react';
import { Bell, Check, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { projectId, publicAnonKey } from '/utils/supabase/info';
import { getSource } from '../../utils/source';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

const INTERESTS = [
  { id: 'arrivages', label: 'Nouveaux arrivages' },
  { id: 'encheres', label: 'Enchères maison' },
  { id: 'achat-assiste', label: 'Lots à saisir aux enchères' },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const AlertsSignup: React.FC = () => {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [interests, setInterests] = useState<string[]>(['arrivages']);
  const [website, setWebsite] = useState(''); // champ piège anti-robots, invisible
  const [status, setStatus] = useState<'idle' | 'loading' | 'done'>('idle');

  // Arrivée via un lien /#alertes : on fait défiler jusqu'au formulaire
  useEffect(() => {
    if (window.location.hash === '#alertes') {
      setTimeout(() => document.getElementById('alertes')?.scrollIntoView({ behavior: 'smooth' }), 400);
    }
  }, []);

  // Le bloc « Achat assisté » pré-coche l'intérêt correspondant
  useEffect(() => {
    const onInterest = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setInterests((prev) => (prev.includes(id) ? prev : [...prev, id]));
    };
    window.addEventListener('supermalin:interest', onInterest);
    return () => window.removeEventListener('supermalin:interest', onInterest);
  }, []);

  const toggle = (id: string) =>
    setInterests((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) {
      toast.error('Adresse e-mail invalide');
      return;
    }
    if (interests.length === 0) {
      toast.error('Choisissez au moins un type d’alerte');
      return;
    }
    setStatus('loading');
    try {
      const res = await fetch(`${API_URL}/alerts/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${publicAnonKey}` },
        body: JSON.stringify({ email: cleanEmail, firstName: firstName.trim(), interests, website, source: getSource() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Inscription impossible');
      }
      setStatus('done');
    } catch (err: any) {
      toast.error(err.message || 'Inscription impossible, réessayez plus tard');
      setStatus('idle');
    }
  };

  return (
    <section id="alertes" className="scroll-mt-24 container mx-auto px-4">
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 p-8 md:p-12">
        <div
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '22px 22px' }}
        />
        <div className="relative grid lg:grid-cols-2 gap-10 items-center">
          <div className="text-white">
            <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-6">
              <Bell size={26} />
            </div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight mb-4">
              Les bonnes affaires partent vite. Soyez le premier prévenu.
            </h2>
            <p className="text-white/90 text-lg leading-relaxed">
              Un e-mail dès qu’un nouveau lot arrive, avant sa mise en vente ailleurs. Pas de spam, et un lien de
              désinscription dans chaque message.
            </p>
          </div>

          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-2xl shadow-orange-900/20">
            {status === 'done' ? (
              <div className="text-center py-6">
                <div className="w-14 h-14 rounded-full bg-green-100 text-green-600 flex items-center justify-center mx-auto mb-4">
                  <Check size={28} />
                </div>
                <p className="font-black text-xl text-gray-900 mb-2">C’est noté !</p>
                <p className="text-gray-600">Vous recevrez nos prochaines alertes à <strong>{email.trim().toLowerCase()}</strong>.</p>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4" noValidate>
                <div className="grid sm:grid-cols-[0.8fr_1.2fr] gap-3">
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Prénom (facultatif)"
                    autoComplete="given-name"
                    maxLength={60}
                    className="w-full border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl px-4 py-3 font-medium"
                  />
                  <div className="relative">
                    <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="votre@email.fr"
                      autoComplete="email"
                      className="w-full border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl pl-11 pr-4 py-3 font-medium"
                    />
                  </div>
                </div>

                {/* Champ piège : les humains ne le voient pas */}
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="hidden"
                  aria-hidden="true"
                />

                <fieldset>
                  <legend className="text-sm font-bold text-gray-700 mb-2">Je veux être alerté pour :</legend>
                  <div className="flex flex-wrap gap-2">
                    {INTERESTS.map((it) => {
                      const active = interests.includes(it.id);
                      return (
                        <button
                          type="button"
                          key={it.id}
                          onClick={() => toggle(it.id)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-bold border-2 transition-all ${
                            active
                              ? 'bg-orange-600 border-orange-600 text-white'
                              : 'bg-white border-gray-200 text-gray-600 hover:border-orange-300'
                          }`}
                        >
                          {active && <Check size={14} />}
                          {it.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <button
                  type="submit"
                  disabled={status === 'loading'}
                  className="w-full bg-gray-900 hover:bg-black disabled:opacity-60 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                >
                  {status === 'loading' ? <Loader2 size={18} className="animate-spin" /> : <Bell size={18} />}
                  M’alerter des bonnes affaires
                </button>

                <p className="text-xs text-gray-500 leading-relaxed">
                  En vous inscrivant, vous acceptez de recevoir nos alertes par e-mail. Désinscription en un clic à tout
                  moment. Voir notre{' '}
                  <a href="/politique-confidentialite" className="underline hover:text-orange-600">politique de confidentialité</a>.
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
