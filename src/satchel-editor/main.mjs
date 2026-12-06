import { TIERS, KINDS, analyzeDraft, balanceZone, percentToPpm, simulate, suggestedTier, tenPrice, validateDraft } from './model.mjs';
import { catalog, example } from '/fixtures/satchel-editor.mjs';

const editor = document.querySelector('#editor');
const status = document.querySelector('#status');
const items = new Map(catalog.map(item => [item.id, item]));
const categories = [...new Set(catalog.map(item => item.category))];
const groups = [...new Set(catalog.flatMap(item => item.groups))];
const tabs = { overview: 'Übersicht', pool: 'Pool', preview: 'Vorschau & Test', history: 'Verlauf' };
const storageKey = 'satchel-editor-fixture-v1';
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const odds = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });

let saved = { draft: structuredClone(example), history: [] };
let storageProblem = false;
try {
  const local = JSON.parse(localStorage.getItem(storageKey));
  if (local && Array.isArray(local.history) && !validateDraft(local.draft, items).length) saved = local;
} catch {
  storageProblem = true;
}

let draft = structuredClone(saved.draft);
let activeTab = 'overview';
let editing = '';
let report;
let search = '';
let category = '';
let activeGroup = '';
const selected = new Set();
const expanded = new Set(TIERS);
const encode = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const pct = ppm => odds.format(ppm / 10_000) + ' %';
const chance = fraction => pct(fraction * 1_000_000);
const cp = value => number.format(value) + ' CP';
const wp = value => number.format(value) + '\u00a0WP';
const dateLabel = value => value ? date.format(new Date(value + 'T00:00:00Z')) : '—';
const tierName = tier => tier === 'SSR+' ? 'ssrp' : tier.toLowerCase();
const badge = tier => '<span class="tier ' + tierName(tier) + '">' + tier + '</span>';
const icon = (material, size = 24) => '<img class="item-icon" src="/icons/' + material + '.png" width="' + size + '" height="' + size + '" alt="">';
const button = (action, label, attrs = '') => '<button type="button" data-action="' + action + '" ' + attrs + '>' + label + '</button>';
const option = (value, label, current) => '<option value="' + encode(value) + '"' + (value === current ? ' selected' : '') + '>' + encode(label) + '</option>';
const tierOptions = current => TIERS.map(tier => option(tier, tier, current)).join('');
const dirty = () => JSON.stringify(saved.draft) !== JSON.stringify(draft);

function tell(message) {
  status.textContent = message;
}
function input(label, name, value, attrs = '') {
  return '<label>' + label + '<input required name="' + name + '" value="' + encode(value) + '" ' + attrs + '></label>';
}
function tile(key, title, display, fields) {
  return '<section class="tile ' + key + (editing === key ? ' editing' : '') + '"><div class="tile-head"><h2>' + title + '</h2>' +
    (editing === key ? '' : button('edit', 'Bearbeiten', 'data-key="' + key + '" aria-label="' + title + ' bearbeiten"')) + '</div>' +
    (editing === key ? '<form data-form="' + key + '"><div class="fields">' + fields + '</div>' + (key === 'price' ? '<p class="mut" id="ten-preview"></p>' : '') + '<div class="form-actions">' +
      button('cancel', 'Abbrechen') + '<button type="submit">Übernehmen</button></div></form>' : display) + '</section>';
}
function frequency(tier) {
  return draft.odds[tier] ? '1 von ' + number.format(1_000_000 / draft.odds[tier]) : '—';
}
function ratioBar(value, mini = false) {
  const zones = ['zu schwach', 'dünn', 'passt', 'grenzw.', 'zu stark'];
  return '<div class="ratio-scale' + (mini ? ' compact-scale' : '') + '" aria-hidden="true">' +
    zones.map(label => '<div><i></i>' + (mini ? '' : '<small>' + label + '</small>') + '</div>').join('') +
    (Number.isFinite(value) ? '<b style="left:' + Math.min(100, value * 80) + '%"></b>' : '') + '</div>';
}
function overview(analysis) {
  const discount = pct(draft.discount);
  const ten = cp(tenPrice(draft.price * 100, draft.discount) / 100);
  const price = tile('price', 'Preis', '<dl><dt>Preis pro Zug</dt><dd>' + cp(draft.price) +
    '</dd><dt>10er-Zug</dt><dd>' + ten + ' <small>−' + discount + '</small></dd></dl>',
    input('Preis pro Zug (CP)', 'price', draft.price, 'type="number" min="1" step="1"') +
    input('Rabatt 10er-Zug (%)', 'discount', odds.format(draft.discount / 10_000), 'inputmode="decimal"'));
  const basics = tile('basics', 'Grunddaten', '<dl><dt>Name</dt><dd>' + encode(draft.name) +
    '</dd><dt>Art</dt><dd>' + KINDS[draft.kind] + '</dd><dt>Status</dt><dd>Entwurf</dd></dl>',
    input('Name', 'name', draft.name, 'maxlength="80"') +
    '<label>Art<select name="kind">' + Object.entries(KINDS).map(([key, label]) => option(key, label, draft.kind)).join('') + '</select></label>');
  const period = tile('period', 'Zeitraum', draft.kind === 'permanent' ? '<p>Dauerhaft verfügbar</p>' :
    '<div class="dates"><div><small>AB</small><strong>' + dateLabel(draft.start) + '</strong>18:00</div><span>→</span>' +
    '<div><small>BIS</small><strong>' + dateLabel(draft.end) + '</strong>18:00</div></div><p class="mut">Reset ' +
    (draft.kind === 'weekly' ? 'montags' : 'täglich') + ' um 18:00 · Europe/Berlin</p>',
    input('Beginn · 18:00', 'start', draft.start, 'type="date"') + input('Ende · 18:00', 'end', draft.end, 'type="date"'));
  const tierSum = TIERS.reduce((sum, tier) => sum + draft.odds[tier], 0);
  const split = tile('split', 'Quoten pro Stufe',
    '<p class="mut">Gesamt ' + pct(tierSum) + '</p><div class="tier-bar" aria-hidden="true">' +
    TIERS.map(tier => '<i class="' + tierName(tier) + '" style="width:' + draft.odds[tier] / 10_000 + '%"></i>').join('') +
    '</div><div class="odds-grid">' + [...TIERS].reverse().map(tier => '<div>' + badge(tier) + '<strong>' + pct(draft.odds[tier]) + '</strong></div>').join('') + '</div>',
    [...TIERS].reverse().map(tier => input(tier + ' (%)', tier, odds.format(draft.odds[tier] / 10_000), 'inputmode="decimal"')).join(''));
  const warnings = !analysis ? '<p>Behebe die Eingabefehler, um die Balance zu sehen.</p>' : analysis.warnings.map(warning =>
    '<div class="warning"><strong>' + warning.code + '</strong><p>' + encode(warning.text) + '</p>' +
    (warning.item ? button('jump', 'Im Pool ansehen', 'data-id="' + warning.item + '"') : '') + '</div>').join('');
  const balance = '<section class="tile balance"><h2>Balance</h2>' + (analysis ?
    '<div class="metrics"><div><small>EV / ZUG</small><strong>' + wp(analysis.ev) + '</strong></div>' +
    '<div><small>EV / PREIS</small><strong>' + number.format(analysis.ratio) + '</strong></div>' +
    '<div><small>EV / 10ER</small><strong>' + wp(analysis.ev * 10) + '</strong></div></div>' + ratioBar(analysis.ratio) +
    '<p class="mut">1 Zug: ' + balanceZone(analysis.ratio) + ' · 10 Züge: ' + balanceZone(analysis.tenRatio) + ' (' + number.format(analysis.tenRatio) + ')</p>' : '') + warnings + '</section>';
  const summary = '<section class="tile summary"><div class="tile-head"><h2>Pool <small>' + draft.pool.length + ' Einträge</small></h2>' +
    button('tab', 'Pool bearbeiten', 'data-key="pool"') + '</div><div class="summary-grid">' +
    [...TIERS].reverse().map(tier => {
      const entries = draft.pool.filter(row => row.tier === tier);
      return '<div>' + badge(tier) + entries.slice(0, 3).map(row => icon(items.get(row.item).material, 16)).join('') + '<strong>' + entries.length + '</strong></div>';
    }).join('') + '</div>' + (analysis ? '<h3 class="top-heading">Top im Pool</h3><div class="top-pool">' +
      [...analysis.rows].sort((a, b) => b.value * b.chance - a.value * a.chance).slice(0, 3).map(row =>
        button('jump', icon(items.get(row.item).material, 16) + ' ' + items.get(row.item).name + ' ×' + row.quantity,
          'data-id="' + row.item + '"')).join('') + '</div>' : '') + '</section>';
  return '<div class="tiles">' + price + basics + (draft.kind === 'permanent' && editing !== 'period' ?
    '<section class="tile period"><h2>Zeitraum</h2><p>Dauerhaft verfügbar</p></section>' : period) + split + balance + summary + '</div>';
}
function addList() {
  const query = search.trim().toLocaleLowerCase('de');
  const present = new Set(draft.pool.map(row => row.item));
  const matches = item => (!category || category === item.category) &&
    (!query || [item.name, item.material, ...item.groups].some(value => value.toLocaleLowerCase('de').includes(query)));
  const filtered = catalog.filter(matches);
  const groupButtons = groups.map(group => {
    if (!filtered.some(item => item.groups.includes(group))) return '';
    const members = catalog.filter(item => item.groups.includes(group));
    const missing = members.filter(item => !present.has(item.id)).length;
    return '<li' + (group === activeGroup ? ' class="active-group"' : '') + '>' + icon(members[0].material) +
      '<div>' + button('view-group', encode(group), 'class="group-name" data-key="' + encode(group) +
        '" aria-pressed="' + (group === activeGroup) + '"') + '<small>' + (members.length - missing) + ' von ' +
        members.length + ' im Pool</small></div>' +
      button('group', missing === members.length ? '+ Alle hinzufügen' : missing ? '+ ' + missing + ' fehlende' : 'Im Pool',
        'data-key="' + encode(group) + '" aria-label="' + group + ' hinzufügen (' + missing + ' Items)"' + (missing ? '' : ' disabled')) + '</li>';
  }).join('');
  const results = filtered.map(item => '<li>' + icon(item.material) + '<div><strong>' + item.name + '</strong><small>' +
    item.category + ' · ' + suggestedTier(item) + '</small></div>' + button('add', '+', 'data-id="' + item.id +
    '" aria-label="' + item.name + ' hinzufügen"' + (present.has(item.id) ? ' disabled' : '')) + '</li>').join('');
  const groupItems = catalog.filter(item => groupButtons && item.groups.includes(activeGroup));
  const membersPanel = groupItems.length ? '<h3>' + encode(activeGroup) + ' · Gruppenmitglieder</h3><ul class="group-members">' +
    groupItems.map(item => '<li' + (present.has(item.id) ? ' class="in-pool"' : '') + '>' + icon(item.material, 20) +
      '<div><strong class="item-name" title="' + encode(item.name) + '">' + encode(item.name) + '</strong><small>' + (present.has(item.id) ? 'Im Pool' : 'Noch nicht im Pool') + '</small></div>' +
      (present.has(item.id) ? '<span aria-hidden="true">✓</span>' :
        button('add', '+', 'data-id="' + item.id + '" data-group="' + encode(activeGroup) + '" aria-label="' + item.name + ' aus der Gruppe hinzufügen"')) + '</li>').join('') + '</ul>' : '';
  return (groupButtons ? '<h3>Gruppen</h3><ul>' + groupButtons + '</ul>' + membersPanel : '') +
    '<h3>Einzelne Items</h3>' + (results ? '<ul>' + results + '</ul>' : '<p>Keine passenden Items.</p>');
}
function pool(analysis) {
  const rows = new Map(analysis?.rows.map(row => [row.item, row]));
  const bulk = selected.size ? '<form data-form="bulk" class="bulk"><strong>' + selected.size +
    ' ausgewählt</strong><label>Stufe<select name="tier">' + option('', 'Beibehalten', '') + tierOptions('') + '</select></label>' +
    '<label>Gewicht<input type="number" min="1" max="2147483647" name="weight"></label>' +
    '<label>Menge<input type="number" min="1" max="64" name="quantity"></label><button>Übernehmen</button>' +
    button('bulk-remove', 'Entfernen') + '</form>' : '';
  return '<div class="pool-layout"><details class="tile picker"' + (pickerOpen ? ' open' : '') + '><summary>Items hinzufügen</summary>' +
    '<div class="picker-filters"><label>Items und Gruppen suchen<input type="search" id="search" value="' + encode(search) + '"></label>' +
    '<div class="picker-categories" role="group" aria-label="Kategorie">' + ['', ...categories].map(value =>
      button('category', encode(value || 'Alle'), 'data-key="' + encode(value) + '" aria-pressed="' +
        (value === category) + '"')).join('') + '</div></div>' +
    '<div id="add-list">' + addList() + '</div></details><section class="tile pool-list">' +
    '<div class="tile-head"><h2>Pool <small>' + draft.pool.length + ' Einträge</small></h2>' +
    button('expand', expanded.size === TIERS.length ? 'Alle einklappen' : 'Alle aufklappen') + '</div>' + bulk +
    [...TIERS].reverse().map(tier => {
      const list = draft.pool.filter(row => row.tier === tier);
      return '<details class="tier-group ' + tierName(tier) + '" data-tier="' + tier + '"' + (expanded.has(tier) ? ' open' : '') +
        '><summary>' + badge(tier) + ' <strong>' + pct(draft.odds[tier]) + '</strong> <small>' + list.length + ' Einträge</small></summary>' +
        (list.length ? list.map((row, i) => rowHtml(row, rows.get(row.item), i, list.length)).join('') :
          '<p class="mut">Keine Items in dieser Stufe.</p>') + '</details>';
    }).join('') + '</section></div>';
}
function rowHtml(row, calculated, index, length) {
  const item = items.get(row.item);
  const attrs = 'data-id="' + row.item + '"';
  return '<form class="pool-row' + (selected.has(row.item) ? ' selected-row' : '') + '" data-form="row" ' + attrs + ' id="row-' + row.item + '"><div class="row-title"><input type="checkbox" ' + attrs +
    ' data-field="selected" aria-label="' + item.name + ' auswählen"' + (selected.has(row.item) ? ' checked' : '') + '>' +
    icon(item.material, 30) + '<div><strong class="item-name" title="' + encode(item.name) + '">' +
    encode(item.name) + '</strong><small>' +
    (row.source ? 'Gruppe ' + row.source : 'Einzeln') + ' · v' + row.version + '</small></div></div>' +
    '<label>Menge<input type="number" min="1" max="' + item.stack + '" value="' + row.quantity + '" ' + attrs + ' required name="quantity"></label>' +
    '<label>Gewicht<input type="number" min="1" max="2147483647" value="' + row.weight + '" ' + attrs + ' required name="weight"></label>' +
    '<div class="row-stat"><small>Chance</small><strong>' + (calculated ? chance(calculated.chance) : '—') + '</strong></div>' +
    '<div class="row-stat"><small>Wert</small><strong>' + (calculated ? wp(calculated.value) : '—') + '</strong></div>' +
    (item.rarity ? '<div class="row-stat"><small>Stufe</small>' + badge(row.tier) + '</div>' :
      '<label>Stufe<select ' + attrs + ' name="tier">' + tierOptions(row.tier) + '</select></label>') +
    '<div class="row-actions"><button type="submit" aria-label="' + item.name + ' Übernehmen">Übernehmen</button>' +
    (index > 0 ? button('up', '↑', attrs + ' aria-label="' + item.name + ' nach oben"') : '') +
    (index < length - 1 ? button('down', '↓', attrs + ' aria-label="' + item.name + ' nach unten"') : '') +
    button('remove', '×', attrs + ' aria-label="' + item.name + ' aus dem Pool entfernen"') + '</div></form>';
}
function preview(analysis) {
  if (!analysis) return '<section class="tile"><h2>Vorschau & Test</h2><p>Behebe zuerst die Eingabefehler.</p></section>';
  return '<section class="tile"><h2>Vorschau & Test</h2><p>Lokale Simulation mit Zufallszahlen im Browser. Keine Kosten, Items oder garantierten Treffer.</p>' +
    '<div class="metrics"><div><small>EV / ZUG</small><strong>' + wp(analysis.ev) +
    '</strong></div><div><small>SSR</small><strong>' + frequency('SSR') + '</strong></div><div><small>SSR+</small><strong>' +
    frequency('SSR+') + '</strong></div></div><form data-form="simulate" class="form-actions"><label>Simulierte Züge<select name="count">' +
    [100, 1000, 10000].map(n => option(String(n), number.format(n), String(report?.count ?? 10000))).join('') +
    '</select></label><button>Simulieren</button></form>' + (report ? '<div class="test-report"><h3>Ergebnis · ' +
      number.format(report.count) + ' Züge</h3><p>Median <strong>' + wp(report.median) + '</strong> · P90 <strong>' +
      wp(report.p90) + '</strong></p><div class="odds-grid">' + [...TIERS].reverse().map(tier =>
        '<div>' + badge(tier) + '<strong>' + number.format(report.distribution[tier]) + '</strong></div>').join('') + '</div></div>' : '') +
    '<h3>Exakte Item-Chancen</h3><ul class="probabilities">' + analysis.rows.map(row => '<li>' + badge(row.tier) +
      ' <strong>' + items.get(row.item).name + '</strong><span>×' + row.quantity + '</span><span>' + chance(row.chance) + '</span></li>').join('') +
    '</ul></section>';
}
function history() {
  return '<section class="tile"><h2>Lokaler Verlauf</h2>' + (saved.history.length ?
    '<ol>' + saved.history.map(entry => '<li>' + encode(new Date(entry.at).toLocaleString('de-DE')) + ' · ' +
      encode(entry.name) + ' gespeichert</li>').join('') + '</ol>' : '<p>Noch kein Entwurf gespeichert.</p>') + '</section>';
}
function render() {
  const errors = validateDraft(draft, items);
  const analysis = errors.length ? null : analyzeDraft(draft, items);
  const view = { overview, pool, preview, history }[activeTab];
  editor.innerHTML = '<header class="satchel"><div class="satchel-head">' + icon('diamond_pickaxe', 52) +
    '<div class="satchel-name"><small>' + KINDS[draft.kind] + '</small><h2>' + encode(draft.name) + ' <span>Entwurf</span></h2><p>' +
    cp(draft.price) + ' · 10er ' + cp(tenPrice(draft.price * 100, draft.discount) / 100) + ' (−' + pct(draft.discount) + ')' +
    (draft.kind === 'permanent' ? '' : ' · ' + dateLabel(draft.start) + ' – ' + dateLabel(draft.end) + ' · 18:00') +
    ' · ' + draft.pool.length + ' Einträge</p></div>' + (analysis ? '<div class="mini-balance"><small>EV / PREIS</small> <strong>' +
    number.format(analysis.ratio) + '</strong>' + ratioBar(analysis.ratio, true) + '<small>' + analysis.warnings.length +
    (analysis.warnings.length === 1 ? ' Warnung' : ' Warnungen') + '</small></div>' : '') + '</div><nav aria-label="Ansichten">' + Object.entries(tabs).map(([key, label]) =>
      button('tab', label, 'id="tab-' + key + '" data-key="' + key + '" aria-pressed="' + (key === activeTab) + '"')).join('') +
    '</nav></header>' + (errors.length ? '<div class="notice errors" role="alert"><strong>Entwurf prüfen</strong><ul>' +
      errors.map(error => '<li>' + encode(error) + '</li>').join('') + '</ul></div>' : '') + view(analysis) +
    '<div class="save-bar"><strong>' + (dirty() ? 'Ungespeicherte Änderungen' : 'Keine ungespeicherten Änderungen') + '</strong><div>' +
    button('discard', 'Verwerfen', dirty() ? '' : 'disabled') +
    button('save', 'Entwurf speichern', 'class="primary"' + (!dirty() || errors.length ? ' disabled' : '')) + '</div></div>';
  if (editing === 'price') updateTenPreview(editor.querySelector('[data-form="price"]'));
}
function updateTenPreview(form) {
  const price = form.elements.price.valueAsNumber;
  const discount = percentToPpm(form.elements.discount.value);
  const output = form.querySelector('#ten-preview');
  if (price > 0 && Number.isSafeInteger(price * 1000) && discount >= 0 && discount <= 500_000) {
    output.textContent = '10er-Zug: ' + cp(tenPrice(price * 100, discount) / 100) + ' statt ' + cp(price * 10);
  } else {
    output.textContent = '';
  }
}
function changeTab(tab, focus = true) {
  activeTab = tab;
  editing = '';
  render();
  if (focus) document.querySelector('#tab-' + tab).focus();
}
function changed(message, focus) {
  report = undefined;
  render();
  focus?.()?.focus();
  tell(message);
}
function getRow(id) {
  return draft.pool.find(row => row.item === id);
}
function addEntries(entries, source) {
  const included = entries.filter(item => !getRow(item.id));
  for (const item of included) {
    const tier = suggestedTier(item);
    expanded.add(tier);
    draft.pool.push({ item: item.id, version: item.version, tier, weight: 1, quantity: 1, source });
  }
  changed(included.length + ' Items hinzugefügt.', () => document.querySelector('#search'));
}
function save() {
  if (!dirty() || validateDraft(draft, items).length) return;
  const next = { draft: structuredClone(draft), history: [{ at: Date.now(), name: draft.name }, ...saved.history].slice(0, 20) };
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    tell('Der Browser konnte den Entwurf nicht speichern. Deine Änderungen sind noch geöffnet.');
    return;
  }
  saved = next;
  render();
  document.querySelector('#tab-' + activeTab).focus();
  tell('Entwurf lokal gespeichert.');
}
editor.addEventListener('click', event => {
  const target = event.target.closest('button[data-action]');
  if (!target) return;
  const { action, key, id } = target.dataset;
  if (action === 'tab') changeTab(key);
  if (action === 'edit' || action === 'cancel') {
    editing = action === 'edit' ? key : '';
    render();
    document.querySelector(action === 'edit' ? '[data-form="' + key + '"] input' : '#tab-overview').focus();
  }
  if (action === 'jump') {
    expanded.add(getRow(id).tier);
    changeTab('pool', false);
    document.querySelector('#row-' + id + ' input').focus();
  }
  if (action === 'add') addEntries([items.get(id)], target.dataset.group ?? '');
  if (action === 'category') {
    category = key;
    activeGroup = '';
    for (const control of editor.querySelectorAll('[data-action="category"]')) {
      control.setAttribute('aria-pressed', String(control === target));
    }
    document.querySelector('#add-list').innerHTML = addList();
  }
  if (action === 'view-group') {
    activeGroup = key;
    const list = document.querySelector('#add-list');
    list.innerHTML = addList();
    [...list.querySelectorAll('[data-action="view-group"]')].find(control => control.dataset.key === key)?.focus();
  }
  if (action === 'group') {
    activeGroup = key;
    addEntries(catalog.filter(item => item.groups.includes(key)), key);
  }
  if (action === 'remove' || action === 'bulk-remove') {
    draft.pool = draft.pool.filter(row => action === 'remove' ? row.item !== id : !selected.has(row.item));
    if (action === 'remove') selected.delete(id);
    else selected.clear();
    changed('Aus dem Pool entfernt.', () => document.querySelector('#tab-pool'));
  }
  if (action === 'up' || action === 'down') {
    const row = getRow(id);
    const list = draft.pool.filter(entry => entry.tier === row.tier);
    const neighbor = list[list.indexOf(row) + (action === 'up' ? -1 : 1)];
    const from = draft.pool.indexOf(row);
    const to = draft.pool.indexOf(neighbor);
    [draft.pool[from], draft.pool[to]] = [draft.pool[to], draft.pool[from]];
    changed('Anzeigereihenfolge geändert.', () => document.querySelector('#row-' + id + ' input'));
  }
  if (action === 'expand') {
    if (expanded.size === TIERS.length) expanded.clear();
    else TIERS.forEach(tier => expanded.add(tier));
    render();
    document.querySelector('[data-action="expand"]').focus();
  }
  if (action === 'discard') {
    draft = structuredClone(saved.draft);
    selected.clear();
    editing = '';
    changed('Ungespeicherte Änderungen verworfen.', () => document.querySelector('#tab-' + activeTab));
  }
  if (action === 'save') save();
});
editor.addEventListener('toggle', event => {
  if (event.target.matches('.picker') && event.target.isConnected) pickerOpen = event.target.open;
  const tier = event.target.dataset.tier;
  if (tier && event.target.isConnected) {
    if (event.target.open) expanded.add(tier);
    else expanded.delete(tier);
  }
}, true);
editor.addEventListener('input', event => {
  if (event.target.form?.dataset.form === 'price') updateTenPreview(event.target.form);
  if (event.target.id !== 'search') return;
  search = event.target.value;
  activeGroup = '';
  document.querySelector('#add-list').innerHTML = addList();
});
editor.addEventListener('change', event => {
  const field = event.target;
  const { id, field: key } = field.dataset;
  if (key !== 'selected') return;
  if (field.checked) selected.add(id);
  else selected.delete(id);
  render();
  document.querySelector('#row-' + id + ' input').focus();
});
editor.addEventListener('submit', event => {
  event.preventDefault();
  const kind = event.target.dataset.form;
  const form = Object.fromEntries(new FormData(event.target));
  if (kind === 'simulate') {
    report = { count: Number(form.count), ...simulate(draft, analyzeDraft(draft, items), Number(form.count)) };
    render();
    document.querySelector('[data-form="simulate"] button').focus();
    tell('Simulation abgeschlossen.');
    return;
  }
  if (kind === 'row') {
    const row = getRow(event.target.dataset.id);
    row.quantity = Number(form.quantity);
    row.weight = Number(form.weight);
    if (form.tier) row.tier = form.tier;
    expanded.add(row.tier);
    changed('Pool aktualisiert.', () => document.querySelector('#row-' + row.item + ' button[type="submit"]'));
    return;
  }
  if (kind === 'price') {
    const price = Number(form.price);
    const discount = percentToPpm(form.discount);
    if (!Number.isSafeInteger(price * 1000) || !Number.isInteger(discount) || discount > 500_000) {
      tell('Gib einen ganzen CP-Preis und einen Rabatt von 0 bis 50 % mit höchstens vier Nachkommastellen ein.');
      return;
    }
    Object.assign(draft, { price, discount });
  }
  if (kind === 'basics') {
    if (!form.name.trim()) {
      tell('Gib einen Namen ein.');
      return;
    }
    Object.assign(draft, { name: form.name.trim(), kind: form.kind });
  }
  if (kind === 'period') Object.assign(draft, { start: form.start, end: form.end });
  if (kind === 'split') {
    const values = TIERS.map(tier => [tier, percentToPpm(form[tier])]);
    if (values.some(([, value]) => !Number.isInteger(value) || value > 1_000_000)) {
      tell('Gib je Quote 0 bis 100 % mit höchstens vier Nachkommastellen ein.');
      return;
    }
    draft.odds = Object.fromEntries(values);
  }
  if (kind === 'bulk') {
    const entries = draft.pool.filter(row => selected.has(row.item));
    const quantity = Number(form.quantity);
    if (entries.some(row => quantity > items.get(row.item).stack ||
        (form.tier && items.get(row.item).rarity && form.tier !== items.get(row.item).rarity))) {
      tell('Menge oder Stufe passt nicht zu allen ausgewählten Item-Versionen.');
      return;
    }
    for (const row of entries) {
      if (form.tier) row.tier = form.tier;
      if (form.weight) row.weight = Number(form.weight);
      if (form.quantity) row.quantity = quantity;
    }
    if (form.tier) expanded.add(form.tier);
    selected.clear();
  }
  editing = '';
  changed('Entwurf aktualisiert.', () => document.querySelector('#tab-' + activeTab));
});
let pickerOpen = !matchMedia('(max-width: 700px)').matches;
render();
if (storageProblem) tell('Der lokale Entwurf konnte nicht geladen werden. Die Beispieldaten sind geöffnet.');
