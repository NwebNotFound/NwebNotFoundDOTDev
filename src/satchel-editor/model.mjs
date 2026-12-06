export const TIERS = ['C', 'UC', 'R', 'S', 'SR', 'SSR', 'SSR+'];
export const KINDS = { permanent: 'Dauerhaft', daily: 'Tagesthema', weekly: 'Wochenbanner' };
export const PPM = 1_000_000;
const FACTORS = [100, 115, 135, 165, 210, 280, 360];
const BANDS = [[10, 260], [25, 420], [55, 670], [110, 910], [160, 1100], [250, 1210], [420, 1335]];
const MAX_PRICE = Math.floor(Number.MAX_SAFE_INTEGER / (10 * 100));

export function percentToPpm(text) {
  const match = /^(\d{1,3})(?:[.,](\d{1,4}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 10_000 + Number((match[2] ?? '').padEnd(4, '0')) : NaN;
}

export function tenPrice(costCents, discountPpm) {
  return Number(BigInt(costCents) * 10n * BigInt(PPM - discountPpm) / BigInt(PPM));
}

export function rawValue(item, quantity) {
  return item.base * quantity + item.enchantments + item.ability;
}

export function suggestedTier(item, quantity = 1) {
  if (item.rarity) return item.rarity;
  const raw = rawValue(item, quantity);
  let nearest = 0;
  let distance = Infinity;
  for (const [index, [min, max]] of BANDS.entries()) {
    if (raw >= min && raw <= max) return TIERS[index];
    const current = Math.min(Math.abs(raw - min), Math.abs(raw - max));
    if (current < distance) {
      nearest = index;
      distance = current;
    }
  }
  return TIERS[nearest];
}

function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function calendarDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(text + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === text ? date : null;
}

export function validateDraft(draft, items) {
  const errors = [];
  if (typeof draft.name !== 'string' || !draft.name.trim() || draft.name.length > 80) errors.push('Name: 1–80 Zeichen.');
  if (!Object.hasOwn(KINDS, draft.kind)) errors.push('Ungültige Beutelart.');
  if (!integer(draft.price, 1, MAX_PRICE)) errors.push('Der Preis muss eine positive ganze CP-Zahl sein.');
  if (!integer(draft.discount, 0, 500_000)) errors.push('Der 10er-Rabatt muss zwischen 0 und 50 % liegen.');
  if (draft.kind !== 'permanent') {
    const start = calendarDate(draft.start);
    const end = calendarDate(draft.end);
    if (!start || !end || start >= end) errors.push('Der Zeitraum braucht ein gültiges Start- und späteres Enddatum.');
    else if (draft.kind === 'weekly' && (start.getUTCDay() !== 1 || end.getUTCDay() !== 1)) {
      errors.push('Wochenbanner beginnen und enden montags um 18:00 Uhr (Europe/Berlin).');
    }
  }
  const weights = TIERS.map(tier => draft.odds[tier]);
  if (!weights.every(weight => integer(weight, 0, PPM)) || weights.reduce((sum, weight) => sum + weight, 0) !== PPM) {
    errors.push('Die sieben Quoten müssen zusammen genau 100 % ergeben.');
  }

  const seen = new Set();
  for (const entry of draft.pool) {
    const item = items.get(entry.item);
    const sourceAllowed = entry.source === '' || item?.groups.includes(entry.source);
    if (!item || item.version !== entry.version || !sourceAllowed || seen.has(entry.item)) {
      errors.push('Der Pool enthält eine unbekannte, doppelte oder veraltete Item-Version.');
    }
    seen.add(entry.item);
    if (!TIERS.includes(entry.tier) || (item?.rarity && item.rarity !== entry.tier)) errors.push('Die Stufe passt nicht zur Item-Version.');
    if (!integer(entry.weight, 1, 2_147_483_647) || !integer(entry.quantity, 1, item?.stack ?? 0)) {
      errors.push(`${item?.name ?? 'Item'}: Gewicht und Menge müssen gültige ganze Zahlen sein.`);
    }
  }
  for (const tier of TIERS) {
    if (draft.pool.some(row => row.tier === tier) !== (draft.odds[tier] > 0)) {
      errors.push(`${tier}: Eine Stufe mit Items braucht eine positive Quote und umgekehrt.`);
    }
  }
  return [...new Set(errors)];
}

export function balanceZone(ratio) {
  if (ratio >= 1) return 'zu stark';
  if (ratio >= .85) return 'grenzwertig';
  if (ratio >= .55) return 'passt';
  if (ratio >= .40) return 'dünn';
  return 'zu schwach';
}

export function analyzeDraft(draft, items) {
  const totals = new Map(TIERS.map(tier => [tier, 0]));
  for (const row of draft.pool) totals.set(row.tier, totals.get(row.tier) + row.weight);
  const rows = draft.pool.map(row => {
    const item = items.get(row.item);
    const index = TIERS.indexOf(row.tier);
    const raw = rawValue(item, row.quantity);
    const [min, max] = BANDS[index];
    const value = Math.round(raw * FACTORS[index] / 100);
    const chance = draft.odds[row.tier] / PPM * row.weight / totals.get(row.tier);
    const fit = raw < min ? 'ITEM_UNDER_TIER' : raw > max ? 'ITEM_OVER_TIER' : '';
    return { ...row, value, chance, fit };
  });
  const ev = rows.reduce((sum, row) => sum + row.value * row.chance, 0);
  const ratio = ev / draft.price;
  const ten = tenPrice(draft.price * 100, draft.discount);
  const warnings = rows.flatMap(row => {
    const item = items.get(row.item);
    const name = item.name;
    return [
      row.fit && { code: row.fit, item: row.item, text: `${name} ist für ${row.tier} ${row.fit === 'ITEM_OVER_TIER' ? 'zu stark' : 'zu schwach'}.` },
      row.value * row.chance > .25 * ev && { code: 'VALUE_CONCENTRATION', item: row.item, text: `${name} liefert mehr als 25 % des erwarteten Werts.` },
      item.maxBankSellCents * row.quantity > Math.min(draft.price * 100, ten / 10) &&
        { code: 'RESALE_LOOP', item: row.item, text: `${name}: Der geschätzte Verkaufserlös aus Wachstum übersteigt den günstigsten Zugpreis.` },
    ].filter(Boolean);
  });
  if (ratio >= 1) warnings.push({ code: 'EV_TOO_HIGH', text: 'Der erwartete Wert entspricht mindestens dem Zugpreis.' });
  else if (balanceZone(ratio) !== 'passt') warnings.push({ code: 'EV_BALANCE', text: `Balance für einen Zug: ${balanceZone(ratio)}.` });
  if (draft.odds['SSR+'] > 5000) warnings.push({ code: 'SSR_PLUS_TOO_COMMON', text: 'SSR+ liegt über 0,50 %.' });
  if (draft.odds.SSR > 30_000) warnings.push({ code: 'SSR_TOO_COMMON', text: 'SSR liegt über 3,00 %.' });
  return { rows, totals, ev, ratio, tenRatio: ev * 1000 / ten, warnings };
}

export function simulate(draft, analysis, count, random = Math.random) {
  const tiers = TIERS.filter(tier => draft.odds[tier] > 0);
  const pools = new Map(tiers.map(tier => [tier, analysis.rows.filter(row => row.tier === tier)]));
  const distribution = Object.fromEntries(TIERS.map(tier => [tier, 0]));
  const values = [];
  function pick(rows, point, weight) {
    return rows.find(row => (point -= weight(row)) < 0);
  }
  for (let i = 0; i < count; i++) {
    const tier = pick(tiers, random() * PPM, name => draft.odds[name]);
    const entry = pick(pools.get(tier), random() * analysis.totals.get(tier), row => row.weight);
    distribution[tier]++;
    values.push(entry.value);
  }
  values.sort((a, b) => a - b);
  return { distribution, median: values[Math.ceil(count * .5) - 1], p90: values[Math.ceil(count * .9) - 1] };
}
