import { BILLS, CARD_BILL, INVESTMENTS, OWN_ACCOUNTS, POWER, PROFITS, WATER } from "../lib/account";
import { OTHER, UNKNOWN } from "../lib/card";

// Line icons of the menu and of the Cartão and Conta pages (24x24 stroke paths, drawn inline
// like the rest of the app's icons). They only decorate: the label beside them says it all.
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const PATHS = {
  cart: [circle(8, 21, 1), circle(19, 21, 1), "M2 2h2l2.7 12.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 1.9-1.6L22 7H5.1"],
  bag: ["M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z", "M3 6h18", "M16 10a4 4 0 0 1-8 0"],
  plane: [
    "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z",
  ],
  car: [
    "M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2",
    "M9 17h6",
    circle(7, 17, 2),
    circle(17, 17, 2),
  ],
  fuel: ["M3 22h12", "M4 9h10", "M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18", "M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.8a2 2 0 0 0-.6-1.4L18 5"],
  drop: ["M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5S12.5 5 12 2.5C11.5 5 10 7.9 8 9.5S5 13 5 15a7 7 0 0 0 7 7Z"],
  bolt: ["M13 2 4 14h8l-1 8 9-12h-8l1-8Z"],
  wrench: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  ],
  utensils: ["M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2", "M7 2v20", "M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3Zm0 0v7"],
  shield: ["M12 2 4 5v7c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V5Z"],
  pill: ["m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z", "m8.5 8.5 7 7"],
  repeat: ["m17 2 4 4-4 4", "M3 11v-1a4 4 0 0 1 4-4h14", "m7 22-4-4 4-4", "M21 13v1a4 4 0 0 1-4 4H3"],
  ticket: [
    "M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z",
    "M13 5v2M13 11v2M13 17v2",
  ],
  dots: [circle(5, 12, 1), circle(12, 12, 1), circle(19, 12, 1)],
  question: [circle(12, 12, 10), "M9.1 9a3 3 0 0 1 5.8 1c0 2-2.9 3-2.9 3", "M12 17h.01"],
  tag: ["M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z", "M7.5 7.5h.01"],
  card: ["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z", "M2 10h20"],
  cash: ["M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z", circle(12, 12, 2), "M6 12h.01M18 12h.01"],
  calendar: ["M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z", "M3 10h18M8 2v4M16 2v4"],
  clock: [circle(12, 12, 10), "M12 6v6l4 2"],
  bars: ["M5 20v-8M12 20V4M19 20v-5"],
  home: ["m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", "M9 22V12h6v10"],
  swap: ["m16 3 4 4-4 4", "M20 7H4", "m8 21-4-4 4-4", "M4 17h16"],
  trend: ["m22 7-8.5 8.5-5-5L2 17", "M16 7h6v6"],
  wallet: ["M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5", "M17 14h.01"],
  arrowIn: ["M12 3v12", "m7 10 5 5 5-5", "M4 21h16"],
  arrowOut: ["M12 15V3", "m7 8 5-5 5 5", "M4 21h16"],
  grid: ["M3 3h7v9H3z", "M14 3h7v5h-7z", "M14 12h7v9h-7z", "M3 16h7v5H3z"],
  globe: [circle(12, 12, 10), "M2 12h20", "M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10Z"],
  file: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z", "M14 2v6h6", "M8 13h8M8 17h5"],
  fileUp: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z", "M12 18v-8", "m8.5 13.5 3.5-3.5 3.5 3.5"],
  bank: ["m3 9 9-6 9 6Z", "M6 9v9M10 9v9M14 9v9M18 9v9", "M3 21h18"],
  pie: ["M21.2 15.9A10 10 0 1 1 8 2.8", "M22 12A10 10 0 0 0 12 2v10Z"],
  percent: ["M19 5 5 19", circle(6.5, 6.5, 2.5), circle(17.5, 17.5, 2.5)],
  building: ["M6 2h12a1 1 0 0 1 1 1v19H5V3a1 1 0 0 1 1-1Z", "M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01", "M10 22v-3h4v3"],
  checklist: ["m3 6 2 2 4-4", "m3 17 2 2 4-4", "M13 6h8M13 12h8M13 18h8"],
  users: [circle(9, 7, 4), "M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2", "M16 3.1a4 4 0 0 1 0 7.8", "M22 21v-2a4 4 0 0 0-3-3.9"],
  user: [circle(12, 7, 4), "M5 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"],
  plus: ["M12 5v14M5 12h14"],
  chevron: ["m6 9 6 6 6-6"],
  layers: ["m12 2 10 5-10 5L2 7Z", "m2 12 10 5 10-5", "m2 17 10 5 10-5"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.9 1.9 0 0 0 3.4 0"],
  database: ["M3 5a9 3 0 1 0 18 0 9 3 0 1 0-18 0", "M3 5v14a9 3 0 0 0 18 0V5", "M3 12a9 3 0 0 0 18 0"],
  sliders: ["M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3", "M1 14h6M9 8h6M17 16h6"],
  gear: [
    circle(12, 12, 3),
    "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.08l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.09 14H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.8l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 2.8 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.91 10H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z",
  ],
  exit: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
  panel: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M9 3v18"],
  arrowLeft: ["M19 12H5", "m12 19-7-7 7-7"],
};

export type IconName = keyof typeof PATHS;

const BY_CATEGORY: Record<string, IconName> = {
  Assinaturas: "repeat",
  Carro: "car",
  Cinema: "ticket",
  Combustível: "fuel",
  Compras: "bag",
  "Farmácia e beleza": "pill",
  Mercado: "cart",
  "Obra/Reforma": "wrench",
  Restaurantes: "utensils",
  Seguro: "shield",
  Viagem: "plane",
  [WATER]: "drop",
  [POWER]: "bolt",
  [BILLS]: "home",
  Renda: "arrowIn",
  [PROFITS]: "arrowIn",
  Rendimento: "trend",
  Saque: "cash",
  [CARD_BILL]: "card",
  [INVESTMENTS]: "trend",
  [OWN_ACCOUNTS]: "swap",
  [OTHER]: "dots",
  [UNKNOWN]: "question",
};

// Categories created by the user get a plain tag.
export const categoryIcon = (category: string): IconName => BY_CATEGORY[category] ?? "tag";

export function CardIcon({
  name,
  size = 18,
  className = "text-neutral-400 dark:text-neutral-500",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
