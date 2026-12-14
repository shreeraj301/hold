import type { TowerKind } from "./palette";
import { makePath } from "./path.ts";

type Field = {
  name: string;
  grade: number;
  turns: [number, number][];
  display: [TowerKind, number, number][];
  gold: number;
};

export const fields: Field[] = [
  {
    name: "Ribbon",
    grade: 1,
    gold: 125,
    turns: [
      [0, 1],
      [12, 1],
      [12, 4],
      [3, 4],
      [3, 7],
      [15, 7],
    ],
    display: [
      ["needle", 3, 2],
      ["lance", 10, 3],
      ["bloom", 5, 6],
      ["drift", 12, 8],
    ],
  },
  {
    name: "Fold",
    grade: 1,
    gold: 125,
    turns: [
      [0, 1],
      [7, 1],
      [7, 7],
      [10, 7],
      [10, 1],
      [14, 1],
      [14, 4],
      [12, 4],
      [12, 8],
      [15, 8],
    ],
    display: [
      ["needle", 4, 2],
      ["lance", 8, 4],
      ["bloom", 11, 2],
      ["drift", 13, 7],
    ],
  },
  {
    name: "Spiral",
    grade: 2,
    gold: 120,
    turns: [
      [0, 1],
      [14, 1],
      [14, 8],
      [2, 8],
      [2, 4],
      [10, 4],
      [10, 6],
      [6, 6],
    ],
    display: [
      ["needle", 4, 2],
      ["lance", 7, 5],
      ["bloom", 12, 7],
      ["drift", 3, 6],
    ],
  },
  {
    name: "Switchback",
    grade: 2,
    gold: 145,
    turns: [
      [0, 2],
      [3, 2],
      [3, 8],
      [6, 8],
      [6, 1],
      [9, 1],
      [9, 8],
      [12, 8],
      [12, 2],
      [15, 2],
    ],
    display: [
      ["needle", 2, 4],
      ["lance", 7, 4],
      ["bloom", 10, 6],
      ["drift", 5, 6],
    ],
  },
  {
    name: "Crossing",
    grade: 2,
    gold: 120,
    turns: [
      [0, 5],
      [11, 5],
      [11, 1],
      [4, 1],
      [4, 8],
      [15, 8],
    ],
    display: [
      ["needle", 3, 3],
      ["lance", 7, 3],
      ["bloom", 10, 6],
      ["drift", 6, 7],
    ],
  },
  {
    name: "Perimeter",
    grade: 3,
    gold: 150,
    turns: [
      [0, 5],
      [1, 5],
      [1, 1],
      [14, 1],
      [14, 8],
      [4, 8],
      [4, 5],
      [8, 5],
    ],
    display: [
      ["needle", 2, 3],
      ["lance", 10, 2],
      ["bloom", 12, 7],
      ["drift", 5, 6],
    ],
  },
];

export const layouts = fields.map((f) => makePath(f.turns));
export const gradeNames = ["", "Easy", "Medium", "Hard"];

export type Mode = "fields" | "practice" | "daily";
export function challenge(date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  const index = Math.floor(date.getTime() / 86400000);
  // Iterate through a shuffled six-day cycle. The seed is independent of local time.
  let seed = Math.imul(Math.floor(index / 6), 2654435761) >>> 0;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const order = fields.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = random() % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const id = order[index % 6];
  const extra = [0, 15, 25, 40][(random() + index) % 4];
  return {
    day,
    id,
    gold: fields[id].gold + extra,
    lives: [18, 15, 12, 9][extra === 0 ? 0 : extra === 15 ? 1 : extra === 25 ? 2 : 3],
  };
}

export function diagram(id: number) {
  const t = fields[id].turns;
  const dot = (n: number, color: string) =>
    `<circle cx="${t[n][0] * 8 + 6}" cy="${t[n][1] * 8 + 6}" r="4.1" fill="${color}" stroke="var(--tile)" stroke-width="1.3"/>`;
  return `<svg class="mini" aria-hidden="true" viewBox="0 0 132 84"><path d="M${t.map(([x, y]) => [x * 8 + 6, y * 8 + 6].join(" ")).join(" L")}" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>${dot(0, "var(--start)")}${dot(t.length - 1, "var(--accent)")}</svg>`;
}
