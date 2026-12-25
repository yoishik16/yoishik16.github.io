// Same arithmetic as pipeline/model.py. tests/test_parity.py compares the two.
export const FIELDS = ["county", "zone", "policies", "street", "fema", "own_loss", "shaped_loss", "tail_multiple"];
export const toSegment = (row) => Object.fromEntries(FIELDS.map((k, i) => [k, row[i]]));

export function price(s, a) {
  const claims = Math.max(s.shaped_loss, s.own_loss);
  const fema = s.fema * a.loss_share;
  const expected = a.weight * claims + (1 - a.weight) * fema;
  const badYear = claims * s.tail_multiple;
  const left = 1 - a.commission - a.expenses - a.profit;
  const handling = expected * a.claim_costs;
  const capital = a.capital_rate * badYear;
  const needed = left > 0 ? (expected + handling + capital) / left : Infinity;
  const winning = s.street * (1 - a.discount);
  const affordable = (winning * left - capital) / (1 + a.claim_costs);
  const gap = fema - claims;
  const breakEven = gap > 0 ? (fema - affordable) / gap : affordable >= fema ? 0 : 9;
  const margin = winning - needed;
  const call = margin >= 0 ? "Write" : breakEven <= 1 ? "Only if history holds" : "Leave";
  return { ...s, claims, femaView: fema, expected, handling, capital, badYear, overhead: needed * (1 - left), needed, winning, margin, breakEven, call };
}
