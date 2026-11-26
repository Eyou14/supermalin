import React, { useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { projectId } from '/utils/supabase/info';
import { getAccessToken } from '../../services/auth';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

const AUDIENCES = [
  ['all', 'Tous les inscrits'],
  ['arrivages', 'Nouveaux arrivages'],
  ['encheres', 'Enchères maison'],
  ['achat-assiste', 'Lots à saisir'],
] as const;

const TEMPLATES = [
  {
    label: 'Nouvel arrivage',
    subject: 'Nouvel arrivage : {X} articles viennent d’arriver',
    message: 'Un nouveau lot vient d’arriver chez SuperMalin.\n\nAu programme : …\n\nComme toujours, ils sont en ligne sur le site avant nos autres canaux. Les meilleures pièces partent vite !',
    ctaUrl: 'https://supermalin.fr/nouveaux-arrivages',
    ctaLabel: 'Voir l’arrivage',
  },
  {
    label: 'Lots à saisir de la semaine',
    subject: 'Les lots à saisir de la semaine',
    message: 'Cette semaine, nous avons repéré pour vous :\n\n• …\n• …\n\nFixez votre enchère maximum, on s’occupe d’enchérir et de vous livrer.',
    ctaUrl: 'https://supermalin.fr/lots-a-saisir',
    ctaLabel: 'Voir les lots',
  },
];

export const AlertComposer: React.FC<{ subscriberCounts: Record<string, number> }> = ({ subscriberCounts }) => {
  const [form, setForm] = useState({ interest: 'all', subject: '', message: '', ctaUrl: 'https://supermalin.fr/nouveaux-arrivages', ctaLabel: 'Voir les bonnes affaires' });
  const [sending, setSending] = useState<'test' | 'real' | null>(null);
  const [campaigns, setCampaigns] = useState<any[]>([]);

  const loadCampaigns = async () => {
    const token = await getAccessToken();
    const res = await fetch(`${API_URL}/admin/alerts/campaigns`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) setCampaigns(await res.json());
  };
  useEffect(() => { loadCampaigns(); }, []);

  const send = async (test: boolean) => {
    if (!form.subject.trim() || !form.message.trim()) return toast.error('Objet et message requis');
    const count = subscriberCounts[form.interest] || 0;
    if (!test && !window.confirm(`Envoyer « ${form.subject} » à ${count} inscrit(s) ?`)) return;
    setSending(test ? 'test' : 'real');
    try {
      const token = await getAccessToken();
      const res = await fetch(`${API_URL}/admin/alerts/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...form, test }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(test ? 'E-mail de test envoyé sur votre adresse admin' : `Alerte envoyée à ${data.sent} inscrit(s) ✅`);
      if (!test) loadCampaigns();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSending(null);
    }
  };

  const input = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-orange-500/30';

  return (
    <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-black text-lg">Envoyer une alerte</p>
        <div className="flex gap-2">
          {TEMPLATES.map((t) => (
            <button key={t.label} onClick={() => setForm((f) => ({ ...f, ...t }))} className="text-xs font-bold bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-full">
              Modèle : {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid md:grid-cols-[220px_1fr] gap-3">
        <select className={input} value={form.interest} onChange={(e) => setForm({ ...form, interest: e.target.value })}>
          {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l} ({subscriberCounts[v] || 0})</option>)}
        </select>
        <input className={input} placeholder="Objet de l’e-mail" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
      </div>
      <textarea rows={7} className={input} placeholder="Votre message (texte simple, les retours à la ligne sont conservés)" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
      <div className="grid md:grid-cols-2 gap-3">
        <input className={input} placeholder="Lien du bouton (page supermalin.fr)" value={form.ctaUrl} onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })} />
        <input className={input} placeholder="Texte du bouton" value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button onClick={() => send(true)} disabled={!!sending} className="px-4 py-2.5 rounded-xl text-sm font-bold bg-gray-100 text-gray-700 flex items-center gap-2">
          {sending === 'test' && <Loader2 size={14} className="animate-spin" />} M’envoyer un test
        </button>
        <button onClick={() => send(false)} disabled={!!sending} className="px-5 py-2.5 rounded-xl text-sm font-bold bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-2">
          {sending === 'real' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Envoyer à {subscriberCounts[form.interest] || 0} inscrit(s)
        </button>
      </div>
      {campaigns.length > 0 && (
        <div className="pt-3 border-t border-gray-100">
          <p className="text-[10px] uppercase font-black text-gray-400 mb-2">Derniers envois</p>
          <ul className="space-y-1 text-sm text-gray-600">
            {campaigns.slice(0, 5).map((c) => (
              <li key={c.id}>{new Date(c.sentAt).toLocaleDateString('fr-FR')} — « {c.subject} » — {c.sent} destinataire(s)</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
