export const TOY = {
  aisles: 4,
  rows: 5,
  rho: 0.25,
  theta: 0.5,
  budget: 2,
  picksPerDay: 8,
  trendEvery: 18,
  restartAfter: 40,
};

export const GEOMETRY = {
  width: 376,
  height: 236,
  aislePitch: 92,
  firstAisle: 50,
  slotWidth: 30,
  slotHeight: 24,
  rowPitch: 30,
  top: 18,
  walkY: 172,
  dispatchX: 188,
  dispatchY: 206,
};

export interface ToySlot {
  x: number;
  y: number;
  aisleX: number;
  cost: number;
}

function buildSlots(): ToySlot[] {
  const g = GEOMETRY;
  const slots: ToySlot[] = [];
  for (let a = 0; a < TOY.aisles; a++) {
    const aisleX = g.firstAisle + a * g.aislePitch;
    for (const side of [-1, 1]) {
      for (let r = 0; r < TOY.rows; r++) {
        const y = g.top + r * g.rowPitch + g.slotHeight / 2;
        slots.push({
          x: aisleX + side * 20,
          y,
          aisleX,
          cost: Math.abs(aisleX - g.dispatchX) + (g.walkY - y),
        });
      }
    }
  }
  return slots;
}

export const SLOTS = buildSlots();
export const PRODUCTS = SLOTS.length;
export const SLOT_ORDER = SLOTS.map((_, i) => i).sort((a, b) => SLOTS[a].cost - SLOTS[b].cost);

export type Rng = () => number;

export function rng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(n: number, random: Rng): number[] {
  const items = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export interface Toy {
  tau: number[];
  slotOf: number[];
  weights: number[];
}

export function popularity(random: Rng): number[] {
  const rank = shuffled(PRODUCTS, random);
  const raw = rank.map((r) => 1 / (r + 1));
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / total);
}

export function createToy(random: Rng): Toy {
  return {
    tau: new Array(PRODUCTS).fill(0),
    slotOf: shuffled(PRODUCTS, random),
    weights: popularity(random),
  };
}

export function drawPicks(toy: Toy, random: Rng, count = TOY.picksPerDay): number[] {
  return Array.from({ length: count }, () => {
    let u = random();
    for (let p = 0; p < PRODUCTS; p++) {
      u -= toy.weights[p];
      if (u <= 0) return p;
    }
    return PRODUCTS - 1;
  });
}

export function deposit(toy: Toy, product: number): Toy {
  const tau = toy.tau.slice();
  tau[product] += 1;
  return { ...toy, tau };
}

export function evaporate(toy: Toy, rho = TOY.rho): Toy {
  return { ...toy, tau: toy.tau.map((t) => t * (1 - rho)) };
}

export function heal(
  toy: Toy,
  budget = TOY.budget,
  theta = TOY.theta,
): { toy: Toy; swaps: [number, number][] } {
  const slotOf = toy.slotOf.slice();
  const occupant: number[] = [];
  slotOf.forEach((s, p) => (occupant[s] = p));
  const order = toy.tau.map((_, p) => p).sort((a, b) => toy.tau[b] - toy.tau[a] || a - b);
  const moved = new Set<number>();
  const swaps: [number, number][] = [];
  for (let i = 0; i < order.length && swaps.length < budget; i++) {
    const p = order[i];
    const target = SLOT_ORDER[i];
    const current = slotOf[p];
    if (moved.has(p) || SLOTS[current].cost <= SLOTS[target].cost) continue;
    const q = occupant[target];
    if (moved.has(q) || toy.tau[p] <= (1 + theta) * toy.tau[q]) continue;
    slotOf[p] = target;
    slotOf[q] = current;
    occupant[target] = p;
    occupant[current] = q;
    moved.add(p);
    moved.add(q);
    swaps.push([p, q]);
  }
  return { toy: { ...toy, slotOf }, swaps };
}

export function expectedWalk(toy: Toy): number {
  return toy.weights.reduce((sum, w, p) => sum + w * SLOTS[toy.slotOf[p]].cost, 0);
}
