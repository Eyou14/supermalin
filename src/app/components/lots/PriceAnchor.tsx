import React from 'react';
import { TrendingDown } from 'lucide-react';
import { CuratedLot, formatEuro } from '../../services/curatedLots';

/**
 * Ancrage commercial : met le prix maximum tout compris en regard de la valeur estimée du lot.
 * Le client juge le service par rapport à l'économie réalisée, pas par rapport à l'enchère seule.
 */
export const PriceAnchor: React.FC<{ lot: Pick<CuratedLot, 'estimatedValue'>; total: number; compact?: boolean }> = ({ lot, total, compact }) => {
  const value = lot.estimatedValue ?? 0;
  if (!value || total <= 0 || total >= value) return null;
  const saving = value - total;
  const pct = Math.round((saving / value) * 100);
  return (
    <div className={`rounded-2xl bg-emerald-50 border border-emerald-200 ${compact ? 'p-3' : 'p-4'} flex items-start gap-3`}>
      <TrendingDown size={20} className="text-emerald-600 shrink-0 mt-0.5" />
      <div className="text-sm text-emerald-900">
        <p className="font-black">
          Au moins {formatEuro(saving)} sous la valeur estimée <span className="text-emerald-700">(−{pct} %)</span>
        </p>
        <p className="text-emerald-800/80 text-xs mt-0.5">
          Valeur estimée du lot {formatEuro(value)} · votre prix maximum, livré chez vous : {formatEuro(total)}. Si l’enchère s’arrête plus bas, vous gagnez encore plus.
        </p>
      </div>
    </div>
  );
};
