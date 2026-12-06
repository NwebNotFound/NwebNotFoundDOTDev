// Synthetic catalog. The base, enchantment and ability components stand in for a validated catalog projection.
const vanilla = (id, name, category, groups, base, maxBankSellCents = 0) => ({
  id, version: 1, material: id, name, category, groups, base, stack: 64,
  enchantments: 0, ability: 0, maxBankSellCents,
});
const gear = (id, material, name, rarity, base, enchantments, ability) => ({
  id, version: 1, material, name, rarity, category: 'Ausrüstung', groups: [], stack: 1,
  base, enchantments, ability, maxBankSellCents: 0,
});
export const catalog = [
  vanilla('coal', 'Kohle', 'Materialien', ['Erze & Barren'], 4),
  vanilla('copper_ingot', 'Kupferbarren', 'Materialien', ['Erze & Barren'], 4),
  vanilla('iron_ingot', 'Eisenbarren', 'Materialien', ['Erze & Barren'], 5),
  vanilla('gold_ingot', 'Goldbarren', 'Materialien', ['Erze & Barren'], 18),
  vanilla('redstone', 'Redstone', 'Materialien', ['Erze & Barren'], 8),
  vanilla('lapis_lazuli', 'Lapislazuli', 'Materialien', ['Erze & Barren'], 7),
  vanilla('diamond', 'Diamant', 'Materialien', ['Edelsteine'], 160),
  vanilla('emerald', 'Smaragd', 'Materialien', ['Edelsteine'], 42),
  vanilla('torch', 'Fackel', 'Items', [], 4),
  vanilla('lantern', 'Laterne', 'Items', [], 12),
  vanilla('oak_log', 'Eichenstamm', 'Blöcke', ['Holz'], 4),
  vanilla('spruce_log', 'Fichtenstamm', 'Blöcke', ['Holz'], 4),
  vanilla('birch_log', 'Birkenstamm', 'Blöcke', ['Holz'], 4),
  vanilla('jungle_log', 'Tropenbaumstamm', 'Blöcke', ['Holz'], 4),
  vanilla('acacia_log', 'Akazienstamm', 'Blöcke', ['Holz'], 4),
  vanilla('cherry_log', 'Kirschstamm', 'Blöcke', ['Holz'], 4),
  vanilla('stone', 'Stein', 'Blöcke', ['Gestein'], 2),
  vanilla('deepslate', 'Tiefenschiefer', 'Blöcke', ['Gestein'], 3),
  vanilla('oak_sapling', 'Eichensetzling', 'Materialien', ['Holz'], 2, 650),
  gear('crown', 'netherite_helmet', 'Krone der Tiefe', 'SSR+', 480, 48, 80),
  gear('netherite-pickaxe', 'netherite_pickaxe', 'Netheritspitzhacke', 'SSR', 480, 46, 118),
  gear('diamond-pickaxe', 'diamond_pickaxe', 'Diamantspitzhacke', 'SR', 480, 30, 153),
  gear('miner-helmet', 'iron_helmet', 'Grubenlicht-Helm', 'S', 25, 0, 29),
  gear('iron-pickaxe', 'iron_pickaxe', 'Eisenspitzhacke', 'R', 15, 16, 107),
];

export const example = {
  name: "Miner’s Delight",
  kind: 'weekly',
  start: '2026-11-09',
  end: '2026-11-16',
  price: 400,
  discount: 100_000,
  odds: { C: 350_000, UC: 280_000, R: 200_000, S: 100_000, SR: 45_000, SSR: 20_000, 'SSR+': 5_000 },
  pool: [
    ['crown', 'SSR+', 1, 1], ['netherite-pickaxe', 'SSR', 1, 1],
    ['diamond-pickaxe', 'SR', 1, 1], ['diamond', 'SR', 1, 6, 'Edelsteine'],
    ['miner-helmet', 'S', 1, 1], ['emerald', 'R', 1, 6, 'Edelsteine'], ['iron-pickaxe', 'R', 1, 1],
    ['iron_ingot', 'UC', 1, 8, 'Erze & Barren'], ['gold_ingot', 'UC', 1, 4, 'Erze & Barren'],
    ['redstone', 'UC', 1, 16, 'Erze & Barren'], ['lapis_lazuli', 'UC', 1, 12, 'Erze & Barren'],
    ['coal', 'C', 1, 16, 'Erze & Barren'], ['copper_ingot', 'C', 1, 8, 'Erze & Barren'],
    ['torch', 'C', 1, 16], ['lantern', 'C', 1, 8],
  ].map(([item, tier, weight, quantity, source = '']) => ({ item, version: 1, tier, weight, quantity, source })),
};
