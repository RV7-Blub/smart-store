/**
 * Smart Store — kasir otomatis untuk mengatur keuangan toko.
 * Dibangun di atas "Halden — CRM Dashboard with Sales Pipeline", a free piece by Code and Chill
 * (https://codeandchill.store/templates/halden). Tambahan: halaman Transaksi (kasir) sebagai tampilan awal.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, MotionConfig, animate, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import {
  ArrowUpRight,
  Banknote,
  Bell,
  CalendarDays,
  Download,
  ChartLine,
  ChevronDown,
  ChevronUp,
  Clock,
  Ellipsis,
  Flame,
  Kanban,
  Landmark,
  LayoutDashboard,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  Search,
  Settings as SettingsIcon,
  ShoppingCart,
  Sparkles,
  Store,
  Sun,
  Trash2,
  TriangleAlert,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

/* ------------------------------------------------------------------ types */

type FullView = "contacts" | "activities";
type View = "kasir" | "stok" | "home" | "pipeline" | "reports" | "settings" | FullView;
type ThemePick = Theme | "system";
type PresetId = "petrol" | "indigo" | "berry" | "ochre";
type AccentId = PresetId | "custom";
type PrefId = "moves" | "digest" | "stalled" | "mentions";
type Theme = "light" | "dark";
type StageId = "lead" | "qualified" | "proposal" | "negotiation" | "won";
type RepId = "ao" | "jl" | "mt" | "sk" | "dn";
type DealFilter = "all" | "mine" | "hot" | "month";
type Range = "7" | "30" | "90";

interface Deal {
  id: string;
  title: string;
  co: string;
  value: number;
  stage: StageId;
  /** Days from today to the expected close (negative = overdue / closed ago). */
  close: number;
  owner: RepId;
  hot: boolean;
}

interface Rep {
  id: RepId;
  name: string;
  tint: string;
}

interface Company {
  name: string;
  f: string;
  b: string;
}

interface Notice {
  id: string;
  who: RepId;
  text: string;
  bold: string;
  ago: string;
  read: boolean;
  go: View;
}

export interface SmartStoreProps {
  /** Initial accent. A Petrol, Indigo, Berry or Ochre hex picks that ramp; any other hex is mixed into one. */
  accent?: string;
  /** Product / workspace name in the top bar. */
  workspaceName?: string;
  /** The signed-in rep, greeted on Home and listed first on the team. */
  userName?: string;
  /** Target omzet bulanan, dalam juta Rupiah. Menggerakkan progres di Dashboard. */
  monthlyTarget?: number;
  /** Initial theme (dark by default). Settings and the top-bar toggle switch it; a new value from the parent wins. */
  theme?: Theme;
  className?: string;
}

/* ------------------------------------------------------------ kasir data */

type Cat = "makanan" | "minuman" | "sembako" | "rumah";
type CatFilter = Cat | "all";
type PayMethod = "tunai" | "qris" | "transfer";

interface Product {
  id: string;
  name: string;
  unit: string;
  cat: Cat;
  /** Harga jual. */
  price: number;
  /** Harga modal, dipakai untuk menghitung laba. */
  cost: number;
  stock: number;
  /** Stok minimum: di bawah atau sama dengan angka ini barang dianggap menipis. */
  min: number;
}

type StockLevel = "aman" | "menipis" | "habis";
const levelOf = (p: Product): StockLevel => (p.stock <= 0 ? "habis" : p.stock <= p.min ? "menipis" : "aman");

interface StockAlerts {
  /** Peringatan saat stok ≤ stok minimum. */
  low: boolean;
  /** Peringatan saat stok habis. */
  out: boolean;
  /** Munculkan pemberitahuan sesaat setelah transaksi membuat stok menipis/habis. */
  onSale: boolean;
  /** Stok minimum bawaan untuk barang baru. */
  defaultMin: number;
}

interface SaleLine {
  pid: string;
  name: string;
  qty: number;
  price: number;
  cost: number;
}

interface Sale {
  id: string;
  no: number;
  /** Kode transaksi dari waktu bayar: JJMMTTBBYY (jam, menit, tanggal, bulan, tahun). */
  code: string;
  at: Date;
  lines: SaleLine[];
  total: number;
  method: PayMethod;
}

const CATS: { v: CatFilter; label: string }[] = [
  { v: "all", label: "Semua" },
  { v: "makanan", label: "Makanan" },
  { v: "minuman", label: "Minuman" },
  { v: "sembako", label: "Sembako" },
  { v: "rumah", label: "Rumah tangga" },
];
const CAT_TINT: Record<Cat, [string, string]> = {
  makanan: ["#a8401f", "#fbe6de"],
  minuman: ["#1d4fa3", "#e2ebfb"],
  sembako: ["#76560f", "#f6eed7"],
  rumah: ["#2b6f35", "#e1f2e3"],
};
const METHODS: { v: PayMethod; label: string; icon: LucideIcon }[] = [
  { v: "tunai", label: "Tunai", icon: Banknote },
  { v: "qris", label: "QRIS", icon: QrCode },
  { v: "transfer", label: "Transfer", icon: Landmark },
];

const SEED_PRODUCTS: Product[] = [
  { id: "p1", name: "Indomie Goreng", unit: "bungkus", cat: "makanan", price: 3500, cost: 2800, stock: 48, min: 20 },
  { id: "p2", name: "Beras Premium 5 kg", unit: "karung", cat: "sembako", price: 72000, cost: 65000, stock: 14, min: 5 },
  { id: "p3", name: "Minyak Goreng 1 L", unit: "botol", cat: "sembako", price: 18000, cost: 15500, stock: 22, min: 8 },
  { id: "p4", name: "Gula Pasir 1 kg", unit: "pak", cat: "sembako", price: 17500, cost: 15000, stock: 19, min: 8 },
  { id: "p5", name: "Telur Ayam 1 kg", unit: "kg", cat: "sembako", price: 29000, cost: 26000, stock: 9, min: 10 },
  { id: "p6", name: "Kopi Sachet", unit: "sachet", cat: "minuman", price: 1500, cost: 1100, stock: 120, min: 30 },
  { id: "p7", name: "Teh Botol 450 ml", unit: "botol", cat: "minuman", price: 5000, cost: 3800, stock: 36, min: 12 },
  { id: "p8", name: "Air Mineral 600 ml", unit: "botol", cat: "minuman", price: 4000, cost: 2700, stock: 60, min: 24 },
  { id: "p9", name: "Susu UHT 250 ml", unit: "kotak", cat: "minuman", price: 7000, cost: 5600, stock: 4, min: 6 },
  { id: "p10", name: "Roti Tawar", unit: "bungkus", cat: "makanan", price: 16000, cost: 13000, stock: 6, min: 5 },
  { id: "p11", name: "Sabun Mandi", unit: "batang", cat: "rumah", price: 4500, cost: 3500, stock: 30, min: 10 },
  { id: "p12", name: "Sampo Sachet", unit: "sachet", cat: "rumah", price: 1000, cost: 700, stock: 0, min: 20 },
  { id: "p13", name: "Pasta Gigi 190 g", unit: "tube", cat: "rumah", price: 12000, cost: 9500, stock: 11, min: 5 },
  { id: "p14", name: "Deterjen 800 g", unit: "pak", cat: "rumah", price: 21000, cost: 17500, stock: 3, min: 5 },
  { id: "p15", name: "Keripik Singkong", unit: "bungkus", cat: "makanan", price: 8000, cost: 6000, stock: 25, min: 8 },
  { id: "p16", name: "Biskuit Kelapa", unit: "bungkus", cat: "makanan", price: 9500, cost: 7400, stock: 17, min: 6 },
];

/** Transaksi yang sudah terjadi hari ini: [menit yang lalu, metode, [produk, jumlah][]]. */
const SEED_BASKETS: [number, PayMethod, [string, number][]][] = [
  [372, "tunai", [["p1", 5], ["p6", 4]]],
  [341, "qris", [["p2", 1], ["p3", 2]]],
  [298, "tunai", [["p7", 3], ["p8", 2]]],
  [244, "transfer", [["p5", 1], ["p4", 2], ["p1", 10]]],
  [187, "tunai", [["p13", 1], ["p11", 2]]],
  [121, "qris", [["p9", 2], ["p10", 1]]],
  [64, "tunai", [["p6", 10], ["p7", 1]]],
  [22, "tunai", [["p14", 1], ["p1", 3]]],
];

const two = (n: number) => String(n).padStart(2, "0");
/** 07.52, 10 Des 2026 → "0752101226". */
const codeAt = (d: Date) => `${two(d.getHours())}${two(d.getMinutes())}${two(d.getDate())}${two(d.getMonth() + 1)}${two(d.getFullYear() % 100)}`;
/** Dua transaksi di menit yang sama dibedakan dengan akhiran -2, -3, dst. */
function makeCode(at: Date, taken: string[]): string {
  const base = codeAt(at);
  let code = base;
  for (let k = 2; taken.includes(code); k++) code = `${base}-${k}`;
  return code;
}

const lineOf = (p: Product, qty: number): SaleLine => ({ pid: p.id, name: p.name, qty, price: p.price, cost: p.cost });
const totalOf = (lines: SaleLine[]) => lines.reduce((a, l) => a + l.qty * l.price, 0);

function seedSales(): Sale[] {
  const now = Date.now();
  const codes: string[] = [];
  return SEED_BASKETS.map(([ago, method, items], i) => {
    const lines = items.map(([pid, qty]) => lineOf(SEED_PRODUCTS.find((p) => p.id === pid)!, qty));
    const at = new Date(now - ago * 60_000);
    const code = makeCode(at, codes);
    codes.push(code);
    return { id: `s${i + 1}`, no: i + 1, code, at, lines, total: totalOf(lines), method };
  });
}

const IDR = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const rp = (v: number) => IDR.format(Math.round(v));
const fmtClock = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });
const fmtToday = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" });
const ceilTo = (v: number, step: number) => Math.ceil(v / step) * step;

/* ------------------------------------------------------------------- data */

const NOW = new Date(2026, 10, 26, 14, 5);
const DAY = 86_400_000;

const STAGES: { id: StageId; label: string; prob: number; k: number }[] = [
  { id: "lead", label: "Lead", prob: 0.1, k: 34 },
  { id: "qualified", label: "Qualified", prob: 0.3, k: 52 },
  { id: "proposal", label: "Proposal", prob: 0.55, k: 68 },
  { id: "negotiation", label: "Negotiation", prob: 0.75, k: 84 },
  { id: "won", label: "Won", prob: 1, k: 100 },
];
const OPEN_STAGES = STAGES.filter((s) => s.id !== "won");
const stageOf = (id: StageId) => STAGES.find((s) => s.id === id) ?? STAGES[0]!;
const stageColor = (id: StageId) => `color-mix(in srgb, var(--hd-ink-accent) ${stageOf(id).k}%, var(--card))`;

const REP_BASE: Rep[] = [
  { id: "ao", name: "Amara Osei", tint: "#f3cdb8" },
  { id: "jl", name: "Jonah Lindqvist", tint: "#cfe0f6" },
  { id: "mt", name: "Mateo Torres", tint: "#d6efd6" },
  { id: "sk", name: "Saskia Kuhn", tint: "#f1dcf2" },
  { id: "dn", name: "Dev Nair", tint: "#f6e5b9" },
];
const ME: RepId = "ao";

const COMPANIES: Record<string, Company> = {
  brightloom: { name: "Brightloom", f: "#6d36ad", b: "#efe5fb" },
  cobalt: { name: "Cobalt Harbor", f: "#1d4fa3", b: "#e2ebfb" },
  pinecrest: { name: "Pinecrest Labs", f: "#2b6f35", b: "#e1f2e3" },
  tessellate: { name: "Tessellate", f: "#a8401f", b: "#fbe6de" },
  marlow: { name: "Marlow & Finch", f: "#76560f", b: "#f6eed7" },
  orbitra: { name: "Orbitra", f: "#0d6580", b: "#ddf0f6" },
  kettle: { name: "Kettle Supply Co.", f: "#9c2f63", b: "#fae5ee" },
  veridian: { name: "Veridian Air", f: "#21614f", b: "#ddf1ea" },
  sundial: { name: "Sundial Health", f: "#9a5b0b", b: "#fbeedb" },
  quarry: { name: "Quarry Studio", f: "#454b58", b: "#e8eaee" },
  larkspur: { name: "Larkspur Hotels", f: "#5340a8", b: "#eae6fb" },
  halcyon: { name: "Halcyon Bikes", f: "#b13535", b: "#fbe5e5" },
  fennel: { name: "Fennel Foods", f: "#55721a", b: "#edf4da" },
  aster: { name: "Aster Robotics", f: "#2a5698", b: "#e2eaf8" },
};
const NEW_CO_PALETTE: [string, string][] = [
  ["#1d4fa3", "#e2ebfb"],
  ["#2b6f35", "#e1f2e3"],
  ["#a8401f", "#fbe6de"],
  ["#5340a8", "#eae6fb"],
  ["#0d6580", "#ddf0f6"],
];
const companyOf = (key: string, extra: Record<string, Company>): Company =>
  COMPANIES[key] ?? extra[key] ?? { name: key, f: "#454b58", b: "#e8eaee" };

const SEED_DEALS: Deal[] = [
  { id: "d1", title: "Annual renewal, 60 seats", co: "brightloom", value: 38400, stage: "negotiation", close: 6, owner: "ao", hot: true },
  { id: "d2", title: "Fleet tracking pilot", co: "cobalt", value: 21500, stage: "proposal", close: 17, owner: "jl", hot: true },
  { id: "d3", title: "Lab inventory rollout", co: "pinecrest", value: 14200, stage: "qualified", close: 34, owner: "ao", hot: false },
  { id: "d4", title: "Design ops workspace", co: "tessellate", value: 9600, stage: "lead", close: 52, owner: "sk", hot: false },
  { id: "d5", title: "Wholesale portal", co: "marlow", value: 27800, stage: "proposal", close: 21, owner: "mt", hot: false },
  { id: "d6", title: "Ground ops expansion", co: "orbitra", value: 46200, stage: "negotiation", close: 11, owner: "dn", hot: true },
  { id: "d7", title: "Supplier onboarding", co: "kettle", value: 7400, stage: "lead", close: 45, owner: "ao", hot: false },
  { id: "d8", title: "Crew scheduling add-on", co: "veridian", value: 12900, stage: "qualified", close: 28, owner: "jl", hot: false },
  { id: "d9", title: "Clinic network licence", co: "sundial", value: 52600, stage: "proposal", close: 26, owner: "ao", hot: true },
  { id: "d10", title: "Studio seats", co: "quarry", value: 5800, stage: "lead", close: 63, owner: "sk", hot: false },
  { id: "d11", title: "Guest messaging, 12 sites", co: "larkspur", value: 31200, stage: "qualified", close: 39, owner: "mt", hot: false },
  { id: "d12", title: "Dealer network", co: "halcyon", value: 18700, stage: "negotiation", close: -2, owner: "jl", hot: false },
  { id: "d13", title: "Recipe compliance suite", co: "fennel", value: 23900, stage: "won", close: -9, owner: "ao", hot: false },
  { id: "d14", title: "Warehouse automation", co: "aster", value: 41300, stage: "won", close: -16, owner: "dn", hot: false },
  { id: "d15", title: "Shipping desk upgrade", co: "cobalt", value: 16800, stage: "won", close: -23, owner: "jl", hot: false },
  { id: "d16", title: "Partner programme", co: "brightloom", value: 11200, stage: "won", close: -31, owner: "mt", hot: false },
  { id: "d17", title: "Research workspace", co: "pinecrest", value: 8900, stage: "lead", close: 70, owner: "dn", hot: false },
  { id: "d18", title: "Front desk tablets", co: "larkspur", value: 19400, stage: "won", close: -40, owner: "ao", hot: false },
  { id: "d19", title: "Route planning", co: "orbitra", value: 13600, stage: "qualified", close: 31, owner: "sk", hot: false },
  { id: "d20", title: "Packaging line sensors", co: "aster", value: 29700, stage: "proposal", close: 14, owner: "mt", hot: false },
];

const SEED_NOTICES: Notice[] = [
  { id: "n1", who: "dn", text: "moved", bold: "Ground ops expansion", ago: "12 min", read: false, go: "pipeline" },
  { id: "n2", who: "jl", text: "mentioned you on", bold: "Fleet tracking pilot", ago: "1 h", read: false, go: "pipeline" },
  { id: "n3", who: "sk", text: "booked a demo with", bold: "Tessellate", ago: "3 h", read: false, go: "home" },
];

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Series {
  cur: number[];
  prev: number[];
  labels: string[];
  short: string[];
}
/* ------------------------------------------------------------- formatting */

const money = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : `$${Math.round(v)}`);
const fmtShort = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dayOffset = (n: number) => new Date(NOW.getTime() + n * DAY);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();
const sum = (arr: Deal[], f: (d: Deal) => number = (d) => d.value) => arr.reduce((a, d) => a + f(d), 0);
const weighted = (arr: Deal[]) => sum(arr, (d) => d.value * stageOf(d.stage).prob);
const pad2 = (n: number) => String(Math.floor(n)).padStart(2, "0");

function dueLabel(d: Deal): { text: string; late: boolean } {
  if (d.stage === "won") return { text: `Won ${fmtShort.format(dayOffset(d.close))}`, late: false };
  if (d.close < 0) return { text: `${-d.close}d overdue`, late: true };
  if (d.close === 0) return { text: "Closes today", late: true };
  return { text: fmtShort.format(dayOffset(d.close)), late: false };
}

/* ------------------------------------------------------------------ style */

const STYLE = `
.hd-root{
  --hd-a950:color-mix(in srgb,var(--hd-accent) 44%,#000);
  --hd-a800:color-mix(in srgb,var(--hd-accent) 72%,#000);
  --hd-a700:var(--hd-accent);
  --hd-a600:color-mix(in srgb,var(--hd-accent) 88%,#fff);
  --hd-a400:color-mix(in srgb,var(--hd-accent) 62%,#fff);
  --hd-a100:color-mix(in srgb,var(--hd-accent) 13%,#fff);
  --background:#f3f4f3;--foreground:#111a1b;--card:#fdfdfc;--card-foreground:#111a1b;
  --muted:#eceeed;--muted-foreground:#5d6869;--border:#e0e4e3;--ring:var(--hd-a600);
  --hd-hair-strong:#d2d8d7;--hd-faint:#667172;
  --hd-ink-accent:var(--hd-a700);--hd-soft:var(--hd-a100);--hd-mark:var(--hd-a950);
  --hd-hatch:#8f9c9d;--hd-on:#f1f8f8;--hd-deep:var(--hd-a950);
  --hd-good:#1d7745;--hd-good-bg:#e3f3e8;--hd-amber:#a5620a;--hd-amber-bg:#fdf2e0;--hd-rose:#bf3838;--hd-rose-bg:#fdeceb;
  --hd-cat-1:#2a78d6;--hd-cat-2:#eb6834;--hd-cat-3:#1baf7a;--hd-cat-4:#eda100;
  --hd-shadow:0 1px 2px rgb(17 26 27 / .04);
  --hd-pop:0 0 0 1px var(--border),0 24px 60px -20px rgb(17 26 27 / .3);
  --hd-scrim:rgb(9 20 22 / .38);--hd-bar:rgb(243 244 243 / .86);
  --hd-ease:cubic-bezier(.22,1,.36,1);
  color-scheme:light;
  font-family:Manrope,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  font-size:14.5px;line-height:1.45;font-weight:500;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;
}
.hd-root.hd-dark{
  --background:#0d1112;--foreground:#e8eeee;--card:#161c1e;--card-foreground:#e8eeee;
  --muted:#1f2628;--muted-foreground:#a0abac;--border:#263032;--ring:var(--hd-a400);
  --hd-hair-strong:#34403f;--hd-faint:#8e9a9b;
  --hd-ink-accent:var(--hd-a400);--hd-soft:color-mix(in srgb,var(--hd-a400) 15%,var(--card));
  --hd-mark:color-mix(in srgb,var(--hd-a100) 82%,var(--hd-a400));
  --hd-hatch:#6b7779;--hd-deep:color-mix(in srgb,var(--hd-a950) 72%,#000);
  --hd-good:#63c78d;--hd-good-bg:rgb(99 199 141 / .13);--hd-amber:#e6a54a;--hd-amber-bg:rgb(230 165 74 / .13);
  --hd-rose:#f08080;--hd-rose-bg:rgb(240 128 128 / .13);
  --hd-cat-1:#3987e5;--hd-cat-2:#d95926;--hd-cat-3:#199e70;--hd-cat-4:#c98500;
  --hd-shadow:0 1px 2px rgb(0 0 0 / .3);
  --hd-pop:0 0 0 1px var(--border),0 24px 60px -20px rgb(0 0 0 / .8);
  --hd-scrim:rgb(0 0 0 / .55);--hd-bar:rgb(13 17 18 / .84);
  color-scheme:dark;
}
.hd-root *{box-sizing:border-box}
.hd-root,.hd-card{transition:background-color .45s var(--hd-ease),color .45s var(--hd-ease)}
.hd-root :where(button,a,input,select,[tabindex]):focus-visible{outline:none;box-shadow:0 0 0 2px var(--card),0 0 0 4px var(--hd-a600)}
.hd-card{position:relative;min-width:0;padding:20px;border-radius:18px;background:var(--card);box-shadow:inset 0 0 0 1px var(--border),var(--hd-shadow)}
.hd-home{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);grid-template-areas:"hero" "stg" "nxt" "rev" "hot" "ast" "quo" "dial"}
@media (min-width:768px){.hd-home{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"hero hero" "stg nxt" "rev rev" "hot ast" "quo dial"}}
@media (min-width:1180px){.hd-home{grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:"hero hero hero hero hero hero hero stg stg stg stg stg" "rev rev rev rev rev hot hot hot hot nxt nxt nxt" "quo quo quo quo quo ast ast ast ast dial dial dial"}}
.hd-dash{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);grid-template-areas:"hero" "lab" "ins" "wk" "top" "rst" "exp"}
@media (min-width:768px){.hd-dash{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"hero hero" "lab ins" "wk wk" "top rst" "exp exp"}}
@media (min-width:1180px){.hd-dash{grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:"hero hero hero hero hero hero hero lab lab lab lab lab" "wk wk wk wk wk top top top top ins ins ins" "exp exp exp exp exp exp rst rst rst rst rst rst"}}
.hd-rgrid{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"k1 k2" "k3 k4" "ln ln" "fn fn" "sr sr" "ld ld" "hx hx"}
@media (min-width:768px){.hd-rgrid{grid-template-columns:repeat(4,minmax(0,1fr));grid-template-areas:"k1 k2 k3 k4" "ln ln ln ln" "fn fn sr sr" "ld ld ld ld" "hx hx hx hx"}}
@media (min-width:1180px){.hd-rgrid{grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:"k1 k1 k1 k2 k2 k2 k3 k3 k3 k4 k4 k4" "ln ln ln ln ln ln ln ln fn fn fn fn" "sr sr sr sr sr ld ld ld ld ld ld ld" "hx hx hx hx hx hx hx hx hx hx hx hx"}}
.hd-pos{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);align-items:start}
@media (min-width:1024px){.hd-pos{grid-template-columns:minmax(0,1fr) 380px}}
@media (min-width:1360px){.hd-pos{grid-template-columns:minmax(0,1fr) 420px}}
.hd-hero{color:#eef7f7;background:var(--hd-deep);box-shadow:none;overflow:hidden;isolation:isolate}
.hd-hero::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
  background:linear-gradient(90deg,rgb(255 255 255 / .05) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(rgb(255 255 255 / .05) 1px,transparent 1px) 0 0/28px 28px,radial-gradient(80% 120% at 100% 0%,color-mix(in srgb,var(--hd-a600) 70%,transparent),transparent 70%);
  -webkit-mask-image:linear-gradient(105deg,transparent 20%,#000 75%);mask-image:linear-gradient(105deg,transparent 20%,#000 75%)}
.hd-arrow{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px;box-shadow:inset 0 0 0 1px currentColor;transition:transform .3s var(--hd-ease),background-color .2s,color .2s}
.hd-arrow:hover{transform:rotate(45deg)}
.hd-hero .hd-arrow:hover{background:#eef7f7;color:var(--hd-a950)}
.hd-hatch{background:repeating-linear-gradient(-45deg,var(--hd-hatch) 0 2px,transparent 2px 7px);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hd-hatch) 45%,transparent)}
.hd-co{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:9px;font-size:12.5px;font-weight:800;letter-spacing:-.02em;color:var(--cf);background:var(--cb)}
.hd-dark .hd-co{color:var(--cb);background:color-mix(in srgb,var(--cf) 55%,var(--card))}
.hd-av{display:grid;place-items:center;flex:none;border-radius:50%;font-weight:700;letter-spacing:.02em;color:rgb(17 26 27 / .78);background:var(--av)}
.hd-scroll{scrollbar-width:thin;scrollbar-color:var(--hd-hair-strong) transparent}
.hd-noscroll{scrollbar-width:none}.hd-noscroll::-webkit-scrollbar{display:none}
.hd-deal{touch-action:pan-y;user-select:none;-webkit-user-select:none;cursor:grab}
.hd-tip-notch::after{content:"";position:absolute;left:50%;top:100%;width:8px;height:8px;translate:-50% -4px;rotate:45deg;background:inherit;border-radius:1px}
.hd-field{width:100%;height:42px;padding:0 12px;border:0;border-radius:10px;background:var(--card);color:var(--foreground);font:inherit;font-size:14.5px;font-weight:500;box-shadow:inset 0 0 0 1px var(--hd-hair-strong);outline:none}
.hd-field:focus-visible{box-shadow:inset 0 0 0 1px var(--hd-a600),0 0 0 3px color-mix(in srgb,var(--hd-a600) 20%,transparent)!important}
.hd-search::-webkit-search-cancel-button{display:none}
.hd-num::-webkit-inner-spin-button,.hd-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}.hd-num{-moz-appearance:textfield}
.hd-locked{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
@media (min-width:1280px){.hd-locked{grid-template-columns:minmax(300px,1fr) minmax(0,2fr);flex:1}}
.hd-streak{display:grid;grid-template-columns:repeat(14,minmax(0,1fr));gap:4px}
@media (prefers-reduced-motion:reduce){.hd-root *{transition-duration:.01ms!important}}
`;

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IO: [number, number, number, number] = [0.65, 0, 0.35, 1];
const BTN = "inline-flex h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-[11px] px-[18px] text-[14.5px] font-bold transition-colors";
const BTN_PRIMARY = `${BTN} bg-[var(--hd-a700)] text-[var(--hd-on)] shadow-[inset_0_-1px_0_rgb(0_0_0/.18)] hover:bg-[var(--hd-a800)]`;
const BTN_GHOST = `${BTN} bg-card text-foreground shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] hover:bg-muted`;
const ICON_BTN = "relative grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
const LINK_BTN = "rounded-md text-[13px] font-bold text-[var(--hd-ink-accent)] hover:underline hover:underline-offset-[3px]";
const CARD_TITLE = "text-[15.5px] font-extrabold tracking-[-0.02em]";
const CARD_SUB = "mt-0.5 block text-[12.5px] font-medium text-muted-foreground";

/** Cards land in reading order: a short rise with a hint of scale. */
const land = (i: number) => ({
  initial: { opacity: 0, y: 16, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: { duration: 0.55, ease: EASE, delay: 0.12 + i * 0.045 },
});

/* -------------------------------------------------------------- atoms */

/** A number that counts to its new value (from zero on first paint). */
function Num({ value, fmt, duration = 1.2, delay = 0 }: { value: number; fmt: (v: number) => string; duration?: number; delay?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const last = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      last.current = value;
      setShown(value);
      return;
    }
    const c = animate(last.current, value, {
      duration,
      delay,
      ease: EASE,
      onUpdate: (x) => {
        last.current = x;
        setShown(x);
      },
    });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);
  return <>{fmt(shown)}</>;
}

/** Page titles rise letter by letter out of a per-word mask. */
function RiseTitle({ text }: { text: string }) {
  const words = text.split(" ");
  let n = 0;
  return (
    <h1 aria-label={text} className="text-[clamp(26px,2.4vw,32px)] font-extrabold leading-[1.12] tracking-[-0.035em]">
      {words.map((w, wi) => (
        <span key={wi} aria-hidden="true">
          <span className="-mb-[0.08em] inline-block overflow-hidden pb-[0.08em] align-top">
            {[...w].map((ch, ci) => {
              const i = n++;
              return (
                <motion.span
                  key={ci}
                  className="inline-block"
                  initial={{ y: "115%" }}
                  animate={{ y: "0%" }}
                  transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1], delay: 0.05 + i * 0.024 }}
                >
                  {ch}
                </motion.span>
              );
            })}
          </span>
          {wi < words.length - 1 ? " " : null}
        </span>
      ))}
    </h1>
  );
}

function Avatar({ rep, size = 36, className = "" }: { rep: Rep; size?: number; className?: string }) {
  return (
    <span
      className={`hd-av ${className}`}
      style={{ "--av": rep.tint, width: size, height: size, fontSize: Math.round(size * 0.34) } as CSSProperties}
      aria-hidden="true"
    >
      {initials(rep.name)}
    </span>
  );
}

function CoMark({ co, size = 32 }: { co: Company; size?: number }) {
  return (
    <span
      className="hd-co"
      style={{ "--cf": co.f, "--cb": co.b, width: size, height: size, fontSize: size * 0.39, borderRadius: size * 0.28 } as CSSProperties}
      aria-hidden="true"
    >
      {co.name.replace(/[^A-Za-z]/g, "").slice(0, 1).toUpperCase()}
    </span>
  );
}

function Trend({ up, children, onHero = false }: { up: boolean; children: ReactNode; onHero?: boolean }) {
  const Icon = up ? ChevronUp : ChevronDown;
  return (
    <span
      className={`inline-flex items-center gap-px rounded-[5px] px-[5px] text-[11px] font-bold leading-[17px] ${
        onHero ? "bg-[#a9f0c8] text-[#0b2b1a]" : up ? "bg-[var(--hd-good-bg)] text-[var(--hd-good)]" : "bg-[var(--hd-amber-bg)] text-[var(--hd-amber)]"
      }`}
    >
      {children}
      <Icon className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
    </span>
  );
}

function Pill({ tone, children }: { tone: "live" | "good" | "amber" | "rose"; children: ReactNode }) {
  const cls = {
    live: "text-[var(--hd-ink-accent)] bg-[var(--hd-soft)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--hd-ink-accent)_30%,transparent)]",
    good: "text-[var(--hd-good)] bg-[var(--hd-good-bg)]",
    amber: "text-[var(--hd-amber)] bg-[var(--hd-amber-bg)]",
    rose: "text-[var(--hd-rose)] bg-[var(--hd-rose-bg)]",
  }[tone];
  return <span className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold ${cls}`}>{children}</span>;
}

/** Segmented control: one pill travels to the pressed button. */
function Seg<T extends string>({ id, label, value, options, onChange, size = "md" }: { id: string; label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; size?: "md" | "lg" }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="hd-noscroll relative isolate inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[11px] bg-muted p-[3px] shadow-[inset_0_0_0_1px_var(--border)]"
    >
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.v)}
            className={`relative whitespace-nowrap rounded-lg px-3.5 text-[13.5px] font-bold transition-colors ${size === "lg" ? "h-9" : "h-[34px]"} ${
              on ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {on && (
              <motion.span
                layoutId={`${id}-seg`}
                className="absolute inset-0 -z-10 rounded-lg bg-card shadow-[0_0_0_1px_var(--hd-hair-strong),0_1px_3px_rgb(0_0_0/.08)]"
                transition={{ duration: 0.5, ease: EASE_IO }}
              />
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Buttons pulled a quarter of the way toward a fine pointer. */
function Magnetic({ children, className, onClick, label }: { children: ReactNode; className: string; onClick: () => void; label?: string }) {
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 260, damping: 20 });
  const sy = useSpring(y, { stiffness: 260, damping: 20 });
  return (
    <motion.button
      type="button"
      aria-label={label}
      className={className}
      style={{ x: sx, y: sy }}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left - r.width / 2) * 0.25);
        y.set((e.clientY - r.top - r.height / 2) * 0.3);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
    >
      {children}
    </motion.button>
  );
}

function PageHead({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
      <div className="min-w-0">
        <motion.p
          className="mb-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[var(--hd-ink-accent)]"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
        >
          {eyebrow}
        </motion.p>
        <RiseTitle text={title} />
        <motion.p className="mt-1 text-muted-foreground" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.25 }}>
          {sub}
        </motion.p>
      </div>
      {children && (
        <motion.div
          className="flex w-full flex-wrap gap-2.5 sm:w-auto"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: EASE, delay: 0.15 }}
        >
          {children}
        </motion.div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- shared */

interface Ctx {
  deals: Deal[];
  reps: Rep[];
  repOf: (id: RepId) => Rep;
  coOf: (key: string) => Company;
  goal: number;
  go: (v: View) => void;
  goPipeline: (f: DealFilter) => void;
  query: string;
  toast: (msg: string) => void;
  newDeal: () => void;
}

/* ============================================================ KASIR (POS) */

function productMark(p: Product): Company {
  const [f, b] = CAT_TINT[p.cat];
  return { name: p.name, f, b };
}

function KasirView({
  ctx,
  products,
  sales,
  onCheckout,
  pos = false,
  onPos,
}: {
  ctx: Ctx;
  products: Product[];
  sales: Sale[];
  onCheckout: (lines: SaleLine[], method: PayMethod) => { sale: Sale; warn: string | null };
  /** Mode kasir: satu layar penuh hanya untuk transaksi (tanpa ringkasan & kartu manajemen). */
  pos?: boolean;
  onPos?: () => void;
}) {
  const uid = useId();
  const [cat, setCat] = useState<CatFilter>("all");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PayMethod>("tunai");
  const [cash, setCash] = useState("");
  const cartRef = useRef<HTMLElement>(null);

  const q = ctx.query.trim().toLowerCase();
  const shown = products.filter((p) => (cat === "all" || p.cat === cat) && (!q || p.name.toLowerCase().includes(q)));
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ p: products.find((x) => x.id === id), qty }))
    .filter((x): x is { p: Product; qty: number } => !!x.p && x.qty > 0);
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * l.p.price, 0);
  const paid = method === "tunai" ? Number(cash) || 0 : total;
  const change = paid - total;
  const canPay = count > 0 && (method !== "tunai" || paid >= total);
  const quick = [...new Set([total, ceilTo(total, 10_000), ceilTo(total, 50_000), ceilTo(total, 100_000)])].filter((v) => v > 0).slice(0, 4);

  /* angka hari ini: dihitung otomatis dari setiap transaksi */
  const omzet = sales.reduce((a, s) => a + s.total, 0);
  const laba = sales.reduce((a, s) => a + s.lines.reduce((b, l) => b + (l.price - l.cost) * l.qty, 0), 0);
  const items = sales.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.qty, 0), 0);
  const low = products.filter((p) => levelOf(p) !== "aman").sort((a, b) => a.stock - a.min - (b.stock - b.min));
  const recent = [...sales].reverse().slice(0, 5);

  const add = (p: Product) => {
    const inCart = cart[p.id] ?? 0;
    if (inCart >= p.stock) {
      ctx.toast(p.stock === 0 ? `${p.name} sedang habis` : `Stok ${p.name} tinggal ${p.stock}`);
      return;
    }
    setCart((c) => ({ ...c, [p.id]: inCart + 1 }));
  };
  const setQty = (p: Product, qty: number) =>
    setCart((c) => {
      const n = { ...c };
      if (qty <= 0) delete n[p.id];
      else n[p.id] = Math.min(qty, p.stock);
      return n;
    });
  const clear = () => {
    setCart({});
    setCash("");
  };
  const pay = () => {
    if (!canPay) return;
    const { sale, warn } = onCheckout(
      lines.map((l) => lineOf(l.p, l.qty)),
      method,
    );
    ctx.toast(`Transaksi ${sale.code} berhasil · ${rp(sale.total)}${method === "tunai" && change > 0 ? ` · kembali ${rp(change)}` : ""}${warn ? `. ⚠ ${warn}` : ""}`);
    clear();
  };

  const kpis = [
    { label: "Omzet hari ini", value: omzet, fmt: rp },
    { label: "Laba kotor", value: laba, fmt: rp },
    { label: "Transaksi", value: sales.length, fmt: (v: number) => `${Math.round(v)}` },
    { label: "Item terjual", value: items, fmt: (v: number) => `${Math.round(v)}` },
  ];

  return (
    <div className={`${count > 0 ? "pb-16 lg:pb-0" : ""} ${pos ? "lg:h-full" : ""}`}>
      {!pos && (
      <PageHead
        eyebrow={`Kasir · ${fmtToday.format(new Date())}`}
        title="Transaksi"
        sub="Ketuk produk untuk menambah ke keranjang. Stok dan laba terhitung otomatis."
      >
        {onPos && (
          <button type="button" onClick={onPos} className={`${BTN} bg-[var(--hd-a700)] text-[var(--hd-on)] hover:bg-[var(--hd-a800)]`}>
            <Maximize2 className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
            Mode kasir
          </button>
        )}
      </PageHead>
      )}

      {!pos && (
      <ul className="mb-3.5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {kpis.map((k, i) => (
          <motion.li key={k.label} {...land(i)} className="hd-card !p-4">
            <p className="text-[13px] font-semibold text-muted-foreground">{k.label}</p>
            <p className="mt-1.5 truncate text-[clamp(20px,2vw,26px)] font-extrabold leading-tight tracking-[-0.035em]">
              <Num value={k.value} fmt={k.fmt} duration={0.9} />
            </p>
          </motion.li>
        ))}
      </ul>
      )}

      <div className={`hd-pos ${pos ? "lg:h-full lg:items-stretch" : ""}`}>
        {/* ---- produk ---- */}
        <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3.5 ${pos ? "hd-scroll lg:-mr-2 lg:min-h-0 lg:overflow-y-auto lg:pb-2 lg:pr-2" : ""}`}>
          <motion.div className="flex min-w-0 flex-wrap items-center justify-between gap-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE, delay: 0.1 }}>
            <Seg id={`${uid}-cat`} label="Kategori produk" value={cat} onChange={setCat} options={CATS} />
            <p className="text-sm text-muted-foreground">
              <b className="font-bold text-foreground">{shown.length}</b> produk{q ? ` untuk “${ctx.query}”` : ""}
            </p>
          </motion.div>

          <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 ${pos ? "min-[1600px]:grid-cols-5" : ""}`} aria-label="Daftar produk">
            {shown.map((p, i) => {
              const inCart = cart[p.id] ?? 0;
              const left = p.stock - inCart;
              const out = p.stock === 0;
              return (
                <motion.li key={p.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay: 0.15 + i * 0.025 }}>
                  <motion.button
                    type="button"
                    whileTap={out ? undefined : { scale: 0.97 }}
                    onClick={() => add(p)}
                    aria-disabled={out}
                    aria-label={`Tambah ${p.name}, ${rp(p.price)}, ${out ? "stok habis" : `stok ${left}`}${inCart ? `, ${inCart} di keranjang` : ""}`}
                    className={`hd-card flex h-full w-full flex-col gap-3 !p-3.5 text-left transition-shadow ${
                      out ? "cursor-not-allowed opacity-55" : "hover:shadow-[inset_0_0_0_1px_var(--hd-a400),var(--hd-shadow)]"
                    } ${inCart ? "!shadow-[inset_0_0_0_2px_var(--hd-ink-accent)]" : ""}`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <CoMark co={productMark(p)} size={36} />
                      <AnimatePresence>
                        {inCart > 0 && (
                          <motion.span
                            key="n"
                            initial={{ scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.4, opacity: 0 }}
                            className="grid h-6 min-w-6 place-items-center rounded-full bg-[var(--hd-a700)] px-1.5 text-xs font-extrabold text-[var(--hd-on)]"
                          >
                            {inCart}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-[14.5px] font-bold leading-[1.3]">{p.name}</span>
                      <span className="block text-xs text-[var(--hd-faint)]">per {p.unit}</span>
                    </span>
                    <span className="mt-auto flex flex-wrap items-end justify-between gap-1.5">
                      <span className="text-[15.5px] font-extrabold tracking-[-0.02em]">{rp(p.price)}</span>
                      {out ? <Pill tone="rose">Habis</Pill> : left <= p.min ? <Pill tone="amber">Sisa {left}</Pill> : <span className="text-xs font-semibold text-muted-foreground">Stok {left}</span>}
                    </span>
                  </motion.button>
                </motion.li>
              );
            })}
          </ul>
          {shown.length === 0 && <p className="hd-card text-center text-[13.5px] text-[var(--hd-faint)]">Tidak ada produk yang cocok dengan “{ctx.query}”.</p>}

          {!pos && (
          <div className="grid gap-3.5 md:grid-cols-2">
            <motion.article {...land(4)} className="hd-card" aria-labelledby={`${uid}-recent`}>
              <div className="flex items-start justify-between gap-3">
                <h2 id={`${uid}-recent`} className={CARD_TITLE}>
                  Transaksi terakhir
                </h2>
                <button type="button" className={LINK_BTN} onClick={() => ctx.go("reports")}>
                  Laporan
                </button>
              </div>
              <ul className="mt-2.5 grid">
                <AnimatePresence initial={false}>
                  {recent.map((s, i) => {
                    const M = METHODS.find((m) => m.v === s.method)!;
                    return (
                      <motion.li
                        key={s.id}
                        layout
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.4, ease: EASE }}
                        className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2 ${i ? "border-t border-border" : ""}`}
                      >
                        <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-muted text-muted-foreground" aria-hidden="true">
                          <M.icon className="h-4 w-4" strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold leading-[1.3]">
                            <span className="font-mono tracking-[0.02em]">{s.code}</span> <span className="font-semibold text-[var(--hd-faint)]">· {fmtClock.format(s.at)} · {M.label}</span>
                          </span>
                          <span className="block truncate text-xs text-[var(--hd-faint)]">{s.lines.map((l) => `${l.name} ×${l.qty}`).join(", ")}</span>
                        </span>
                        <span className="text-right text-sm font-extrabold">{rp(s.total)}</span>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            </motion.article>

            <motion.article {...land(5)} className="hd-card" aria-labelledby={`${uid}-low`}>
              <div className="flex items-start justify-between gap-3">
                <h2 id={`${uid}-low`} className={CARD_TITLE}>
                  Stok menipis
                </h2>
                <Pill tone={low.length ? "amber" : "good"}>{low.length ? `${low.length} produk` : "Aman"}</Pill>
              </div>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Sudah di bawah stok minimum.{" "}
                <button type="button" className={LINK_BTN} onClick={() => ctx.go("stok")}>
                  Kelola stok
                </button>
              </p>
              <ul className="mt-3 grid gap-2">
                {low.map((p) => (
                  <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl bg-muted px-2.5 py-2">
                    <CoMark co={productMark(p)} size={28} />
                    <span className="truncate text-[13.5px] font-bold">{p.name}</span>
                    {p.stock === 0 ? <Pill tone="rose">Habis</Pill> : <Pill tone="amber">Sisa {p.stock}</Pill>}
                  </li>
                ))}
                {low.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Semua stok aman.</li>}
              </ul>
            </motion.article>
          </div>
          )}
        </div>

        {/* ---- keranjang & pembayaran ---- */}
        <motion.aside
          ref={cartRef}
          {...land(2)}
          className={`hd-card flex scroll-mt-20 flex-col ${pos ? "lg:h-full lg:min-h-0" : "lg:sticky lg:top-0 lg:max-h-[calc(100dvh-64px-48px)]"}`}
          aria-labelledby={`${uid}-cart`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id={`${uid}-cart`} className={`${CARD_TITLE} inline-flex items-center gap-2`}>
              <ShoppingCart className="h-[18px] w-[18px] text-[var(--hd-ink-accent)]" strokeWidth={2} aria-hidden="true" />
              Keranjang
              <span className="rounded-md bg-muted px-2 py-0.5 text-[11.5px] font-bold text-muted-foreground">{count} item</span>
            </h2>
            {count > 0 && (
              <button type="button" onClick={clear} className={`${ICON_BTN} hover:!text-[var(--hd-rose)]`} aria-label="Kosongkan keranjang">
                <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="hd-scroll -mx-2 mt-3 min-h-0 flex-1 overflow-y-auto px-2">
            {lines.length === 0 ? (
              <div className="grid justify-items-center gap-1.5 rounded-[14px] px-4 py-9 text-center shadow-[inset_0_0_0_1.5px_var(--border)]">
                <Receipt className="h-7 w-7 text-[var(--hd-faint)]" strokeWidth={1.6} aria-hidden="true" />
                <p className="font-bold">Keranjang masih kosong</p>
                <p className="text-[13px] text-[var(--hd-faint)]">Ketuk produk di sebelah untuk mulai transaksi.</p>
              </div>
            ) : (
              <ul className="grid">
                <AnimatePresence initial={false}>
                  {lines.map(({ p, qty }, i) => (
                    <motion.li
                      key={p.id}
                      layout
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -12, transition: { duration: 0.15 } }}
                      transition={{ duration: 0.3, ease: EASE }}
                      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 ${i ? "border-t border-border" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">{p.name}</span>
                        <span className="block text-xs text-[var(--hd-faint)]">{rp(p.price)} / {p.unit}</span>
                      </span>
                      <span className="text-right text-sm font-extrabold">{rp(p.price * qty)}</span>
                      <span className="col-span-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQty(p, qty - 1)}
                          aria-label={`Kurangi ${p.name}`}
                          className="grid h-9 w-9 place-items-center rounded-[9px] bg-muted text-foreground transition-colors hover:bg-[var(--hd-hair-strong)]"
                        >
                          <Minus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={p.stock}
                          value={qty}
                          onChange={(e) => setQty(p, Math.floor(Number(e.target.value) || 0))}
                          aria-label={`Jumlah ${p.name}`}
                          className="hd-field hd-num !h-9 !w-14 !px-1 text-center font-extrabold"
                        />
                        <button
                          type="button"
                          onClick={() => add(p)}
                          aria-label={`Tambah ${p.name}`}
                          disabled={qty >= p.stock}
                          className="grid h-9 w-9 place-items-center rounded-[9px] bg-muted text-foreground transition-colors hover:bg-[var(--hd-hair-strong)] disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                        </button>
                        {qty >= p.stock && <span className="ml-1 text-[11.5px] font-semibold text-[var(--hd-amber)]">stok maks.</span>}
                      </span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>

          <div className="mt-3 grid gap-3.5 border-t border-border pt-3.5">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-muted-foreground">Total</span>
              <span className="text-[clamp(26px,2.4vw,32px)] font-extrabold leading-none tracking-[-0.04em]">
                <Num value={total} fmt={rp} duration={0.5} />
              </span>
            </p>

            <div>
              <p className="mb-2 text-[13px] font-bold text-muted-foreground">Metode bayar</p>
              <div role="radiogroup" aria-label="Metode bayar" className="grid grid-cols-3 gap-2">
                {METHODS.map((m) => {
                  const on = m.v === method;
                  return (
                    <button
                      key={m.v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setMethod(m.v)}
                      className={`flex h-11 items-center justify-center gap-1.5 rounded-[11px] text-[13.5px] font-bold transition-[box-shadow,background-color] ${
                        on ? "bg-[var(--hd-soft)] text-foreground shadow-[inset_0_0_0_2px_var(--hd-ink-accent)]" : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] hover:bg-muted"
                      }`}
                    >
                      <m.icon className={`h-4 w-4 ${on ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.9} aria-hidden="true" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {method === "tunai" ? (
              <div className="grid gap-2">
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Uang diterima
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={500}
                    placeholder="0"
                    value={cash}
                    onChange={(e) => setCash(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && pay()}
                    className="hd-field hd-num text-[16px] font-bold"
                  />
                </label>
                {total > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quick.map((v, i) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setCash(String(v))}
                        className="h-9 rounded-[9px] bg-muted px-3 text-[12.5px] font-bold text-foreground transition-colors hover:bg-[var(--hd-hair-strong)]"
                      >
                        {i === 0 ? "Uang pas" : rp(v)}
                      </button>
                    ))}
                  </div>
                )}
                {count > 0 && cash !== "" && (
                  <p className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-sm">
                    <span className="font-semibold text-muted-foreground">{change >= 0 ? "Kembalian" : "Kurang"}</span>
                    <b className={`text-base font-extrabold ${change >= 0 ? "text-[var(--hd-good)]" : "text-[var(--hd-rose)]"}`}>{rp(Math.abs(change))}</b>
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-xl bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
                {method === "qris" ? "Tunjukkan QRIS toko ke pembeli, lalu konfirmasi setelah dana masuk." : "Cek mutasi rekening toko, lalu konfirmasi setelah dana masuk."}
              </p>
            )}

            <motion.button
              type="button"
              whileTap={canPay ? { scale: 0.98 } : undefined}
              onClick={pay}
              aria-disabled={!canPay}
              className={`${BTN} h-12 w-full text-[15px] ${canPay ? "bg-[var(--hd-a700)] text-[var(--hd-on)] hover:bg-[var(--hd-a800)]" : "cursor-not-allowed bg-muted text-[var(--hd-faint)]"}`}
            >
              <Receipt className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
              {count === 0 ? "Pilih produk dulu" : method === "tunai" && paid < total ? "Masukkan uang diterima" : `Bayar ${rp(total)}`}
            </motion.button>
          </div>
        </motion.aside>
      </div>

      {/* ponsel & tablet: ringkasan keranjang yang melayang di atas tab bar */}
      <AnimatePresence>
        {count > 0 && (
          <motion.button
            type="button"
            onClick={() => cartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.3, ease: EASE }}
            className={`fixed inset-x-2.5 ${pos ? "bottom-[calc(12px+env(safe-area-inset-bottom))]" : "bottom-[calc(84px+env(safe-area-inset-bottom))]"} z-[35] mx-auto flex h-[52px] max-w-md items-center gap-3 rounded-[16px] bg-[var(--hd-a700)] px-4 text-[var(--hd-on)] shadow-[0_16px_40px_-14px_rgb(0_0_0/.5)] lg:hidden`}
          >
            <ShoppingCart className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
            <span className="text-sm font-bold">{count} item</span>
            <span className="ml-auto text-[15px] font-extrabold">{rp(total)}</span>
            <span className="text-[13px] font-bold opacity-80">Bayar</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ============================================================ STOK BARANG */

type StockFilter = "all" | "menipis" | "habis";
type ProductDraft = Omit<Product, "id">;

const LEVEL_PILL: Record<StockLevel, { tone: "good" | "amber" | "rose"; label: string }> = {
  aman: { tone: "good", label: "Aman" },
  menipis: { tone: "amber", label: "Menipis" },
  habis: { tone: "rose", label: "Habis" },
};
const LEVEL_RANK: Record<StockLevel, number> = { habis: 0, menipis: 1, aman: 2 };
const catLabel = (c: Cat) => CATS.find((x) => x.v === c)?.label ?? c;
/** Saran jumlah pesan: isi kembali sampai dua kali stok minimum. */
const suggestOrder = (p: Product) => Math.max(p.min * 2 - p.stock, p.min, 1);
const marginPct = (price: number, cost: number) => (price > 0 ? Math.round(((price - cost) / price) * 100) : 0);

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[30px] w-[50px] flex-none rounded-full transition-colors duration-[250ms] ${on ? "bg-[var(--hd-a700)]" : "bg-[var(--hd-hair-strong)]"}`}
    >
      <span
        aria-hidden="true"
        className="absolute left-[3px] top-[3px] h-6 w-6 rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/.25)] transition-transform duration-[350ms] ease-[cubic-bezier(.22,1,.36,1)]"
        style={{ transform: on ? "translateX(20px)" : "none" }}
      />
    </button>
  );
}

function StokView({
  ctx,
  products,
  alerts,
  onAlerts,
  onAdd,
  onEdit,
  onRestock,
}: {
  ctx: Ctx;
  products: Product[];
  alerts: StockAlerts;
  onAlerts: (a: StockAlerts) => void;
  onAdd: () => void;
  onEdit: (p: Product) => void;
  onRestock: (p: Product) => void;
}) {
  const uid = useId();
  const [filter, setFilter] = useState<StockFilter>("all");
  const [cat, setCat] = useState<CatFilter>("all");
  const q = ctx.query.trim().toLowerCase();

  const out = products.filter((p) => levelOf(p) === "habis");
  const low = products.filter((p) => levelOf(p) === "menipis");
  const value = products.reduce((a, p) => a + p.stock * p.cost, 0);
  const warnOut = alerts.out ? out.length : 0;
  const warnLow = alerts.low ? low.length : 0;
  const need = [...(alerts.out ? out : []), ...(alerts.low ? low : [])];

  const shown = products
    .filter((p) => (filter === "all" || levelOf(p) === filter) && (cat === "all" || p.cat === cat) && (!q || p.name.toLowerCase().includes(q)))
    .sort((a, b) => LEVEL_RANK[levelOf(a)] - LEVEL_RANK[levelOf(b)]);

  const kpis = [
    { label: "Jumlah barang", value: products.length, fmt: (v: number) => `${Math.round(v)}` },
    { label: "Nilai stok (modal)", value, fmt: rp },
    { label: "Stok menipis", value: low.length, fmt: (v: number) => `${Math.round(v)}` },
    { label: "Stok habis", value: out.length, fmt: (v: number) => `${Math.round(v)}` },
  ];

  const setA = (patch: Partial<StockAlerts>) => onAlerts({ ...alerts, ...patch });
  const ALERT_ROWS: { id: "low" | "out" | "onSale"; label: string; sub: string }[] = [
    { id: "low", label: "Peringatan stok menipis", sub: "Saat stok sama dengan atau di bawah stok minimum barang." },
    { id: "out", label: "Peringatan stok habis", sub: "Saat stok barang tinggal 0." },
    { id: "onSale", label: "Beri tahu saat transaksi", sub: "Muncul di kasir begitu penjualan membuat stok menipis atau habis." },
  ];

  return (
    <>
      <PageHead eyebrow="Gudang" title="Stok barang" sub="Tambah barang, atur harga, dan stok minimum. Peringatan muncul saat stok menipis atau habis.">
        <button type="button" onClick={onAdd} className={BTN_PRIMARY}>
          <PackagePlus className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Tambah barang
        </button>
      </PageHead>

      <AnimatePresence initial={false}>
        {warnOut + warnLow > 0 && (
          <motion.div
            key="warn"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: EASE }}
            className={`mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] px-4 py-3 text-[14px] ${
              warnOut
                ? "bg-[color-mix(in_srgb,var(--hd-rose)_12%,var(--card))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--hd-rose)_45%,transparent)]"
                : "bg-[color-mix(in_srgb,var(--hd-amber)_12%,var(--card))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--hd-amber)_45%,transparent)]"
            }`}
          >
            <TriangleAlert className={`h-5 w-5 flex-none ${warnOut ? "text-[var(--hd-rose)]" : "text-[var(--hd-amber)]"}`} strokeWidth={2} aria-hidden="true" />
            <p className="min-w-0 flex-1">
              {warnOut > 0 && <b className="font-extrabold">{warnOut} barang habis</b>}
              {warnOut > 0 && warnLow > 0 && " dan "}
              {warnLow > 0 && <b className="font-extrabold">{warnLow} barang menipis</b>}
              <span className="text-muted-foreground">. Segera restock supaya tidak kehilangan penjualan.</span>
            </p>
            <button type="button" className={LINK_BTN} onClick={() => setFilter(warnOut ? "habis" : "menipis")}>
              Tampilkan
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <ul className="mb-3.5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {kpis.map((k, i) => (
          <motion.li key={k.label} {...land(i)} className="hd-card !p-4">
            <p className="text-[13px] font-semibold text-muted-foreground">{k.label}</p>
            <p className="mt-1.5 truncate text-[clamp(20px,2vw,26px)] font-extrabold leading-tight tracking-[-0.035em]">
              <Num value={k.value} fmt={k.fmt} duration={0.9} />
            </p>
          </motion.li>
        ))}
      </ul>

      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ---- daftar barang ---- */}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <Seg
              id={`${uid}-lvl`}
              label="Status stok"
              value={filter}
              onChange={setFilter}
              options={[
                { v: "all", label: "Semua" },
                { v: "menipis", label: `Menipis · ${low.length}` },
                { v: "habis", label: `Habis · ${out.length}` },
              ]}
            />
            <Seg id={`${uid}-cat`} label="Kategori" value={cat} onChange={setCat} options={CATS} />
          </div>

          <motion.article {...land(4)} className="hd-card !p-0" aria-label="Daftar barang">
            <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.5fr)_auto] gap-4 border-b border-border px-5 py-3 text-xs font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)] md:grid">
              <span>Barang</span>
              <span>Harga jual</span>
              <span>Modal · margin</span>
              <span>Stok / minimum</span>
              <span className="w-[156px] text-right">Aksi</span>
            </div>
            <ul>
              {shown.map((p, i) => {
                const lv = levelOf(p);
                const fill = Math.min(1, p.stock / Math.max(1, p.min * 3));
                const m = marginPct(p.price, p.cost);
                return (
                  <li
                    key={p.id}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3.5 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.5fr)_auto] md:px-5 ${i ? "border-t border-border" : ""}`}
                  >
                    <span className="flex min-w-0 items-center gap-3 md:col-start-1 md:row-start-1">
                      <CoMark co={productMark(p)} size={34} />
                      <span className="min-w-0">
                        <span className="block truncate text-[14.5px] font-bold">{p.name}</span>
                        <span className="block truncate text-xs text-[var(--hd-faint)]">
                          {catLabel(p.cat)} · per {p.unit}
                        </span>
                      </span>
                    </span>

                    <span className="flex items-center justify-end gap-1 md:col-start-5 md:row-start-1 md:w-[156px]">
                      <Pill tone={LEVEL_PILL[lv].tone}>{LEVEL_PILL[lv].label}</Pill>
                      <button type="button" onClick={() => onRestock(p)} className={ICON_BTN} aria-label={`Stok masuk ${p.name}`} title="Stok masuk">
                        <Plus className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => onEdit(p)} className={ICON_BTN} aria-label={`Edit ${p.name}`} title="Edit barang & harga">
                        <Pencil className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </span>

                    <span className="col-span-2 grid grid-cols-3 gap-3 md:contents">
                      <span className="md:col-start-2 md:row-start-1">
                        <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)] md:hidden">Harga</span>
                        <span className="text-[14.5px] font-extrabold">{rp(p.price)}</span>
                      </span>
                      <span className="md:col-start-3 md:row-start-1">
                        <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)] md:hidden">Modal</span>
                        <span className="text-sm font-semibold">{rp(p.cost)}</span>{" "}
                        <span className={`text-xs font-bold ${m < 0 ? "text-[var(--hd-rose)]" : "text-[var(--hd-good)]"}`}>{m}%</span>
                      </span>
                      <span className="min-w-0 md:col-start-4 md:row-start-1">
                        <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)] md:hidden">Stok</span>
                        <span className="text-sm">
                          <b className="font-extrabold">{p.stock}</b> <span className="text-[var(--hd-faint)]">/ min {p.min}</span>
                        </span>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <motion.span
                            className={`block h-full rounded-full ${lv === "aman" ? "bg-[var(--hd-good)]" : lv === "menipis" ? "bg-[var(--hd-amber)]" : "bg-[var(--hd-rose)]"}`}
                            initial={false}
                            animate={{ width: `${Math.max(lv === "habis" ? 0 : 4, fill * 100)}%` }}
                            transition={{ duration: 0.5, ease: EASE }}
                          />
                        </span>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {shown.length === 0 && (
              <p className="px-5 py-8 text-center text-[13.5px] text-[var(--hd-faint)]">
                {q ? `Tidak ada barang yang cocok dengan “${ctx.query}”.` : filter === "all" ? "Belum ada barang. Tambahkan barang pertama." : "Tidak ada barang dengan status ini."}
              </p>
            )}
          </motion.article>
        </div>

        {/* ---- peringatan ---- */}
        <div className="grid min-w-0 content-start items-start gap-3.5 md:grid-cols-2 xl:sticky xl:top-0 xl:grid-cols-1">
          <motion.article {...land(2)} className="hd-card" aria-labelledby={`${uid}-alert`}>
            <h2 id={`${uid}-alert`} className={CARD_TITLE}>
              Peringatan stok
            </h2>
            <span className={CARD_SUB}>Tampil di lonceng notifikasi, menu Stok, dan kasir.</span>
            <ul className="mt-2 grid">
              {ALERT_ROWS.map((r, i) => (
                <li key={r.id} className={`flex items-center justify-between gap-4 py-3 ${i ? "border-t border-border" : ""}`}>
                  <span className="min-w-0">
                    <b className="block text-[14px] font-bold">{r.label}</b>
                    <span className={CARD_SUB}>{r.sub}</span>
                  </span>
                  <Switch on={alerts[r.id]} label={r.label} onChange={(on) => setA({ [r.id]: on })} />
                </li>
              ))}
              <li className="flex items-center justify-between gap-4 border-t border-border pt-3">
                <label htmlFor={`${uid}-defmin`} className="min-w-0">
                  <b className="block text-[14px] font-bold">Stok minimum bawaan</b>
                  <span className={CARD_SUB}>Dipakai untuk barang baru, bisa diubah per barang.</span>
                </label>
                <span className="flex flex-none items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setA({ defaultMin: Math.max(0, alerts.defaultMin - 1) })}
                    aria-label="Kurangi stok minimum bawaan"
                    className="grid h-9 w-9 place-items-center rounded-[9px] bg-muted hover:bg-[var(--hd-hair-strong)]"
                  >
                    <Minus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                  </button>
                  <input
                    id={`${uid}-defmin`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={alerts.defaultMin}
                    onChange={(e) => setA({ defaultMin: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                    className="hd-field hd-num !h-9 !w-14 !px-1 text-center font-extrabold"
                  />
                  <button
                    type="button"
                    onClick={() => setA({ defaultMin: alerts.defaultMin + 1 })}
                    aria-label="Tambah stok minimum bawaan"
                    className="grid h-9 w-9 place-items-center rounded-[9px] bg-muted hover:bg-[var(--hd-hair-strong)]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </span>
              </li>
            </ul>
          </motion.article>

          <motion.article {...land(3)} className="hd-card" aria-labelledby={`${uid}-need`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id={`${uid}-need`} className={CARD_TITLE}>
                  Perlu restock
                </h2>
                <span className={CARD_SUB}>Saran pesan: isi sampai 2× stok minimum.</span>
              </div>
              <Pill tone={need.length ? (warnOut ? "rose" : "amber") : "good"}>{need.length ? `${need.length} barang` : "Aman"}</Pill>
            </div>
            <ul className="mt-3 grid gap-2">
              {need.map((p) => (
                <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl bg-muted py-2 pl-2.5 pr-1.5">
                  <CoMark co={productMark(p)} size={28} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-bold">{p.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {p.stock === 0 ? "Habis" : `Sisa ${p.stock}`} · min {p.min} · pesan {suggestOrder(p)} {p.unit}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onRestock(p)}
                    aria-label={`Stok masuk ${p.name}`}
                    className="h-8 rounded-[9px] bg-card px-2.5 text-[12.5px] font-bold shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] hover:bg-[var(--hd-soft)]"
                  >
                    + Stok
                  </button>
                </li>
              ))}
              {need.length === 0 && (
                <li className="text-[13.5px] text-[var(--hd-faint)]">{alerts.low || alerts.out ? "Semua stok di atas minimum." : "Peringatan stok sedang dimatikan."}</li>
              )}
            </ul>
          </motion.article>
        </div>
      </div>
    </>
  );
}

/** Kerangka dialog: latar gelap, Esc untuk menutup, fokus tetap di dalam dialog. */
function Modal({ open, onClose, title, children, focusRef }: { open: boolean; onClose: () => void; title: string; children: ReactNode; focusRef?: RefObject<HTMLInputElement | null> }) {
  const uid = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => (focusRef?.current ?? boxRef.current?.querySelector<HTMLElement>("input,select,button"))?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && boxRef.current) {
        const f = [...boxRef.current.querySelectorAll<HTMLElement>("input,select,button")];
        const a = f[0];
        const b = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b?.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, focusRef]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <button type="button" tabIndex={-1} aria-label="Tutup" className="fixed inset-0 cursor-default bg-[var(--hd-scrim)] backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-t`}
            className="relative w-[min(500px,100%)] rounded-[18px] bg-card text-foreground shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/.45)]"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            <div className="grid gap-3.5 p-6">
              <h2 id={`${uid}-t`} className="text-xl font-extrabold tracking-[-0.035em]">
                {title}
              </h2>
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const FIELD_LABEL = "grid gap-1.5 text-[13px] font-bold text-muted-foreground";

function ProductDialog({
  open,
  product,
  defaultMin,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  /** null: tambah barang baru. */
  product: Product | null;
  defaultMin: number;
  onClose: () => void;
  onSave: (d: ProductDraft) => void;
  onDelete: () => void;
}) {
  const firstRef = useRef<HTMLInputElement>(null);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPrice(product ? String(product.price) : "");
    setCost(product ? String(product.cost) : "");
    setConfirmDel(false);
  }, [open, product]);

  const pr = Number(price) || 0;
  const co = Number(cost) || 0;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    if (!name || pr <= 0) return;
    onSave({
      name,
      cat: (String(f.get("cat")) as Cat) || "makanan",
      unit: String(f.get("unit") ?? "").trim() || "pcs",
      price: Math.round(pr),
      cost: Math.round(co),
      stock: Math.max(0, Math.floor(Number(f.get("stock")) || 0)),
      min: Math.max(0, Math.floor(Number(f.get("min")) || 0)),
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={product ? "Edit barang" : "Tambah barang"} focusRef={firstRef}>
      <form key={product?.id ?? "new"} onSubmit={submit} className="grid gap-3.5">
        <label className={FIELD_LABEL}>
          Nama barang
          <input ref={firstRef} name="name" required maxLength={40} defaultValue={product?.name} placeholder="mis. Kecap Manis 520 ml" className="hd-field" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Kategori
            <select name="cat" defaultValue={product?.cat ?? "makanan"} className="hd-field">
              {CATS.filter((c) => c.v !== "all").map((c) => (
                <option key={c.v} value={c.v}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD_LABEL}>
            Satuan
            <input name="unit" maxLength={12} defaultValue={product?.unit} placeholder="mis. botol" className="hd-field" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Harga jual (Rp)
            <input name="price" type="number" min={1} required inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0" className="hd-field hd-num" />
          </label>
          <label className={FIELD_LABEL}>
            Harga modal (Rp)
            <input name="cost" type="number" min={0} inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" className="hd-field hd-num" />
          </label>
        </div>
        {pr > 0 && (
          <p
            className={`rounded-xl px-3 py-2.5 text-[13px] font-semibold ${
              pr < co ? "bg-[color-mix(in_srgb,var(--hd-rose)_12%,var(--card))] text-[var(--hd-rose)]" : "bg-muted text-muted-foreground"
            }`}
          >
            {pr < co ? `Harga jual di bawah modal: rugi ${rp(co - pr)} per barang.` : `Untung ${rp(pr - co)} per barang · margin ${marginPct(pr, co)}%`}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            {product ? "Stok saat ini" : "Stok awal"}
            <input name="stock" type="number" min={0} inputMode="numeric" defaultValue={product?.stock ?? 0} className="hd-field hd-num" />
          </label>
          <label className={FIELD_LABEL}>
            Stok minimum
            <input name="min" type="number" min={0} inputMode="numeric" defaultValue={product?.min ?? defaultMin} className="hd-field hd-num" />
          </label>
        </div>
        <p className="text-[12.5px] text-[var(--hd-faint)]">Kalau stok sama dengan atau di bawah stok minimum, barang ditandai menipis dan muncul di peringatan.</p>
        <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2.5">
          {product && (
            <button
              type="button"
              onClick={() => (confirmDel ? onDelete() : setConfirmDel(true))}
              className={`${BTN} mr-auto px-3 ${confirmDel ? "bg-[var(--hd-rose)] text-white" : "text-[var(--hd-rose)] hover:bg-muted"}`}
            >
              <Trash2 className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden="true" />
              {confirmDel ? "Yakin hapus?" : "Hapus"}
            </button>
          )}
          <button type="button" onClick={onClose} className={BTN_GHOST}>
            Batal
          </button>
          <button type="submit" className={BTN_PRIMARY}>
            Simpan
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RestockDialog({ product, onClose, onSave }: { product: Product | null; onClose: () => void; onSave: (qty: number) => void }) {
  const inRef = useRef<HTMLInputElement>(null);
  const [qty, setQty] = useState("");
  useEffect(() => {
    if (product) setQty(String(suggestOrder(product)));
  }, [product]);
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  const after = product ? { ...product, stock: product.stock + n } : null;
  const lv = after ? levelOf(after) : "aman";
  const quick = product ? [...new Set([product.min, suggestOrder(product), product.min * 4].filter((v) => v > 0))] : [];

  return (
    <Modal open={!!product} onClose={onClose} title="Stok masuk" focusRef={inRef}>
      {product && after && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (n > 0) onSave(n);
          }}
          className="grid gap-3.5"
        >
          <p className="flex items-center gap-3 rounded-xl bg-muted px-3 py-2.5">
            <CoMark co={productMark(product)} size={32} />
            <span className="min-w-0">
              <b className="block truncate">{product.name}</b>
              <span className="text-xs text-muted-foreground">
                Stok sekarang {product.stock} {product.unit} · min {product.min}
              </span>
            </span>
          </p>
          <label className={FIELD_LABEL}>
            Jumlah masuk ({product.unit})
            <input ref={inRef} type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="hd-field hd-num text-[16px] font-bold" />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {quick.map((v) => (
              <button key={v} type="button" onClick={() => setQty(String(v))} className="h-9 rounded-[9px] bg-muted px-3 text-[12.5px] font-bold hover:bg-[var(--hd-hair-strong)]">
                +{v}
              </button>
            ))}
          </div>
          <p className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-sm">
            <span className="font-semibold text-muted-foreground">Stok jadi</span>
            <span className="flex items-center gap-2">
              <b className="text-base font-extrabold">{after.stock}</b>
              <Pill tone={LEVEL_PILL[lv].tone}>{LEVEL_PILL[lv].label}</Pill>
            </span>
          </p>
          <div className="mt-1.5 flex justify-end gap-2.5">
            <button type="button" onClick={onClose} className={BTN_GHOST}>
              Batal
            </button>
            <button type="submit" disabled={n <= 0} className={`${BTN_PRIMARY} disabled:opacity-50`}>
              Tambah stok
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/* ========================================================= DATA KEUANGAN */

type ExpCat = "sewa" | "gaji" | "listrik" | "operasional";

interface Expense {
  id: string;
  label: string;
  amount: number;
  cat: ExpCat;
  at: Date;
}

/** Ringkasan penjualan satu hari. */
interface DayStat {
  date: Date;
  omzet: number;
  laba: number;
  trx: number;
  items: number;
  units: Record<string, number>;
  method: Record<PayMethod, number>;
  cat: Record<Cat, number>;
}

interface Totals extends Omit<DayStat, "date"> {
  n: number;
}

interface StoreData {
  products: Product[];
  sales: Sale[];
  history: DayStat[];
  expenses: Expense[];
  /** Target omzet bulanan, dalam Rupiah. */
  target: number;
}

const EXP_CATS: { v: ExpCat; label: string; c: string }[] = [
  { v: "sewa", label: "Sewa", c: "var(--hd-cat-1)" },
  { v: "gaji", label: "Gaji", c: "var(--hd-cat-2)" },
  { v: "listrik", label: "Listrik & air", c: "var(--hd-cat-4)" },
  { v: "operasional", label: "Operasional", c: "var(--hd-cat-3)" },
];
const expOf = (c: ExpCat) => EXP_CATS.find((e) => e.v === c) ?? EXP_CATS[0]!;

const CAT_COLOR: Record<Cat, string> = { makanan: "var(--hd-cat-2)", minuman: "var(--hd-cat-1)", sembako: "var(--hd-cat-4)", rumah: "var(--hd-cat-3)" };
const METHOD_COLOR: Record<PayMethod, string> = { tunai: "var(--hd-cat-3)", qris: "var(--hd-cat-1)", transfer: "var(--hd-cat-4)" };

/** Rata-rata unit terjual per hari, dasar data riwayat contoh. */
const DAILY_BASE: Record<string, number> = { p1: 14, p2: 1.2, p3: 3, p4: 2.5, p5: 2, p6: 22, p7: 8, p8: 12, p9: 4, p10: 2, p11: 3, p12: 6, p13: 1.2, p14: 1.5, p15: 3, p16: 2.5 };
const HISTORY_DAYS = 180;

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const daysAgo = (n: number) => {
  const x = startOfDay(new Date());
  x.setDate(x.getDate() - n);
  return x;
};
const emptyCat = (): Record<Cat, number> => ({ makanan: 0, minuman: 0, sembako: 0, rumah: 0 });
const emptyMethod = (): Record<PayMethod, number> => ({ tunai: 0, qris: 0, transfer: 0 });

/** Riwayat penjualan 180 hari ke belakang (indeks 0 = kemarin). Data contoh yang stabil. */
function seedHistory(): DayStat[] {
  const rnd = seeded(2026);
  const out: DayStat[] = [];
  for (let i = 1; i <= HISTORY_DAYS; i++) {
    const date = daysAgo(i);
    const dow = date.getDay();
    const week = dow === 0 || dow === 6 ? 1.25 : dow === 5 ? 1.1 : 1;
    const trend = 1.06 - (i / HISTORY_DAYS) * 0.3;
    const units: Record<string, number> = {};
    const cat = emptyCat();
    let omzet = 0;
    let laba = 0;
    let items = 0;
    for (const p of SEED_PRODUCTS) {
      const q = Math.round((DAILY_BASE[p.id] ?? 1) * 1.6 * week * trend * (0.55 + rnd() * 0.9));
      if (q <= 0) continue;
      units[p.id] = q;
      omzet += q * p.price;
      laba += q * (p.price - p.cost);
      items += q;
      cat[p.cat] += q * p.price;
    }
    const t = 0.46 + rnd() * 0.16;
    const qr = 0.27 + rnd() * 0.12;
    out.push({ date, omzet, laba, trx: Math.max(1, Math.round(items / 3.4)), items, units, cat, method: { tunai: omzet * t, qris: omzet * qr, transfer: omzet * Math.max(0, 1 - t - qr) } });
  }
  return out;
}

/** Hari ini dihitung langsung dari transaksi kasir. */
function todayStat(sales: Sale[], products: Product[]): DayStat {
  const units: Record<string, number> = {};
  const cat = emptyCat();
  const method = emptyMethod();
  let omzet = 0;
  let laba = 0;
  let items = 0;
  for (const s of sales) {
    method[s.method] += s.total;
    for (const l of s.lines) {
      units[l.pid] = (units[l.pid] ?? 0) + l.qty;
      omzet += l.qty * l.price;
      laba += l.qty * (l.price - l.cost);
      items += l.qty;
      const c = products.find((p) => p.id === l.pid)?.cat;
      if (c) cat[c] += l.qty * l.price;
    }
  }
  return { date: startOfDay(new Date()), omzet, laba, trx: sales.length, items, units, cat, method };
}

/** Jumlahkan hari ke-lo sampai ke-hi (0 = hari ini, makin besar makin lampau). */
function sumRange(days: DayStat[], lo: number, hi: number): Totals {
  const t: Totals = { omzet: 0, laba: 0, trx: 0, items: 0, units: {}, method: emptyMethod(), cat: emptyCat(), n: 0 };
  for (let i = Math.max(0, lo); i <= Math.min(days.length - 1, hi); i++) {
    const d = days[i]!;
    t.n++;
    t.omzet += d.omzet;
    t.laba += d.laba;
    t.trx += d.trx;
    t.items += d.items;
    for (const [k, v] of Object.entries(d.units)) t.units[k] = (t.units[k] ?? 0) + v;
    for (const m of Object.keys(t.method) as PayMethod[]) t.method[m] += d.method[m];
    for (const c of Object.keys(t.cat) as Cat[]) t.cat[c] += d.cat[c];
  }
  return t;
}

function seedExpenses(): Expense[] {
  const now = new Date();
  const at = (day: number) => new Date(now.getFullYear(), now.getMonth(), Math.min(day, now.getDate()), 9, 0);
  return [
    { id: "e1", label: "Sewa kios", amount: 750_000, cat: "sewa", at: at(1) },
    { id: "e2", label: "Token listrik", amount: 200_000, cat: "listrik", at: at(2) },
    { id: "e3", label: "Plastik & kantong belanja", amount: 100_000, cat: "operasional", at: at(4) },
    { id: "e4", label: "Air PDAM", amount: 60_000, cat: "listrik", at: at(6) },
    { id: "e5", label: "Bonus kasir mingguan", amount: 150_000, cat: "gaji", at: at(7) },
  ];
}

/** Rupiah ringkas: Rp 17,5 jt · Rp 640 rb. */
const rpk = (v: number) => {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  if (a >= 1e6) return `${s}Rp ${(a / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (a >= 1e3) return `${s}Rp ${Math.round(a / 1e3)} rb`;
  return `${s}Rp ${Math.round(a)}`;
};
const pct = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 100) : 0);
const fmtDay = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });
const fmtWeekday = new Intl.DateTimeFormat("id-ID", { weekday: "short" });
const fmtWeekdayLong = new Intl.DateTimeFormat("id-ID", { weekday: "long" });
const fmtMonth = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });
const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function useDays(store: StoreData) {
  return useMemo(() => [todayStat(store.sales, store.products), ...store.history], [store.sales, store.products, store.history]);
}

/* ============================================================ DASHBOARD */

function DashboardView({ ctx, store, onAddExpense }: { ctx: Ctx; store: StoreData; onAddExpense: () => void }) {
  const uid = useId();
  const reduce = useReducedMotion();
  const { products, expenses, target } = store;
  const days = useDays(store);

  /* bulan ini vs hari yang sama bulan lalu */
  const now = new Date();
  const dom = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const prevStart = Math.round((startOfDay(now).getTime() - new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime()) / DAY);
  const month = sumRange(days, 0, dom - 1);
  const prevMonth = sumRange(days, prevStart - dom + 1, prevStart);
  const growth = pct(month.omzet, prevMonth.omzet);
  const goalPct = Math.round((month.omzet / target) * 100);
  const projection = (month.omzet / dom) * daysInMonth;
  const margin = month.omzet ? Math.round((month.laba / month.omzet) * 100) : 0;

  /* pengeluaran & laba bersih */
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const exp = expenses.filter((e) => e.at >= monthStart).sort((a, b) => b.at.getTime() - a.at.getTime());
  const expTotal = exp.reduce((a, e) => a + e.amount, 0);
  const net = month.laba - expTotal;
  const labMax = Math.max(month.laba, expTotal, 1);

  /* 7 hari terakhir */
  const week = days.slice(0, 7).reverse();
  const weekSum = week.reduce((a, d) => a + d.omzet, 0);
  const weekGrowth = pct(weekSum, sumRange(days, 7, 13).omzet);
  const max = Math.max(...week.map((d) => d.omzet), 1);
  const [bar, setBar] = useState(6);
  const barsRef = useRef<HTMLOListElement>(null);
  const [tipX, setTipX] = useState<number | null>(null);
  const [tipY, setTipY] = useState(0);
  const placeTip = useCallback(() => {
    const ol = barsRef.current;
    const el = ol?.querySelector<HTMLElement>(`[data-bar="${bar}"]`);
    if (!ol || !el) return;
    const o = ol.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setTipX(r.left + r.width / 2 - o.left);
    setTipY(r.top - o.top);
  }, [bar]);
  useEffect(() => {
    const t = setTimeout(placeTip, reduce ? 0 : 900);
    return () => clearTimeout(t);
  }, [placeTip, reduce]);
  useEffect(() => {
    const ol = barsRef.current;
    if (!ol) return;
    const ro = new ResizeObserver(() => placeTip());
    ro.observe(ol);
    return () => ro.disconnect();
  }, [placeTip]);

  /* produk terlaris 30 hari */
  const last30 = sumRange(days, 0, 29);
  const top = products
    .map((p) => ({ p, q: last30.units[p.id] ?? 0 }))
    .sort((a, b) => b.q * b.p.price - a.q * a.p.price)
    .slice(0, 5);
  const topMax = Math.max(...top.map((t) => t.q * t.p.price), 1);

  /* saran restock: perkiraan stok habis dari rata-rata 14 hari */
  const last14 = sumRange(days, 0, 13);
  const restock = products
    .map((p) => {
      const avg = (last14.units[p.id] ?? 0) / 14;
      return { p, avg, left: avg ? p.stock / avg : Infinity, order: Math.max(1, Math.ceil(avg * 14 - p.stock)) };
    })
    .filter((r) => r.left <= 7)
    .sort((a, b) => a.left - b.left)
    .slice(0, 5);

  /* insight otomatis */
  const dowSum = Array<number>(7).fill(0);
  for (let i = 1; i <= 28; i++) {
    const d = days[i];
    if (d) dowSum[d.date.getDay()]! += d.omzet;
  }
  const bestDow = dowSum.indexOf(Math.max(...dowSum));
  const bestDowName = fmtWeekdayLong.format(new Date(2026, 0, 4 + bestDow));
  const best = products.map((p) => ({ p, q: month.units[p.id] ?? 0 })).sort((a, b) => b.q - a.q)[0]!;
  const insights: ReactNode[] = [
    <>
      Omzet 7 hari terakhir <b className="text-foreground">{weekGrowth >= 0 ? "naik" : "turun"} {Math.abs(weekGrowth)}%</b> dibanding minggu sebelumnya.
    </>,
    <>
      <b className="text-foreground">{best.p.name}</b> paling laris bulan ini ({best.q} {best.p.unit}).
    </>,
    <>
      Hari paling ramai: <b className="text-foreground">{bestDowName}</b>. Pastikan stok aman sebelum hari itu.
    </>,
    <>
      Margin laba kotor <b className="text-foreground">{margin}%</b> dari omzet.
    </>,
  ];

  const h = now.getHours();
  const greet = h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 18 ? "Selamat sore" : "Selamat malam";

  return (
    <>
      <PageHead eyebrow={`Dashboard · ${fmtMonth.format(now)}`} title={greet} sub="Ini kondisi keuangan toko bulan ini, dihitung dari setiap transaksi.">
        <button type="button" className={`${BTN_GHOST} flex-1 sm:flex-none`} onClick={onAddExpense}>
          <Plus className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Catat pengeluaran
        </button>
        <Magnetic className={`${BTN_PRIMARY} flex-1 sm:flex-none`} onClick={() => ctx.go("kasir")}>
          <ShoppingCart className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Buka kasir
        </Magnetic>
      </PageHead>

      <div className="hd-dash">
        {/* hero: omzet bulan ini */}
        <motion.article {...land(0)} className="hd-card hd-hero grid grid-cols-1 gap-x-7 gap-y-[18px] sm:grid-cols-[minmax(0,1fr)_auto]" style={{ gridArea: "hero" }} aria-labelledby={`${uid}-hero`}>
          <div className="flex justify-between gap-4">
            <div className="min-w-0">
              <h2 id={`${uid}-hero`} className="text-sm font-bold text-[#c5e0e1]">
                Omzet {fmtMonth.format(now)}
              </h2>
              <p className="mt-2 text-[clamp(34px,3.8vw,52px)] font-extrabold leading-none tracking-[-0.05em]">
                <Num value={month.omzet} fmt={rp} duration={1.4} delay={0.3} />
              </p>
              <p className="mt-2.5 flex flex-wrap items-center gap-2 text-[13px] text-[#c5e0e1]">
                <Trend up={growth >= 0} onHero>
                  {Math.abs(growth)}%
                </Trend>
                dibanding {dom} hari pertama bulan lalu
              </p>
            </div>
            <button type="button" className="hd-arrow text-[#eef7f7]" aria-label="Buka laporan" onClick={() => ctx.go("reports")}>
              <ArrowUpRight className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <div className="self-end sm:col-start-1">
            <div className="relative h-2.5 overflow-hidden rounded-full bg-[rgb(238_247_247/.14)]" role="meter" aria-label="Capaian target omzet bulan ini" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, goalPct)}>
              <motion.span
                className="absolute inset-0 origin-left rounded-full"
                style={{ background: "linear-gradient(90deg,var(--hd-a400),#c6f1f3)" }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: Math.min(1, goalPct / 100) }}
                transition={{ duration: 1.4, ease: EASE, delay: 0.35 }}
              />
            </div>
            <p className="mt-2.5 flex flex-wrap gap-1 text-[13px] text-[#c5e0e1]">
              <b className="text-white">
                <Num value={goalPct} fmt={(v) => `${Math.round(v)}%`} delay={0.35} />
              </b>
              dari target {rpk(target)}
              <span className="ml-auto">Proyeksi akhir bulan {rpk(projection)}</span>
            </p>
          </div>
          <dl className="grid grid-cols-3 border-t border-[rgb(238_247_247/.16)] pt-3.5 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:grid-cols-1 sm:content-center sm:gap-1 sm:border-l sm:border-t-0 sm:pl-7 sm:pt-0">
            {[
              { k: "Laba kotor", v: <Num value={month.laba} fmt={rpk} delay={0.4} /> },
              { k: "Laba bersih", v: <Num value={net} fmt={rpk} delay={0.45} /> },
              { k: "Transaksi", v: <Num value={month.trx} fmt={(v) => `${Math.round(v)}`} delay={0.5} /> },
            ].map((s, i) => (
              <div key={s.k} className={`min-w-0 py-1 sm:py-2 ${i ? "border-l border-[rgb(238_247_247/.12)] pl-3 sm:border-l-0 sm:border-t sm:pl-0" : ""}`}>
                <dt className="text-[12.5px] font-semibold text-[#c5e0e1]">{s.k}</dt>
                <dd className="mt-0.5 truncate text-[17px] font-extrabold leading-[1.1] tracking-[-0.035em] sm:text-[22px]">{s.v}</dd>
              </div>
            ))}
          </dl>
        </motion.article>

        {/* laba bersih */}
        <motion.article {...land(1)} className="hd-card flex flex-col" style={{ gridArea: "lab" }} aria-labelledby={`${uid}-lab`}>
          <div className="flex items-start justify-between gap-3">
            <h2 id={`${uid}-lab`} className={CARD_TITLE}>
              Laba bersih bulan ini
            </h2>
            <Pill tone={net >= 0 ? "good" : "rose"}>{net >= 0 ? "Untung" : "Rugi"}</Pill>
          </div>
          <p className={`mt-3 text-[clamp(30px,2.6vw,38px)] font-extrabold leading-none tracking-[-0.045em] ${net < 0 ? "text-[var(--hd-rose)]" : ""}`}>
            <Num value={net} fmt={rp} delay={0.3} />
          </p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">
            Laba kotor dikurangi pengeluaran · margin kotor <b className="text-foreground">{margin}%</b>
          </p>
          <ul className="mt-auto grid gap-3 pt-5">
            {[
              { k: "Laba kotor", v: month.laba, c: "var(--hd-ink-accent)" },
              { k: "Pengeluaran", v: expTotal, c: "var(--hd-rose)" },
              { k: "Laba bersih", v: Math.max(0, net), c: "var(--hd-good)" },
            ].map((r, i) => (
              <li key={r.k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-[13px]">
                <span className="font-semibold text-muted-foreground">{r.k}</span>
                <b className="font-extrabold">{rp(r.v)}</b>
                <span className="col-span-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <motion.span className="block h-full origin-left rounded-full" style={{ background: r.c }} initial={{ scaleX: 0 }} animate={{ scaleX: r.v / labMax }} transition={{ duration: 0.9, ease: EASE, delay: 0.4 + i * 0.08 }} />
                </span>
              </li>
            ))}
          </ul>
        </motion.article>

        {/* penjualan 7 hari */}
        <motion.article {...land(2)} className="hd-card flex flex-col" style={{ gridArea: "wk" }} aria-labelledby={`${uid}-wk`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-wk`} className={CARD_TITLE}>
                Penjualan 7 hari
              </h2>
              <p className={CARD_SUB}>
                {rpk(weekSum)} · rata-rata {rpk(weekSum / 7)} per hari
              </p>
            </div>
            <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <li className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--hd-ink-accent)]" />
                Selesai
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--hd-mark)]" />
                Hari ini (berjalan)
              </li>
            </ul>
          </div>
          <div className="relative mt-10 flex flex-1 flex-col">
            <ol
              ref={barsRef}
              className="grid min-h-[150px] flex-1 grid-cols-7 gap-[clamp(8px,1.2vw,14px)] pb-0.5"
              style={{ background: "linear-gradient(var(--border),var(--border)) 0 calc(100% - 26px)/100% 1px no-repeat" }}
              aria-label="Omzet per hari"
            >
              {week.map((d, i) => {
                const today = i === 6;
                const on = bar === i;
                return (
                  <li key={i} className="grid min-w-0 grid-rows-[1fr_auto] gap-2">
                    <button
                      type="button"
                      data-bar={i}
                      aria-pressed={on}
                      aria-label={`${fmtWeekdayLong.format(d.date)}: ${rp(d.omzet)}${today ? " sejauh ini" : ""}`}
                      onClick={() => setBar(i)}
                      onPointerEnter={(e) => e.pointerType === "mouse" && setBar(i)}
                      onFocus={() => setBar(i)}
                      className="relative w-[min(100%,44px)] self-end justify-self-center overflow-hidden rounded-[8px_8px_3px_3px]"
                      style={{ height: `${(d.omzet / max) * 100}%`, minHeight: 18 }}
                    >
                      <motion.span
                        className="absolute inset-0 origin-bottom rounded-[inherit]"
                        style={{ background: today ? "var(--hd-mark)" : "var(--hd-ink-accent)", filter: on ? "brightness(1.08)" : undefined }}
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ duration: 0.9, ease: EASE, delay: 0.3 + i * 0.05 }}
                      />
                    </button>
                    <span className={`text-center text-xs ${today ? "font-extrabold text-foreground" : "font-semibold text-[var(--hd-faint)]"}`}>{fmtWeekday.format(d.date)}</span>
                  </li>
                );
              })}
            </ol>
            {tipX !== null && week[bar] && (
              <motion.span
                aria-hidden="true"
                className="hd-tip-notch pointer-events-none absolute left-0 top-0 z-[2] whitespace-nowrap rounded-[7px] bg-foreground px-2 py-[3px] text-[11.5px] font-bold text-card"
                initial={{ opacity: 0, x: tipX, y: tipY - 34 }}
                animate={{ opacity: 1, x: tipX, y: tipY - 34 }}
                style={{ translateX: "-50%" }}
                transition={{ duration: 0.35, ease: EASE }}
              >
                {rpk(week[bar]!.omzet)} {bar === 6 ? "hari ini" : `· ${fmtDay.format(week[bar]!.date)}`}
              </motion.span>
            )}
          </div>
        </motion.article>

        {/* produk terlaris */}
        <motion.article {...land(3)} className="hd-card" style={{ gridArea: "top" }} aria-labelledby={`${uid}-top`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-top`} className={CARD_TITLE}>
                Produk terlaris
              </h2>
              <p className={CARD_SUB}>Omzet 30 hari terakhir</p>
            </div>
            <button type="button" className={LINK_BTN} onClick={() => ctx.go("reports")}>
              Semua
            </button>
          </div>
          <ol className="mt-3.5 grid gap-3">
            {top.map(({ p, q }, i) => (
              <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                <CoMark co={productMark(p)} size={30} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{p.name}</span>
                  <span className="block text-xs text-[var(--hd-faint)]">
                    {q.toLocaleString("id-ID")} {p.unit}
                  </span>
                </span>
                <b className="text-right text-[13.5px] font-extrabold">{rpk(q * p.price)}</b>
                <span className="col-start-2 col-end-4 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <motion.span className="block h-full origin-left rounded-full bg-[var(--hd-ink-accent)]" initial={{ scaleX: 0 }} animate={{ scaleX: (q * p.price) / topMax }} transition={{ duration: 0.9, ease: EASE, delay: 0.4 + i * 0.06 }} />
                </span>
              </li>
            ))}
          </ol>
        </motion.article>

        {/* insight */}
        <motion.article {...land(4)} className="hd-card flex flex-col" style={{ gridArea: "ins", background: "var(--hd-soft)", boxShadow: "inset 0 0 0 1px color-mix(in srgb,var(--hd-ink-accent) 22%,transparent)" }} aria-labelledby={`${uid}-ins`}>
          <h2 id={`${uid}-ins`} className={`${CARD_TITLE} inline-flex items-center gap-2`}>
            <span className="grid h-[26px] w-[26px] place-items-center rounded-lg text-[var(--hd-on)]" style={{ background: "linear-gradient(135deg,var(--hd-a600),var(--hd-a950))" }} aria-hidden="true">
              <Sparkles className="h-[15px] w-[15px]" strokeWidth={1.8} />
            </span>
            Insight
          </h2>
          <ul className="mt-3.5 grid gap-3">
            {insights.map((t, i) => (
              <motion.li key={i} className="flex gap-2.5 text-[13.5px] leading-[1.45] text-muted-foreground" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: EASE, delay: 0.35 + i * 0.06 }}>
                <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-[var(--hd-ink-accent)]" />
                <span>{t}</span>
              </motion.li>
            ))}
          </ul>
        </motion.article>

        {/* pengeluaran */}
        <motion.article {...land(5)} className="hd-card flex flex-col" style={{ gridArea: "exp" }} aria-labelledby={`${uid}-exp`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-exp`} className={CARD_TITLE}>
                Pengeluaran bulan ini
              </h2>
              <p className="mt-2 text-[clamp(24px,2.2vw,30px)] font-extrabold leading-none tracking-[-0.04em]">
                <Num value={expTotal} fmt={rp} delay={0.3} />
              </p>
            </div>
            <button type="button" onClick={onAddExpense} className={`${BTN_GHOST} h-9 rounded-[9px] px-[13px] text-[13.5px]`}>
              <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Catat
            </button>
          </div>
          <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Pengeluaran per kategori: ${EXP_CATS.map((c) => `${c.label} ${rp(exp.filter((e) => e.cat === c.v).reduce((a, e) => a + e.amount, 0))}`).join(", ")}`}>
            {EXP_CATS.map((c) => (
              <motion.span
                key={c.v}
                className="basis-0"
                style={{ background: c.c }}
                initial={false}
                animate={{ flexGrow: Math.max(0.0001, exp.filter((e) => e.cat === c.v).reduce((a, e) => a + e.amount, 0)) }}
                transition={{ duration: 0.7, ease: EASE_IO }}
              />
            ))}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
            {EXP_CATS.map((c) => (
              <li key={c.v} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: c.c }} />
                {c.label}
              </li>
            ))}
          </ul>
          <ul className="mt-3 grid">
            <AnimatePresence initial={false}>
              {exp.slice(0, 6).map((e, i) => (
                <motion.li
                  key={e.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: EASE }}
                  className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2 ${i ? "border-t border-border" : ""}`}
                >
                  <span className="h-8 w-1.5 rounded-full" style={{ background: expOf(e.cat).c }} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{e.label}</span>
                    <span className="block text-xs text-[var(--hd-faint)]">
                      {fmtDay.format(e.at)} · {expOf(e.cat).label}
                    </span>
                  </span>
                  <b className="text-right text-sm font-extrabold">{rp(e.amount)}</b>
                </motion.li>
              ))}
            </AnimatePresence>
            {exp.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Belum ada pengeluaran bulan ini.</li>}
          </ul>
        </motion.article>

        {/* saran restock */}
        <motion.article {...land(6)} className="hd-card flex flex-col" style={{ gridArea: "rst" }} aria-labelledby={`${uid}-rst`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-rst`} className={CARD_TITLE}>
                Saran restock
              </h2>
              <p className={CARD_SUB}>Perkiraan habis dari rata-rata penjualan 14 hari</p>
            </div>
            <Pill tone={restock.length ? "amber" : "good"}>{restock.length ? `${restock.length} produk` : "Aman"}</Pill>
          </div>
          <ul className="mt-3.5 grid gap-2">
            {restock.map(({ p, avg, left, order }) => (
              <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl bg-muted px-2.5 py-2">
                <CoMark co={productMark(p)} size={28} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-bold">{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Stok {p.stock} · laku ±{avg.toLocaleString("id-ID", { maximumFractionDigits: 1 })}/hari · pesan {order} {p.unit}
                  </span>
                </span>
                {p.stock === 0 ? <Pill tone="rose">Habis</Pill> : <Pill tone={left < 3 ? "rose" : "amber"}>±{Math.max(1, Math.floor(left))} hari</Pill>}
              </li>
            ))}
            {restock.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Semua stok cukup untuk seminggu ke depan.</li>}
          </ul>
        </motion.article>
      </div>
    </>
  );
}

/* ============================================================ PIPELINE */

interface DragState {
  id: string;
  w: number;
  dropping: boolean;
}

function DealBody({ d, ctx, menuBtn }: { d: Deal; ctx: Ctx; menuBtn?: ReactNode }) {
  const s = stageOf(d.stage);
  const due = dueLabel(d);
  const co = ctx.coOf(d.co);
  return (
    <>
      <div className="flex items-center gap-2.5">
        <CoMark co={co} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-muted-foreground">{co.name}</span>
          <span className="block text-[14.5px] font-bold leading-[1.3] tracking-[-0.01em]">{d.title}</span>
        </span>
        {menuBtn}
      </div>
      <div className="mb-2 mt-3 flex items-baseline justify-between gap-2">
        <span className={`text-xl font-extrabold tracking-[-0.03em] ${d.stage === "won" ? "text-[var(--hd-good)]" : ""}`}>{money(d.value)}</span>
        <span className="text-xs font-bold text-muted-foreground">{Math.round(s.prob * 100)}% likely</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <motion.div className="h-full origin-left rounded-full" style={{ background: stageColor(d.stage) }} initial={false} animate={{ scaleX: s.prob }} transition={{ duration: 0.7, ease: EASE }} />
      </div>
      <div className="mt-3 flex items-center gap-2.5 text-[12.5px] text-muted-foreground">
        <span className={`inline-flex items-center gap-1.5 ${due.late ? "font-bold text-[var(--hd-rose)]" : ""}`}>
          <Clock className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden="true" />
          {due.text}
        </span>
        {d.hot && d.stage !== "won" && (
          <span className="inline-flex items-center gap-[3px] rounded-full bg-[var(--hd-rose-bg)] py-px pl-[5px] pr-[7px] text-[11.5px] font-bold text-[var(--hd-rose)]">
            <Flame className="h-[13px] w-[13px]" strokeWidth={1.8} aria-hidden="true" />
            Hot
          </span>
        )}
        <Avatar rep={ctx.repOf(d.owner)} size={28} className="ml-auto" />
      </div>
    </>
  );
}

function PipelineView({
  ctx,
  setDeals,
  overlay,
  filter,
  setFilter,
}: {
  ctx: Ctx;
  setDeals: (fn: (ds: Deal[]) => Deal[]) => void;
  overlay: HTMLElement | null;
  filter: DealFilter;
  setFilter: (f: DealFilter) => void;
}) {
  const reduce = useReducedMotion();
  const uid = useId();
  const boardRef = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState("");
  const [drag, setDrag] = useState<DragState | null>(null);
  const [over, setOver] = useState<StageId | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; up: boolean } | null>(null);
  const [pop, setPop] = useState<{ id: string; n: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const focusAfter = useRef<string | null>(null);
  const dealsRef = useRef(ctx.deals);
  dealsRef.current = ctx.deals;

  const gx = useMotionValue(0);
  const gy = useMotionValue(0);
  const sx = useSpring(gx, { stiffness: 900, damping: 60, mass: 0.6 });
  const sy = useSpring(gy, { stiffness: 900, damping: 60, mass: 0.6 });

  const q = ctx.query.trim().toLowerCase();
  const matches = useCallback(
    (d: Deal) => {
      if (filter === "mine" && d.owner !== ME) return false;
      if (filter === "hot" && (!d.hot || d.stage === "won")) return false;
      if (filter === "month" && (d.stage === "won" || d.close < 0 || d.close > 30)) return false;
      if (!q) return true;
      return `${d.title} ${ctx.coOf(d.co).name} ${ctx.repOf(d.owner).name}`.toLowerCase().includes(q);
    },
    [filter, q, ctx],
  );
  const visible = ctx.deals.filter(matches);
  const openTotal = sum(ctx.deals.filter((d) => d.stage !== "won")) || 1;

  const moveDeal = useCallback(
    (id: string, to: StageId, before: string | null | "top", announce = true) => {
      const d0 = dealsRef.current.find((x) => x.id === id);
      if (!d0) return;
      const changed = d0.stage !== to;
      setDeals((ds) => {
        const d = ds.find((x) => x.id === id);
        if (!d) return ds;
        const rest = ds.filter((x) => x.id !== id);
        const nd: Deal = { ...d, stage: to, close: to === "won" && d.stage !== "won" ? 0 : d.close };
        let idx: number;
        if (before === "top") {
          idx = rest.findIndex((x) => x.stage === to);
          if (idx < 0) idx = rest.length;
        } else if (before) {
          idx = rest.findIndex((x) => x.id === before);
          if (idx < 0) idx = rest.length;
        } else {
          let last = -1;
          rest.forEach((x, i) => {
            if (x.stage === to) last = i;
          });
          idx = last < 0 ? rest.length : last + 1;
        }
        rest.splice(idx, 0, nd);
        return rest;
      });
      if (changed && announce) setLive(`${d0.title} moved to ${stageOf(to).label}.`);
      return changed;
    },
    [setDeals],
  );

  const celebrate = useCallback(
    (id: string) => {
      const d = dealsRef.current.find((x) => x.id === id);
      if (!d) return;
      ctx.toast(`Won · ${ctx.coOf(d.co).name}, ${money(d.value)}`);
      setPop({ id, n: Date.now() });
      window.setTimeout(() => setPop(null), 700);
    },
    [ctx],
  );

  /* keep focus on a card after it re-mounts in another column */
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    boardRef.current?.querySelector<HTMLElement>(`[data-hd-deal="${id}"]`)?.focus({ preventScroll: false });
  }, [ctx.deals]);

  /* ---- drag (mouse / pen). Touch scrolls the board and uses the menu. ---- */
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, d: Deal) => {
    if (e.button !== 0 || e.pointerType === "touch" || (e.target as HTMLElement).closest("[data-hd-menu]")) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const off = { x: e.clientX - r.left, y: e.clientY - r.top };
    const fromStage = d.stage;
    let active = false;
    let overCol: StageId | null = null;

    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        active = true;
        gx.jump(r.left);
        gy.jump(r.top);
        sx.jump(r.left);
        sy.jump(r.top);
        setDrag({ id: d.id, w: r.width, dropping: false });
        document.body.style.cursor = "grabbing";
      }
      gx.set(ev.clientX - off.x);
      gy.set(ev.clientY - off.y);
      const colEl = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-hd-col]");
      const stage = (colEl?.dataset.hdCol as StageId | undefined) ?? null;
      if (stage !== overCol) {
        overCol = stage;
        setOver(stage);
      }
      if (!colEl || !stage) return;
      const sibs = [...colEl.querySelectorAll<HTMLElement>("[data-hd-deal]")].filter((c) => c.dataset.hdDeal !== d.id);
      const beforeEl = sibs.find((c) => {
        const b = c.getBoundingClientRect();
        return ev.clientY < b.top + b.height / 2;
      });
      const before = beforeEl?.dataset.hdDeal ?? null;
      const self = boardRef.current?.querySelector<HTMLElement>(`[data-hd-deal="${d.id}"]`);
      const selfCol = self?.closest<HTMLElement>("[data-hd-col]")?.dataset.hdCol;
      const next = (self?.nextElementSibling as HTMLElement | null)?.dataset.hdDeal ?? null;
      if (selfCol !== stage || next !== before) moveDeal(d.id, stage, before, false);
    };

    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.style.cursor = "";
      setOver(null);
      if (!active) return;
      const cur = dealsRef.current.find((x) => x.id === d.id);
      if (cur) setLive(`${cur.title} is in ${stageOf(cur.stage).label}.`);
      const self = boardRef.current?.querySelector<HTMLElement>(`[data-hd-deal="${d.id}"]`);
      const to = self?.getBoundingClientRect();
      if (to) {
        gx.set(to.left);
        gy.set(to.top);
      }
      setDrag((s) => (s ? { ...s, dropping: true } : s));
      window.setTimeout(() => setDrag(null), reduce ? 0 : 320);
      if (cur && cur.stage === "won" && fromStage !== "won") celebrate(d.id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /* ---- keyboard ---- */
  const onCardKey = (e: ReactKeyboardEvent<HTMLElement>, d: Deal) => {
    if (e.target !== e.currentTarget) return;
    if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const i = STAGES.findIndex((s) => s.id === d.stage) + (e.key === "ArrowRight" ? 1 : -1);
      const to = STAGES[i];
      if (!to) return;
      focusAfter.current = d.id;
      moveDeal(d.id, to.id, "top");
      if (to.id === "won") celebrate(d.id);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const btn = e.currentTarget.querySelector<HTMLButtonElement>("[data-hd-menu]");
      if (btn) openMenu(btn, d.id);
    }
  };

  /* ---- move menu ---- */
  const openMenu = (btn: HTMLButtonElement, id: string) => {
    const r = btn.getBoundingClientRect();
    const w = 210;
    const h = 232;
    menuBtnRef.current = btn;
    const up = r.bottom + 6 + h > window.innerHeight;
    setMenu({ id, x: Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)), y: up ? r.top - h - 6 : r.bottom + 6, up });
  };
  const closeMenu = useCallback((refocus = true) => {
    setMenu(null);
    if (refocus) menuBtnRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>("button:not([aria-disabled='true'])");
    first?.focus();
    const onDown = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if ((e.target as HTMLElement).closest?.("[data-hd-menu]")) return;
      closeMenu(false);
    };
    const onClose = () => closeMenu(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", onClose);
    const sc = boardRef.current;
    sc?.addEventListener("scroll", onClose);
    const main = boardRef.current?.closest("[data-hd-main]");
    main?.addEventListener("scroll", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", onClose);
      sc?.removeEventListener("scroll", onClose);
      main?.removeEventListener("scroll", onClose);
    };
  }, [menu, closeMenu]);
  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not([aria-disabled='true'])") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      closeMenu();
    } else if (e.key === "Tab") closeMenu(false);
  };

  const menuDeal = menu ? ctx.deals.find((d) => d.id === menu.id) : undefined;
  const dragDeal = drag ? ctx.deals.find((d) => d.id === drag.id) : undefined;
  const visOpen = visible.filter((d) => d.stage !== "won");

  return (
    <>
      <PageHead
        eyebrow="Sell · Deals"
        title="Pipeline"
        sub={
          <>
            Drag a deal to move it a stage, or press <Kbd>Alt</Kbd> + <Kbd>←</Kbd> <Kbd>→</Kbd> on a focused card.
          </>
        }
      >
        <Magnetic className={`${BTN_PRIMARY} flex-1 sm:flex-none`} onClick={ctx.newDeal}>
          <Plus className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          New deal
        </Magnetic>
      </PageHead>

      <motion.div className="mb-[18px] flex flex-wrap items-center justify-between gap-x-5 gap-y-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE, delay: 0.1 }}>
        <Seg
          id={`${uid}-f`}
          label="Filter deals"
          value={filter}
          onChange={setFilter}
          options={[
            { v: "all", label: "All deals" },
            { v: "mine", label: "My deals" },
            { v: "hot", label: "Hot" },
            { v: "month", label: "Closing in 30 days" },
          ]}
        />
        <p className="text-sm text-muted-foreground">
          <b className="font-bold text-foreground">
            <Num value={visible.length} fmt={(v) => `${Math.round(v)}`} duration={0.6} />
          </b>{" "}
          deals ·{" "}
          <b className="font-bold text-foreground">
            <Num value={weighted(visOpen) / 1000} fmt={(v) => `$${v.toFixed(1)}k`} duration={0.8} />
          </b>{" "}
          weighted
        </p>
      </motion.div>

      <div ref={boardRef} className="hd-scroll -mx-4 overflow-x-auto px-4 pb-1.5 sm:mx-0 sm:px-0" style={{ scrollSnapType: drag ? "none" : "x mandatory" }}>
        <div className="grid grid-cols-[repeat(5,minmax(228px,1fr))] lg:grid-cols-[repeat(5,minmax(208px,1fr))] items-start gap-3.5">
          {STAGES.map((s, ci) => {
            const inCol = visible.filter((d) => d.stage === s.id);
            const all = ctx.deals.filter((d) => d.stage === s.id);
            const share = s.id === "won" ? Math.min(1, sum(all) / (openTotal + sum(all))) : sum(all) / openTotal;
            const isOver = over === s.id;
            return (
              <motion.section
                key={s.id}
                data-hd-col={s.id}
                aria-labelledby={`${uid}-col-${s.id}`}
                className="flex min-h-[440px] snap-start flex-col rounded-[14px] p-3 transition-[background-color,box-shadow] duration-200"
                style={{
                  background: isOver ? "var(--hd-soft)" : "var(--muted)",
                  boxShadow: `inset 0 3px 0 ${stageColor(s.id)}, inset 0 0 0 ${isOver ? 2 : 1}px ${isOver ? "var(--hd-a400)" : "var(--border)"}`,
                }}
                initial={{ opacity: 0, y: 28, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.6, ease: EASE, delay: 0.1 + ci * 0.07 }}
              >
                <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-0.5 px-1 pb-3 pt-1">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: stageColor(s.id) }} aria-hidden="true" />
                  <h2 id={`${uid}-col-${s.id}`} className="text-[15px] font-bold">
                    {s.label}
                  </h2>
                  <span className="min-w-7 rounded-full bg-card px-2 py-0.5 text-center text-[12.5px] font-bold shadow-[inset_0_0_0_1px_var(--border)]" aria-label={`${inCol.length} deals`}>
                    <Num value={inCol.length} fmt={(v) => `${Math.round(v)}`} duration={0.6} delay={0.3 + ci * 0.07} />
                  </span>
                  <span className="col-start-2 col-end-4 text-[13px] font-semibold text-muted-foreground">
                    <Num value={sum(inCol) / 1000} fmt={(v) => `$${v.toFixed(1)}k`} duration={0.9} delay={0.3 + ci * 0.07} />
                  </span>
                  <span className="col-span-3 mt-2 h-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
                    <motion.i className="block h-full origin-left rounded-full" style={{ background: stageColor(s.id) }} initial={{ scaleX: 0 }} animate={{ scaleX: share }} transition={{ duration: 0.9, ease: EASE, delay: 0.4 + ci * 0.06 }} />
                  </span>
                </div>
                <div className="grid flex-1 content-start gap-3" style={{ minHeight: 60 }}>
                  {inCol.map((d) => {
                    const dragging = drag?.id === d.id;
                    const popping = pop?.id === d.id;
                    return (
                      <motion.article
                        key={d.id}
                        layoutId={`${uid}-${d.id}`}
                        layout="position"
                        data-hd-deal={d.id}
                        tabIndex={0}
                        aria-label={`${d.title}, ${ctx.coOf(d.co).name}. ${money(d.value)}. ${s.label}${d.hot ? ", hot" : ""}. ${dueLabel(d).text}. Owner ${ctx.repOf(d.owner).name}.`}
                        onPointerDown={(e) => onPointerDown(e, d)}
                        onKeyDown={(e) => onCardKey(e, d)}
                        onDragStart={(e) => e.preventDefault()}
                        className="hd-deal relative rounded-xl bg-card px-[13px] pb-[11px] pt-[13px] shadow-[inset_0_0_0_1px_var(--border),var(--hd-shadow)]"
                        initial={false}
                        animate={popping ? { scale: [1, 1.05, 0.99, 1], opacity: dragging ? 0.35 : 1 } : { scale: 1, opacity: dragging ? 0.35 : 1 }}
                        transition={{ layout: { duration: 0.5, ease: EASE_IO }, scale: { duration: 0.6 }, opacity: { duration: 0.15 } }}
                      >
                        <DealBody
                          d={d}
                          ctx={ctx}
                          menuBtn={
                            <button
                              type="button"
                              data-hd-menu
                              aria-label={`Move “${d.title}”`}
                              aria-haspopup="menu"
                              aria-expanded={menu?.id === d.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (menu?.id === d.id) closeMenu();
                                else openMenu(e.currentTarget, d.id);
                              }}
                              className="grid h-[30px] w-[30px] shrink-0 place-items-center self-start rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Ellipsis className="h-[18px] w-[18px]" aria-hidden="true" />
                            </button>
                          }
                        />
                      </motion.article>
                    );
                  })}
                  {inCol.length === 0 && <p className="rounded-[14px] px-2.5 py-[22px] text-center text-[13px] text-[var(--hd-faint)] shadow-[inset_0_0_0_1.5px_var(--border)]">Drop a deal here</p>}
                </div>
              </motion.section>
            );
          })}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>

      {overlay &&
        createPortal(
          <>
            {drag && dragDeal && (
              <motion.div
                aria-hidden="true"
                className="pointer-events-none fixed left-0 top-0 z-[70] cursor-grabbing rounded-xl bg-card px-[13px] pb-[11px] pt-[13px] shadow-[inset_0_0_0_1px_var(--border),0_30px_60px_-20px_rgb(0_0_0/.45)]"
                style={{ x: sx, y: sy, width: drag.w }}
                initial={{ rotate: 0, scale: 1 }}
                animate={drag.dropping ? { rotate: 0, scale: 1 } : { rotate: 2.5, scale: 1.04 }}
                transition={{ duration: 0.25, ease: EASE }}
              >
                <DealBody d={dragDeal} ctx={ctx} menuBtn={<span className="grid h-[30px] w-[30px] place-items-center text-muted-foreground"><Ellipsis className="h-[18px] w-[18px]" /></span>} />
              </motion.div>
            )}
            <AnimatePresence>
              {menu && menuDeal && (
                <motion.div
                  ref={menuRef}
                  role="menu"
                  aria-label="Move deal"
                  onKeyDown={onMenuKey}
                  className="fixed z-[75] w-[210px] rounded-[14px] bg-card p-1.5 shadow-[var(--hd-pop)]"
                  style={{ left: menu.x, top: menu.y, transformOrigin: menu.up ? "100% 100%" : "100% 0" }}
                  initial={{ opacity: 0, scale: 0.92, y: menu.up ? 6 : -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                  transition={{ type: "spring", stiffness: 520, damping: 30 }}
                >
                  <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)]">Move to</p>
                  {STAGES.map((s, i) => {
                    const cur = s.id === menuDeal.stage;
                    return (
                      <motion.button
                        key={s.id}
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        aria-disabled={cur}
                        initial={{ opacity: 0, x: 8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.25, delay: i * 0.03 }}
                        onClick={() => {
                          if (cur) return;
                          const id = menuDeal.id;
                          closeMenu(false);
                          focusAfter.current = id;
                          moveDeal(id, s.id, "top");
                          if (s.id === "won") celebrate(id);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-[9px] text-left text-sm font-semibold ${cur ? "cursor-default text-[var(--hd-faint)]" : "hover:bg-[var(--hd-soft)] focus-visible:bg-[var(--hd-soft)]"}`}
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: stageColor(s.id) }} aria-hidden="true" />
                        {s.label}
                        {cur ? " · current" : ""}
                      </motion.button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </>,
          overlay,
        )}
    </>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md bg-card px-1.5 py-px font-[inherit] text-[11.5px] font-semibold shadow-[inset_0_0_0_1px_var(--hd-hair-strong)]">{children}</kbd>;
}

/* ============================================================= REPORTS */

const M = 120;
const PAD = { l: 46, r: 10, t: 12, b: 4 };

function monotone(ys: number[]) {
  const n = ys.length;
  const d: number[] = [];
  const m: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] ?? 0) - (ys[i] ?? 0));
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    const a = d[i - 1] ?? 0;
    const b = d[i] ?? 0;
    m[i] = a * b <= 0 ? 0 : (a + b) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    const di = d[i] ?? 0;
    if (di === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = (m[i] ?? 0) / di;
    const b = (m[i + 1] ?? 0) / di;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * di;
      m[i + 1] = t * b * di;
    }
  }
  return (x: number) => {
    const i = Math.min(n - 2, Math.max(0, Math.floor(x)));
    const t = x - i;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * (ys[i] ?? 0) + (t3 - 2 * t2 + t) * (m[i] ?? 0) + (-2 * t3 + 3 * t2) * (ys[i + 1] ?? 0) + (t3 - t2) * (m[i + 1] ?? 0);
  };
}
const resample = (ys: number[]) => {
  const f = monotone(ys);
  return Array.from({ length: M }, (_, j) => f((j / (M - 1)) * (ys.length - 1)));
};
const niceMax = (v: number) => {
  const raw = (v * 1.06) / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag * 4;
};
interface Shape {
  cur: number[];
  prev: number[];
  max: number;
}
const shapeOf = (s: Series): Shape => ({ cur: resample(s.cur), prev: resample(s.prev), max: niceMax(Math.max(...s.cur, ...s.prev)) });

function LineChart({ data, fmtAxis, fmtVal, label }: { data: Series; fmtAxis: (v: number) => string; fmtVal: (v: number) => string; label: string }) {
  const reduce = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  const [H, setH] = useState(240);
  const [shown, setShown] = useState<Shape>(() => shapeOf(data));
  const shownRef = useRef(shown);
  const [hover, setHover] = useState(-1);
  const first = useRef(true);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setW(el.clientWidth);
      setH(window.innerWidth < 640 ? 190 : 240);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* a new range morphs the curve: both shapes share 120 points and tween */
  useEffect(() => {
    const to = shapeOf(data);
    if (first.current || reduce) {
      first.current = false;
      shownRef.current = to;
      setShown(to);
      return;
    }
    setHover(-1);
    const from = shownRef.current;
    const c = animate(0, 1, {
      duration: 0.9,
      ease: EASE_IO,
      onUpdate: (t) => {
        const lerp = (a: number, b: number) => a + (b - a) * t;
        const s: Shape = { cur: from.cur.map((v, j) => lerp(v, to.cur[j] ?? v)), prev: from.prev.map((v, j) => lerp(v, to.prev[j] ?? v)), max: lerp(from.max, to.max) };
        shownRef.current = s;
        setShown(s);
      },
    });
    return () => c.stop();
  }, [data, reduce]);

  const X = (j: number, n = M) => PAD.l + (j / (n - 1)) * (W - PAD.l - PAD.r);
  const Y = (v: number) => PAD.t + (1 - v / shown.max) * (H - PAD.t - PAD.b);
  const pathOf = (ys: number[]) => ys.map((v, j) => `${j ? "L" : "M"}${X(j).toFixed(1)},${Y(v).toFixed(1)}`).join("");
  const line = pathOf(shown.cur);
  const n = data.cur.length;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - PAD.l - PAD.r) / 70))));
  const showLbl = (i: number) => i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.6);

  const pick = (clientX: number) => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    const f = (clientX - r.left - PAD.l) / (W - PAD.l - PAD.r);
    setHover(Math.max(0, Math.min(n - 1, Math.round(f * (n - 1)))));
  };
  const hx = hover >= 0 ? X(hover, n) : 0;
  const hy = hover >= 0 ? Y(data.cur[hover] ?? 0) : 0;
  const tipW = 196;
  const tipLeft = hx + 16 + tipW > W ? hx - 16 - tipW : hx + 16;
  const gid = useId().replace(/:/g, "");

  return (
    <div
      ref={wrapRef}
      className="relative mt-[18px] rounded-lg"
      tabIndex={0}
      role="img"
      aria-label={`${label} Gunakan panah kiri dan kanan untuk membaca setiap titik.`}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={() => setHover(-1)}
      onBlur={() => setHover(-1)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setHover((h) => Math.max(0, Math.min(n - 1, h < 0 ? n - 1 : h + (e.key === "ArrowRight" ? 1 : -1))));
      }}
    >
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block w-full overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`${gid}-area`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--hd-ink-accent)" stopOpacity={0.22} />
            <stop offset="1" stopColor="var(--hd-ink-accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = Y(shown.max * f);
          return (
            <g key={f}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.l - 10} y={y + 4} textAnchor="end" fill="var(--hd-faint)" style={{ fontFamily: "inherit", fontSize: 11.5, fontWeight: 600 }}>
                {fmtAxis(shown.max * f)}
              </text>
            </g>
          );
        })}
        <motion.path d={`${line}L${X(M - 1)},${H - PAD.b}L${X(0)},${H - PAD.b}Z`} fill={`url(#${gid}-area)`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.9 }} />
        <motion.path d={pathOf(shown.prev)} fill="none" stroke="var(--hd-hatch)" strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.6 }} />
        <motion.path d={line} fill="none" stroke="var(--hd-ink-accent)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, ease: [0.45, 0, 0.55, 1], delay: 0.3 }} />
        {hover >= 0 && (
          <>
            <line x1={hx} x2={hx} y1={PAD.t} y2={H - PAD.b} stroke="var(--hd-hatch)" strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={hx} cy={hy} r={5} fill="var(--hd-ink-accent)" stroke="var(--card)" strokeWidth={3} />
          </>
        )}
      </svg>
      <div className="relative mt-2.5 h-6 text-xs font-semibold text-[var(--hd-faint)]" aria-hidden="true">
        {data.short.map((l, i) =>
          showLbl(i) ? (
            <span key={i} className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: X(i, n) }}>
              {l}
            </span>
          ) : null,
        )}
      </div>
      <AnimatePresence>
        {hover >= 0 && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-[2] rounded-xl bg-card px-3 py-2.5 text-[12.5px] text-muted-foreground shadow-[var(--hd-pop)]"
            style={{ width: tipW }}
            initial={{ opacity: 0, x: tipLeft, y: Math.max(0, Math.min(hy - 40, H - 80)) }}
            animate={{ opacity: 1, x: tipLeft, y: Math.max(0, Math.min(hy - 40, H - 80)) }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            <b className="mb-1 block text-[13px] text-foreground">{data.labels[hover]}</b>
            <p className="flex items-center gap-[7px]">
              <span className="h-1 w-4 rounded-[3px] bg-[var(--hd-ink-accent)]" />
              <span>Periode ini</span>
              <span className="ml-auto font-bold text-foreground">{fmtVal(data.cur[hover] ?? 0)}</span>
            </p>
            <p className="flex items-center gap-[7px]">
              <span className="h-0.5 w-4" style={{ background: "repeating-linear-gradient(90deg,var(--hd-hatch) 0 4px,transparent 4px 7px)" }} />
              <span>Sebelumnya</span>
              <span className="ml-auto font-bold text-foreground">{fmtVal(data.prev[hover] ?? 0)}</span>
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ReportsView({ ctx, store }: { ctx: Ctx; store: StoreData }) {
  const uid = useId();
  const [range, setRange] = useState<Range>("30");
  const [src, setSrc] = useState(0);
  const days = useDays(store);
  const n = Number(range);
  const cur = sumRange(days, 0, n - 1);
  const prev = sumRange(days, n, 2 * n - 1);

  const data = useMemo<Series>(() => {
    const c: number[] = [];
    const p: number[] = [];
    const labels: string[] = [];
    const short: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = days[i]!;
      c.push(d.omzet);
      p.push(days[i + n]?.omzet ?? 0);
      labels.push(i === 0 ? `Hari ini, ${fmtDay.format(d.date)}` : `${fmtWeekdayLong.format(d.date)}, ${fmtDay.format(d.date)}`);
      short.push(fmtDay.format(d.date));
    }
    return { cur: c, prev: p, labels, short };
  }, [days, n]);

  const avg = cur.trx ? cur.omzet / cur.trx : 0;
  const avgPrev = prev.trx ? prev.omzet / prev.trx : 0;
  const kpis = [
    { label: "Omzet", value: cur.omzet, fmt: rpk, d: pct(cur.omzet, prev.omzet) },
    { label: "Laba kotor", value: cur.laba, fmt: rpk, d: pct(cur.laba, prev.laba) },
    { label: "Transaksi", value: cur.trx, fmt: (v: number) => Math.round(v).toLocaleString("id-ID"), d: pct(cur.trx, prev.trx) },
    { label: "Rata-rata belanja", value: avg, fmt: rp, d: pct(avg, avgPrev) },
  ];

  /* kategori: porsi omzet */
  let at = 0;
  const segs = (Object.keys(CAT_COLOR) as Cat[]).map((c) => {
    const v = cur.omzet ? (cur.cat[c] / cur.omzet) * 100 : 0;
    const seg = { id: c, label: CATS.find((x) => x.v === c)?.label ?? c, c: CAT_COLOR[c], v, off: at, rp: cur.cat[c] };
    at += v;
    return seg;
  });
  const sel = segs[src] ?? segs[0]!;

  /* produk terlaris pada rentang */
  const rows = store.products
    .map((p) => ({ p, q: cur.units[p.id] ?? 0, v: (cur.units[p.id] ?? 0) * p.price }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);
  const top = rows[0]?.v || 1;

  const exportCsv = () => {
    const lines = [["Tanggal", "Omzet", "Laba kotor", "Transaksi", "Item terjual", "Tunai", "QRIS", "Transfer"].join(";")];
    for (let i = n - 1; i >= 0; i--) {
      const d = days[i]!;
      lines.push([isoDate(d.date), d.omzet, d.laba, d.trx, d.items, d.method.tunai, d.method.qris, d.method.transfer].map((x) => (typeof x === "number" ? Math.round(x) : x)).join(";"));
    }
    const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `laporan-smart-store-${n}-hari.csv`;
    a.click();
    URL.revokeObjectURL(url);
    ctx.toast(`Laporan ${n} hari diunduh (CSV)`);
  };

  return (
    <>
      <PageHead eyebrow="Keuangan" title="Laporan" sub="Omzet, laba, dan produk dari setiap transaksi kasir.">
        <Seg
          id={`${uid}-r`}
          label="Rentang waktu"
          value={range}
          onChange={setRange}
          size="lg"
          options={[
            { v: "7", label: "7 hari" },
            { v: "30", label: "30 hari" },
            { v: "90", label: "90 hari" },
          ]}
        />
        <button type="button" onClick={exportCsv} className={`${BTN_GHOST} h-[42px]`}>
          <Download className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Unduh CSV
        </button>
      </PageHead>

      <div className="hd-rgrid">
        {kpis.map((kp, i) => (
          <motion.article key={kp.label} {...land(i)} whileHover={{ y: -4 }} className="hd-card p-4 sm:p-5" style={{ gridArea: `k${i + 1}` }}>
            <p className="text-sm font-semibold text-muted-foreground">{kp.label}</p>
            <p className="mt-2.5 truncate text-[clamp(22px,2.4vw,34px)] font-extrabold leading-none tracking-[-0.045em]">
              <Num value={kp.value} fmt={kp.fmt} duration={1.1} />
            </p>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] font-semibold text-muted-foreground">
              <Trend up={kp.d >= 0}>{Math.abs(kp.d)}%</Trend>
              vs {n} hari sebelumnya
            </p>
          </motion.article>
        ))}

        <motion.article {...land(4)} className="hd-card" style={{ gridArea: "ln" }} aria-labelledby={`${uid}-ln`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-ln`} className={CARD_TITLE}>
                Omzet harian
              </h2>
              <p className={CARD_SUB}>
                {n} hari terakhir dibanding {n} hari sebelumnya
              </p>
            </div>
            <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <li className="inline-flex items-center gap-1.5">
                <span className="h-1 w-4 rounded-[3px] bg-[var(--hd-ink-accent)]" />
                Periode ini
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4" style={{ background: "repeating-linear-gradient(90deg,var(--hd-hatch) 0 4px,transparent 4px 7px)" }} />
                Periode sebelumnya
              </li>
            </ul>
          </div>
          <LineChart
            data={data}
            fmtAxis={(v) => (v ? rpk(v).replace("Rp ", "") : "0")}
            fmtVal={rp}
            label={`Omzet harian ${n} hari terakhir. Hari ini ${rp(data.cur[data.cur.length - 1] ?? 0)}.`}
          />
        </motion.article>

        <motion.article {...land(5)} className="hd-card" style={{ gridArea: "fn" }} aria-labelledby={`${uid}-fn`}>
          <h2 id={`${uid}-fn`} className={CARD_TITLE}>
            Metode bayar
          </h2>
          <p className={CARD_SUB}>Porsi omzet per metode pembayaran</p>
          <ol className="mt-[22px] grid gap-4">
            {METHODS.map((m, i) => {
              const v = cur.method[m.v];
              const p = cur.omzet ? v / cur.omzet : 0;
              return (
                <li key={m.v} className="grid grid-cols-[104px_minmax(0,1fr)_44px] items-center gap-3 text-[13.5px]">
                  <span className="font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <m.icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.9} aria-hidden="true" />
                      {m.label}
                    </span>
                    <span className={CARD_SUB}>{rpk(v)}</span>
                  </span>
                  <span className="h-[30px] overflow-hidden rounded-[9px] bg-muted" aria-hidden="true">
                    <motion.i className="block h-full origin-left rounded-[inherit]" style={{ background: METHOD_COLOR[m.v] }} initial={{ scaleX: 0 }} animate={{ scaleX: p }} transition={{ duration: 0.9, ease: EASE_IO, delay: 0.3 + i * 0.07 }} />
                  </span>
                  <span className="text-right font-extrabold">
                    <Num value={Math.round(p * 100)} fmt={(x) => `${Math.round(x)}%`} duration={0.9} />
                  </span>
                </li>
              );
            })}
          </ol>
        </motion.article>

        <motion.article {...land(6)} className="hd-card" style={{ gridArea: "sr" }} aria-labelledby={`${uid}-sr`}>
          <h2 id={`${uid}-sr`} className={CARD_TITLE}>
            Omzet per kategori
          </h2>
          <p className={CARD_SUB}>Porsi omzet {n} hari terakhir</p>
          <div className="relative mx-auto mt-4 grid w-[min(100%,200px)] place-items-center">
            <svg viewBox="0 0 160 160" className="h-auto w-full -rotate-90" aria-hidden="true">
              {segs.map((sg, i) => (
                <motion.circle
                  key={sg.id}
                  cx={80}
                  cy={80}
                  r={56}
                  pathLength={100}
                  fill="none"
                  stroke={sg.c}
                  className="cursor-pointer"
                  onPointerEnter={() => setSrc(i)}
                  initial={{ strokeDasharray: "0 100", strokeDashoffset: -sg.off - 0.7, strokeWidth: 22 }}
                  animate={{ strokeDasharray: `${Math.max(0, sg.v - 1.4)} 100`, strokeDashoffset: -sg.off - 0.7, strokeWidth: src === i ? 28 : 22 }}
                  transition={{ duration: 0.9, ease: EASE_IO, delay: 0.3 + i * 0.08, strokeWidth: { duration: 0.2 } }}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute grid justify-items-center">
              <span className="text-[32px] font-extrabold leading-none tracking-[-0.04em]">
                <Num value={sel.v} fmt={(x) => `${Math.round(x)}%`} duration={0.6} />
              </span>
              <span className="text-[13px] text-muted-foreground">{sel.label}</span>
              <span className="text-xs font-bold text-[var(--hd-faint)]">{rpk(sel.rp)}</span>
            </div>
          </div>
          <ul className="mt-[18px] grid grid-cols-2 gap-x-3.5 gap-y-1.5">
            {segs.map((sg, i) => (
              <li key={sg.id}>
                <button
                  type="button"
                  aria-pressed={src === i}
                  onClick={() => setSrc(i)}
                  className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left text-[13.5px] text-muted-foreground hover:bg-muted ${src === i ? "bg-muted" : ""}`}
                >
                  <span className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: sg.c }} aria-hidden="true" />
                  <span className="truncate">{sg.label}</span>
                  <b className="ml-auto text-foreground">{Math.round(sg.v)}%</b>
                </button>
              </li>
            ))}
          </ul>
        </motion.article>

        <motion.article {...land(7)} className="hd-card" style={{ gridArea: "ld" }} aria-labelledby={`${uid}-ld`}>
          <h2 id={`${uid}-ld`} className={CARD_TITLE}>
            Produk terlaris
          </h2>
          <p className={CARD_SUB}>Diurutkan dari omzet pada rentang ini</p>
          <ol className="mt-[18px] grid gap-3">
            {rows.map(({ p, q, v }, i) => (
              <motion.li key={p.id} layout transition={{ layout: { duration: 0.6, ease: EASE_IO } }} className="grid grid-cols-[22px_auto_minmax(0,1fr)_96px] items-center gap-x-3 gap-y-1">
                <span className="text-[13px] font-extrabold text-[var(--hd-faint)]">{i + 1}</span>
                <span className="row-span-2">
                  <CoMark co={productMark(p)} size={36} />
                </span>
                <span className="min-w-0 truncate font-bold">
                  {p.name}
                  <span className="block text-[12.5px] font-medium text-[var(--hd-faint)]">
                    {q.toLocaleString("id-ID")} {p.unit} terjual
                  </span>
                </span>
                <span className="text-right font-extrabold">
                  <Num value={v} fmt={rpk} duration={0.9} />
                </span>
                <span className="col-start-3 col-end-5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <motion.span className="block h-full origin-left rounded-full bg-[var(--hd-ink-accent)]" initial={{ scaleX: 0 }} animate={{ scaleX: v / top }} transition={{ duration: 0.9, ease: EASE, delay: 0.1 + i * 0.06 }} />
                </span>
              </motion.li>
            ))}
          </ol>
        </motion.article>

        <HistoryCard sales={store.sales} days={n} />
      </div>
    </>
  );
}

const fmtStamp = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const HISTORY_PAGE = 10;

/** Riwayat belanja: setiap transaksi kasir, dibedakan dengan kode waktunya. */
function HistoryCard({ sales, days }: { sales: Sale[]; days: number }) {
  const uid = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(HISTORY_PAGE);
  const from = startOfDay(new Date()).getTime() - (days - 1) * DAY;
  const needle = q.trim().toLowerCase();
  const inRange = sales.filter((s) => s.at.getTime() >= from);
  const shown = inRange
    .filter((s) => !needle || s.code.includes(needle) || s.lines.some((l) => l.name.toLowerCase().includes(needle)))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const sum = shown.reduce((a, s) => a + s.total, 0);

  return (
    <motion.article {...land(8)} className="hd-card" style={{ gridArea: "hx" }} aria-labelledby={`${uid}-hx`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${uid}-hx`} className={CARD_TITLE}>
            Riwayat transaksi
          </h2>
          <p className={CARD_SUB}>
            Kode transaksi = jam, menit, tanggal, bulan, tahun. Contoh <span className="font-mono font-bold text-foreground">0752101226</span> = 07.52, 10-12-26.
          </p>
        </div>
        <div className="relative w-full sm:w-[260px]">
          <label htmlFor={`${uid}-hq`} className="sr-only">
            Cari kode atau barang
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.9} aria-hidden="true" />
          <input
            id={`${uid}-hq`}
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(HISTORY_PAGE);
            }}
            placeholder="Cari kode atau barang"
            autoComplete="off"
            className="hd-field hd-search !h-10 !pl-9 text-sm"
          />
        </div>
      </div>

      <p className="mt-3 text-[13px] text-muted-foreground">
        <b className="font-bold text-foreground">{shown.length}</b> transaksi · total <b className="font-bold text-foreground">{rp(sum)}</b>
      </p>

      <div className="mt-2.5 hidden grid-cols-[150px_minmax(0,1.1fr)_minmax(0,2fr)_110px_120px_24px] gap-4 border-b border-border pb-2.5 text-xs font-bold uppercase tracking-[0.06em] text-[var(--hd-faint)] lg:grid">
        <span>Kode</span>
        <span>Waktu</span>
        <span>Barang</span>
        <span>Metode</span>
        <span className="text-right">Total</span>
        <span />
      </div>
      <ul>
        {shown.slice(0, limit).map((s, i) => {
          const M = METHODS.find((m) => m.v === s.method)!;
          const isOpen = open === s.id;
          const items = s.lines.reduce((a, l) => a + l.qty, 0);
          const laba = s.lines.reduce((a, l) => a + (l.price - l.cost) * l.qty, 0);
          return (
            <li key={s.id} className={i ? "border-t border-border" : "lg:border-t-0"}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : s.id)}
                aria-expanded={isOpen}
                aria-controls={`${uid}-d-${s.id}`}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-lg py-3 text-left transition-colors hover:bg-muted/50 lg:grid-cols-[150px_minmax(0,1.1fr)_minmax(0,2fr)_110px_120px_24px]"
              >
                <span className="font-mono text-[15px] font-extrabold tracking-[0.03em]">{s.code}</span>
                <span className="text-right text-[15px] font-extrabold lg:hidden">{rp(s.total)}</span>
                <span className="text-[13px] text-muted-foreground lg:text-sm lg:text-foreground">
                  {fmtStamp.format(s.at)} · {fmtClock.format(s.at)}
                </span>
                <span className="col-span-2 truncate text-[13px] text-[var(--hd-faint)] lg:col-span-1 lg:text-sm lg:text-muted-foreground">
                  {items} item · {s.lines.map((l) => `${l.name} ×${l.qty}`).join(", ")}
                </span>
                <span className="hidden items-center gap-1.5 text-sm font-semibold lg:inline-flex">
                  <M.icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
                  {M.label}
                </span>
                <span className="hidden text-right font-extrabold lg:block">{rp(s.total)}</span>
                <ChevronDown className={`hidden h-[18px] w-[18px] text-muted-foreground transition-transform lg:block ${isOpen ? "rotate-180" : ""}`} strokeWidth={2} aria-hidden="true" />
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    id={`${uid}-d-${s.id}`}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25, ease: EASE }}
                    className="overflow-hidden"
                  >
                    <div className="mb-3 rounded-xl bg-muted px-3.5 py-3 text-sm">
                      <ul className="grid gap-1.5">
                        {s.lines.map((l) => (
                          <li key={l.pid} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                            <span className="truncate">
                              <b className="font-bold">{l.name}</b>{" "}
                              <span className="text-muted-foreground">
                                {l.qty} × {rp(l.price)}
                              </span>
                            </span>
                            <span className="font-bold">{rp(l.qty * l.price)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-border pt-2.5 text-[13px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <M.icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                          {M.label} · laba kotor <b className="text-[var(--hd-good)]">{rp(laba)}</b>
                        </span>
                        <span>
                          Total <b className="text-foreground">{rp(s.total)}</b>
                        </span>
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="py-6 text-center text-[13.5px] text-[var(--hd-faint)]">{needle ? `Tidak ada transaksi yang cocok dengan “${q}”.` : "Belum ada transaksi pada rentang ini."}</p>
      )}
      {shown.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + HISTORY_PAGE)} className={`${BTN_GHOST} mt-2 w-full`}>
          Tampilkan {Math.min(HISTORY_PAGE, shown.length - limit)} lagi
        </button>
      )}
    </motion.article>
  );
}

/* ======================================================= CATAT PENGELUARAN */

function ExpenseDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (e: { label: string; amount: number; cat: ExpCat }) => void }) {
  const uid = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => firstRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && boxRef.current) {
        const f = [...boxRef.current.querySelectorAll<HTMLElement>("input,select,button")];
        const a = f[0];
        const b = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b?.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const label = String(f.get("label") ?? "").trim();
    const amount = Math.round(Number(f.get("amount")) || 0);
    if (!label || amount <= 0) return;
    onSave({ label, amount, cat: (String(f.get("cat")) as ExpCat) || "operasional" });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <button type="button" tabIndex={-1} aria-label="Tutup" className="absolute inset-0 cursor-default bg-[var(--hd-scrim)] backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-t`}
            className="relative w-[min(460px,100%)] rounded-[18px] bg-card text-foreground shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/.45)]"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            <form onSubmit={submit} className="grid gap-3.5 p-6">
              <h2 id={`${uid}-t`} className="text-xl font-extrabold tracking-[-0.035em]">
                Catat pengeluaran
              </h2>
              <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                Keterangan
                <input ref={firstRef} name="label" required maxLength={50} placeholder="mis. Token listrik" className="hd-field" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Jumlah (Rp)
                  <input name="amount" type="number" min={500} step={500} required inputMode="numeric" placeholder="0" className="hd-field hd-num" />
                </label>
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Kategori
                  <select name="cat" defaultValue="operasional" className="hd-field">
                    {EXP_CATS.map((c) => (
                      <option key={c.v} value={c.v}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-[12.5px] text-[var(--hd-faint)]">Dicatat dengan tanggal hari ini dan langsung mengurangi laba bersih.</p>
              <div className="mt-1.5 flex justify-end gap-2.5">
                <button type="button" onClick={onClose} className={BTN_GHOST}>
                  Batal
                </button>
                <button type="submit" className={BTN_PRIMARY}>
                  Simpan
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ============================================================ NEW DEAL */

function NewDealDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (d: { title: string; co: string; value: number; stage: StageId; hot: boolean }) => void }) {
  const uid = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => firstRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && boxRef.current) {
        const f = [...boxRef.current.querySelectorAll<HTMLElement>("input,select,button")];
        const a = f[0];
        const b = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b?.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim();
    const co = String(f.get("co") ?? "").trim();
    if (!title || !co) return;
    onSave({ title, co, value: Math.max(100, Math.round(Number(f.get("value")) || 0)), stage: (String(f.get("stage")) as StageId) || "lead", hot: f.get("hot") === "on" });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <button type="button" tabIndex={-1} aria-label="Close dialog" className="absolute inset-0 cursor-default bg-[var(--hd-scrim)] backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-t`}
            className="relative w-[min(460px,100%)] rounded-[18px] bg-card text-foreground shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/.45)]"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            <form onSubmit={submit} className="grid gap-3.5 p-6">
              <h2 id={`${uid}-t`} className="text-xl font-extrabold tracking-[-0.035em]">
                New deal
              </h2>
              <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                Deal name
                <input ref={firstRef} name="title" required maxLength={50} placeholder="e.g. Annual renewal, 40 seats" className="hd-field" />
              </label>
              <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                Company
                <input name="co" required maxLength={40} list={`${uid}-co`} placeholder="Company name" className="hd-field" />
                <datalist id={`${uid}-co`}>
                  {Object.values(COMPANIES).map((c) => (
                    <option key={c.name} value={c.name} />
                  ))}
                </datalist>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Value (USD)
                  <input name="value" type="number" min={100} max={2000000} step={100} required defaultValue={12000} inputMode="numeric" className="hd-field" />
                </label>
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Stage
                  <select name="stage" defaultValue="lead" className="hd-field">
                    {OPEN_STAGES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold">
                <input type="checkbox" name="hot" className="h-[18px] w-[18px] accent-[var(--hd-a700)]" />
                Mark as hot
              </label>
              <div className="mt-1.5 flex justify-end gap-2.5">
                <button type="button" onClick={onClose} className={BTN_GHOST}>
                  Cancel
                </button>
                <button type="submit" className={BTN_PRIMARY}>
                  Add deal
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ============================================================== SETTINGS */

interface Ramp {
  a950: string;
  a800: string;
  a700: string;
  a600: string;
  a400: string;
  a100: string;
}

/** The template's four accents, each a full ramp (app.css). Petrol is the house default. */
const ACCENTS: Record<PresetId, { label: string; ramp: Ramp }> = {
  petrol: { label: "Petrol", ramp: { a950: "#0a3338", a800: "#0d4f57", a700: "#12707a", a600: "#198591", a400: "#55b4bc", a100: "#dff1f1" } },
  indigo: { label: "Indigo", ramp: { a950: "#1d2166", a800: "#2b3196", a700: "#3f47c4", a600: "#5058d6", a400: "#8c92ec", a100: "#e8e9fb" } },
  berry: { label: "Berry", ramp: { a950: "#4a1230", a800: "#74204b", a700: "#a8336b", a600: "#bd4580", a400: "#e08bb3", a100: "#fbe8f1" } },
  ochre: { label: "Ochre", ramp: { a950: "#3f2504", a800: "#6b3f07", a700: "#9a5b0b", a600: "#b06c12", a400: "#e0a24e", a100: "#fbf0df" } },
};
const PRESET_IDS = Object.keys(ACCENTS) as PresetId[];
const accentIdOf = (hex: string): AccentId => PRESET_IDS.find((k) => ACCENTS[k].ramp.a700.toLowerCase() === hex.trim().toLowerCase()) ?? "custom";

const PREFS: { id: PrefId; label: string; sub: string }[] = [
  { id: "moves", label: "Deal moves", sub: "When a deal you own changes stage" },
  { id: "digest", label: "Daily digest", sub: "A morning summary of today’s activities" },
  { id: "stalled", label: "Stalled deals", sub: "No touch in 14 days" },
  { id: "mentions", label: "Mentions", sub: "When a teammate @mentions you" },
];

interface Profile {
  name: string;
  role: string;
  email: string;
}

interface SettingsProps {
  uid: string;
  themePick: ThemePick;
  onTheme: (t: ThemePick) => void;
  theme: Theme;
  accentId: AccentId;
  customAccent: string;
  onAccent: (a: AccentId) => void;
  profile: Profile;
  onProfile: (p: Profile) => void;
  prefs: Record<PrefId, boolean>;
  onPref: (id: PrefId, on: boolean) => void;
  goal: number;
  onGoal: (k: number) => void;
}

function SettingsView({ uid, themePick, onTheme, theme, accentId, customAccent, onAccent, profile, onProfile, prefs, onPref, goal, onGoal }: SettingsProps) {
  const [draft, setDraft] = useState<Profile>(profile);
  useEffect(() => setDraft(profile), [profile]);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const options: { id: AccentId; label: string; color: string }[] = [
    ...PRESET_IDS.map((k) => ({ id: k as AccentId, label: ACCENTS[k].label, color: ACCENTS[k].ramp.a700 })),
    ...(accentId === "custom" ? [{ id: "custom" as AccentId, label: "Custom", color: customAccent }] : []),
  ];
  const me: Rep = { id: ME, name: profile.name, tint: REP_BASE[0]!.tint };

  const onSwatchKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let i = options.findIndex((o) => o.id === accentId);
    if (e.key === "Home") i = 0;
    else if (e.key === "End") i = options.length - 1;
    else if (d) i = (i + d + options.length) % options.length;
    else return;
    e.preventDefault();
    const next = options[i];
    if (!next) return;
    onAccent(next.id);
    swatchRefs.current[i]?.focus();
  };

  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = draft.name.trim().slice(0, 40);
    if (!name) return;
    onProfile({ name, role: draft.role.trim().slice(0, 40), email: draft.email.trim() });
  };

  const field = (k: keyof Profile, label: string, type: string, auto: string) => (
    <label className="grid gap-1.5 text-[13.5px] font-bold text-muted-foreground">
      {label}
      <input
        className="hd-field"
        type={type}
        name={k}
        autoComplete={auto}
        maxLength={k === "email" ? 60 : 40}
        required={k === "name"}
        value={draft[k]}
        onChange={(e) => setDraft((p) => ({ ...p, [k]: e.target.value }))}
      />
    </label>
  );

  return (
    <div>
      <PageHead eyebrow="Workspace" title="Settings" sub="Your profile, how Smart Store looks, and what it tells you." />
      <div className="grid items-start gap-3.5 md:grid-cols-2">
        <motion.article {...land(0)} className="hd-card" aria-labelledby={`${uid}-h-prof`}>
          <h2 id={`${uid}-h-prof`} className={CARD_TITLE}>
            Profile
          </h2>
          <form className="mt-[18px] grid gap-3.5" onSubmit={save}>
            <div className="mb-1 flex items-center gap-4">
              <motion.span key={profile.name} initial={{ opacity: 0.4, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.45, ease: EASE }}>
                <Avatar rep={me} size={56} />
              </motion.span>
              <div className="min-w-0">
                <p className="truncate text-xl font-extrabold tracking-[-0.03em]">{profile.name}</p>
                <span className={CARD_SUB}>{profile.role || "Sales"}</span>
              </div>
            </div>
            {field("name", "Full name", "text", "name")}
            {field("role", "Role", "text", "organization-title")}
            {field("email", "Work email", "email", "email")}
            <button type="submit" className={`${BTN_PRIMARY} h-12 justify-self-start`}>
              Save profile
            </button>
          </form>
        </motion.article>

        <motion.article {...land(1)} className="hd-card" aria-labelledby={`${uid}-h-look`}>
          <h2 id={`${uid}-h-look`} className={CARD_TITLE}>
            Appearance
          </h2>
          <span className={CARD_SUB}>Dark is the default. System follows your device.</span>
          <p className="mb-2.5 mt-5 text-[13.5px] font-bold text-muted-foreground">Theme</p>
          <Seg
            id={`${uid}-theme`}
            label="Theme"
            value={themePick}
            onChange={onTheme}
            options={[
              { v: "light", label: "Light" },
              { v: "dark", label: "Dark" },
              { v: "system", label: "System" },
            ]}
          />
          <p id={`${uid}-lbl-accent`} className="mb-2.5 mt-5 text-[13.5px] font-bold text-muted-foreground">
            Accent
          </p>
          <div role="radiogroup" aria-labelledby={`${uid}-lbl-accent`} className="flex flex-wrap gap-2.5" onKeyDown={onSwatchKey}>
            {options.map((o, i) => {
              const on = o.id === accentId;
              return (
                <button
                  key={o.id}
                  ref={(el) => {
                    swatchRefs.current[i] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => onAccent(o.id)}
                  className={`inline-flex h-10 items-center gap-[9px] rounded-[11px] pl-[7px] pr-3.5 text-sm font-semibold transition-shadow duration-200 ${on ? "shadow-[inset_0_0_0_2px_var(--foreground)]" : "shadow-[inset_0_0_0_1.5px_var(--border)] hover:shadow-[inset_0_0_0_1.5px_var(--hd-hair-strong)]"}`}
                >
                  <span aria-hidden="true" className="h-[26px] w-[26px] rounded-[7px] shadow-[inset_0_0_0_2px_rgb(255_255_255/.25)]" style={{ background: o.color }} />
                  {o.label}
                </button>
              );
            })}
          </div>
          <div aria-hidden="true" className="mt-5 flex flex-wrap items-center gap-[22px] rounded-2xl bg-muted px-[18px] py-4">
            <div key={`${accentId}-${theme}`} className="flex h-16 items-end gap-1.5">
              {[0.45, 0.8, 0.6, 1, 0.7, 0.5].map((h, i) => (
                <motion.span
                  key={i}
                  className={`block w-3.5 origin-bottom rounded-[5px_5px_2px_2px] ${i === 3 ? "bg-[var(--hd-mark)]" : i > 3 ? "hd-hatch" : "bg-[var(--hd-ink-accent)]"}`}
                  style={{ height: `${h * 100}%` }}
                  initial={{ scaleY: 0.2 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.6, ease: EASE, delay: i * 0.05 }}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-9 items-center rounded-[9px] bg-[var(--hd-a700)] px-3.5 text-[13.5px] font-bold text-[var(--hd-on)]">New Deal</span>
              <Pill tone="live">Lead</Pill>
              <Pill tone="good">Won</Pill>
              <span className="text-[13px] font-bold text-[var(--hd-ink-accent)]">View all</span>
            </div>
          </div>
        </motion.article>

        <motion.article {...land(2)} className="hd-card" aria-labelledby={`${uid}-h-notif`}>
          <h2 id={`${uid}-h-notif`} className={CARD_TITLE}>
            Notifications
          </h2>
          <ul className="mt-2 grid">
            {PREFS.map((p, i) => {
              const on = prefs[p.id];
              return (
                <motion.li
                  key={p.id}
                  className={`flex items-center justify-between gap-4 py-3.5 ${i > 0 ? "shadow-[0_-1px_0_var(--border)]" : ""}`}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.5, ease: EASE, delay: 0.3 + i * 0.05 }}
                >
                  <span id={`${uid}-pref-${p.id}`} className="min-w-0">
                    <b className="block font-bold">{p.label}</b>
                    <span className={CARD_SUB}>{p.sub}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={p.label}
                    onClick={() => onPref(p.id, !on)}
                    className={`relative h-[30px] w-[50px] flex-none rounded-full transition-colors duration-[250ms] ${on ? "bg-[var(--hd-a700)]" : "bg-[var(--hd-hair-strong)]"}`}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute left-[3px] top-[3px] h-6 w-6 rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/.25)] transition-transform duration-[350ms] ease-[cubic-bezier(.22,1,.36,1)]"
                      style={{ transform: on ? "translateX(20px)" : "none" }}
                    />
                  </button>
                </motion.li>
              );
            })}
          </ul>
        </motion.article>

        <motion.article {...land(3)} className="hd-card" aria-labelledby={`${uid}-h-goal`}>
          <h2 id={`${uid}-h-goal`} className={CARD_TITLE}>
            Target omzet bulanan
          </h2>
          <span className={CARD_SUB}>Menggerakkan progres target di Dashboard.</span>
          <div className="mt-[18px]">
            <output htmlFor={`${uid}-goal`} className="block text-[42px] font-extrabold tracking-[-0.045em]">
              {rp(goal * 1_000_000)}
            </output>
            <input
              id={`${uid}-goal`}
              type="range"
              min={5}
              max={100}
              step={1}
              value={goal}
              onChange={(e) => onGoal(Number(e.target.value))}
              aria-label="Target omzet bulanan dalam juta Rupiah"
              aria-valuetext={`${goal} juta Rupiah`}
              className="mt-2.5 h-7 w-full accent-[var(--hd-a700)]"
            />
            <div aria-hidden="true" className="flex justify-between text-[12.5px] font-semibold text-[var(--hd-faint)]">
              <span>Rp 5 jt</span>
              <span>Rp 100 jt</span>
            </div>
          </div>
        </motion.article>
      </div>
    </div>
  );
}

/* ===================================================== FULL-TEMPLATE PAGES */

/** What each full-template page holds, taken from the template's own markup. */
const FULL: Record<FullView, { eyebrow: string; title: string; sub: string; points: string[] }> = {
  contacts: {
    eyebrow: "Sell · People",
    title: "Contacts",
    sub: "Everyone you sell to, and when you last spoke.",
    points: [
      "A contacts table with name, company, status, lifetime value and last touch, reflowing into cards on phones",
      "Filters for All, Customers, Leads and At risk, plus search across name, role, email and company",
      "A side panel per contact with Call, Email and Deal actions, lifetime value, open pipeline and their deals",
      "An activity timeline where new notes land on top, and an Add contact dialog",
    ],
  },
  activities: {
    eyebrow: "Sell · This week",
    title: "Activities",
    sub: "Calls, emails and meetings — tick them off as you go.",
    points: [
      "The week's calls, emails and meetings grouped by day, with a filter for each type",
      "Ticking one off strikes it through and fills the This week ring and the per-type meters",
      "An outreach streak over the last 14 days that lights today once anything is done",
      "A Log activity dialog with type, contact, day and time",
    ],
  },
};

const TINTS = ["#f3cdb8", "#cfe0f6", "#d6efd6", "#f1dcf2", "#f6e5b9", "#ddf0f6", "#fbe6de"];
const CO_TINTS: [string, string][] = [
  ["#6d36ad", "#efe5fb"],
  ["#1d4fa3", "#e2ebfb"],
  ["#2b6f35", "#e1f2e3"],
  ["#a8401f", "#fbe6de"],
  ["#76560f", "#f6eed7"],
  ["#0d6580", "#ddf0f6"],
  ["#9c2f63", "#fae5ee"],
];

function Block({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <div className={`relative min-w-0 rounded-[12px] bg-card shadow-[inset_0_0_0_1px_var(--border)] ${className}`}>{children}</div>;
}

function Bone({ className = "" }: { className?: string }) {
  return <span className={`block rounded-full ${/(^|\s)bg-/.test(className) ? "" : "bg-[var(--hd-hair-strong)]"} ${className}`} />;
}

function SegSketch({ n, wide = false }: { n: number; wide?: boolean }) {
  return (
    <span className="flex gap-1 rounded-[10px] bg-card p-1 shadow-[inset_0_0_0_1px_var(--border)]">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`h-6 rounded-[7px] ${i === 0 ? "w-12 bg-[var(--hd-a700)]" : `${wide ? "w-14" : "w-11"} bg-muted`} ${i > 2 ? "hidden sm:block" : ""}`} />
      ))}
    </span>
  );
}

function ContactsSketch() {
  const pills = ["bg-[var(--hd-good-bg)]", "bg-[var(--hd-soft)]", "bg-[var(--hd-rose-bg)]", "bg-[var(--hd-good-bg)]", "bg-[var(--hd-soft)]", "bg-[var(--hd-good-bg)]", "bg-[var(--hd-amber-bg)]"];
  return (
    <div className="flex flex-1 flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <SegSketch n={4} wide />
        <Bone className="h-2.5 w-16" />
      </div>
      <Block className="flex flex-1 flex-col p-3">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 border-b border-border pb-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          {[0, 1, 2, 3, 4].map((i) => (
            <Bone key={i} className={`h-2 w-1/2 bg-[var(--hd-hatch)] opacity-60 ${i > 0 && i < 4 ? "hidden sm:block" : ""} ${i === 4 ? "justify-self-end sm:justify-self-auto" : ""}`} />
          ))}
        </div>
        <div className="grid flex-1 content-evenly">
          {TINTS.map((t, i) => (
            <span key={t} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-center gap-3 border-b border-border py-2 last:border-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-8 w-8 flex-none rounded-full" style={{ background: t }} />
                <span className="grid flex-1 gap-1.5">
                  <Bone className="h-2.5 w-3/4 bg-[var(--hd-hatch)]" />
                  <Bone className="h-2 w-1/2" />
                </span>
              </span>
              <span className="hidden items-center gap-2 sm:flex">
                <span className="h-6 w-6 flex-none rounded-[7px]" style={{ background: CO_TINTS[i]![1], boxShadow: `inset 0 0 0 6px ${CO_TINTS[i]![1]}, inset 0 0 0 20px ${CO_TINTS[i]![0]}` }} />
                <Bone className="h-2 flex-1" />
              </span>
              <span className={`hidden h-5 w-16 rounded-full sm:block ${pills[i]}`} />
              <Bone className="hidden h-2.5 w-3/5 justify-self-end bg-[var(--hd-hatch)] sm:block" />
              <Bone className="h-2 w-2/3 justify-self-end sm:justify-self-auto" />
            </span>
          ))}
        </div>
      </Block>
    </div>
  );
}

function ActivitiesSketch() {
  const days = [3, 2, 1];
  const icons = ["bg-[var(--hd-soft)]", "bg-[var(--hd-amber-bg)]", "bg-[var(--hd-good-bg)]"];
  let k = 0;
  return (
    <div className="grid flex-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(170px,0.55fr)]">
      <div className="flex min-w-0 flex-col gap-2.5">
        <SegSketch n={4} />
        <div className="flex flex-1 flex-col gap-2.5">
          {days.map((n, d) => (
            <Block key={d} className="grid flex-1 content-evenly gap-2 p-3">
              <span className="flex items-center gap-2">
                <Bone className="h-2.5 w-16 bg-[var(--hd-hatch)]" />
                <Bone className="h-2 w-10" />
              </span>
              {Array.from({ length: n }, (_, i) => {
                const j = k++;
                const done = j === 0 || j === 3;
                return (
                  <span key={i} className="flex items-center gap-2.5 rounded-[10px] bg-muted px-2.5 py-1.5">
                    <span className={`h-5 w-5 flex-none rounded-[6px] ${done ? "bg-[var(--hd-a700)]" : "shadow-[inset_0_0_0_1.5px_var(--hd-hair-strong)]"}`} />
                    <span className={`h-7 w-7 flex-none rounded-[8px] ${icons[j % 3]}`} />
                    <span className="grid flex-1 gap-1.5">
                      <Bone className={`h-2.5 ${["w-3/4", "w-2/3", "w-4/5"][j % 3]} ${done ? "opacity-50" : "bg-[var(--hd-hatch)]"}`} />
                      <Bone className="h-2 w-1/2" />
                    </span>
                    <Bone className="h-2 w-9 flex-none" />
                  </span>
                );
              })}
            </Block>
          ))}
        </div>
      </div>
      <div className="hidden min-w-0 grid-rows-[1.4fr_1fr] gap-2.5 sm:grid">
        <Block className="grid content-evenly justify-items-center gap-3 p-3">
          <Bone className="h-2.5 w-1/2 justify-self-start bg-[var(--hd-hatch)]" />
          <span className="aspect-square w-[min(62%,128px)] rounded-full [mask:radial-gradient(circle,transparent_58%,#000_59%)]" style={{ background: "conic-gradient(var(--hd-a700) 0 58%,var(--muted) 0)" }} />
          <span className="grid w-full gap-2">
            {[70, 40, 55].map((w, i) => (
              <span key={i} className="flex items-center gap-2">
                <Bone className="h-2 w-12" />
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-[var(--hd-a600)]" style={{ width: `${w}%` }} />
                </span>
              </span>
            ))}
          </span>
        </Block>
        <Block className="grid content-evenly gap-3 p-3">
          <Bone className="h-2.5 w-2/3 bg-[var(--hd-hatch)]" />
          <Bone className="h-5 w-1/3 bg-[var(--hd-a700)]" />
          <span className="hd-streak">
            {[1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1].map((on, i) => (
              <span key={i} className={`aspect-square rounded-[4px] ${on ? "bg-[var(--hd-a600)]" : "bg-muted"} ${i === 13 ? "shadow-[0_0_0_2px_var(--card),0_0_0_3.5px_var(--hd-a600)]" : ""}`} />
            ))}
          </span>
        </Block>
      </div>
    </div>
  );
}

const SKETCH: Record<FullView, () => ReactNode> = {
  contacts: ContactsSketch,
  activities: ActivitiesSketch,
};

function LockedView({ id }: { id: FullView }) {
  const page = FULL[id];
  const nav = ALL_NAV.find((n) => n.id === id);
  const Icon = nav?.icon ?? Lock;
  const name = nav?.label ?? page.title;
  const Sketch = SKETCH[id];
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHead eyebrow={page.eyebrow} title={page.title} sub={page.sub} />
      <div className="hd-locked">
        <motion.section {...land(0)} className="hd-card flex flex-col" aria-label={`${name} in the full template`}>
          <div className="hd-hero relative rounded-[14px] p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-[11px] bg-white/15">
                <Icon className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[12.5px] font-bold tracking-[0.01em]">
                <Lock className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                Included in the full Halden template
              </span>
            </div>
            <h2 className="mt-4 text-[26px] font-extrabold leading-[1.15] tracking-[-0.035em] sm:text-[30px]">What this page holds in the full template</h2>
            <p className="mt-2 text-[15px] leading-[1.45] text-[#c5e0e1]">{name} is one of the pages in the complete Halden app. Here is what it does:</p>
          </div>
          <ul className="mt-5 grid gap-3.5">
            {page.points.map((pt, i) => (
              <motion.li key={pt} className="flex gap-3 text-[15.5px] font-medium leading-[1.5]" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: EASE, delay: 0.25 + i * 0.06 }}>
                <span aria-hidden="true" className="mt-[8px] h-2.5 w-2.5 flex-none rounded-full bg-[var(--hd-a600)]" />
                {pt}
              </motion.li>
            ))}
          </ul>
        </motion.section>
        <motion.div {...land(1)} aria-hidden="true" className="hd-card flex min-h-[440px] flex-col overflow-hidden !p-3 sm:!p-4">
          <div className="pointer-events-none flex flex-1 select-none flex-col rounded-[12px] bg-muted p-2.5 sm:p-3">
            <Sketch />
          </div>
        </motion.div>
      </div>
    </div>
  );
}

/* ================================================================ SHELL */

interface NavItem {
  id: View;
  label: string;
  short: string;
  icon: LucideIcon;
  /** A page that lives only in the full template. */
  full?: boolean;
}

/** Transaksi (kasir) sits first: it is the page the store opens on. Settings sits behind the gear. */
const NAV: NavItem[] = [
  { id: "kasir", label: "Transaksi", short: "Kasir", icon: ShoppingCart },
  { id: "home", label: "Dashboard", short: "Beranda", icon: LayoutDashboard },
  { id: "stok", label: "Stok", short: "Stok", icon: Package },
  { id: "pipeline", label: "Pipeline", short: "Pipeline", icon: Kanban },
  { id: "contacts", label: "Contacts", short: "Contacts", icon: Users, full: true },
  { id: "activities", label: "Activities", short: "Activities", icon: CalendarDays, full: true },
  { id: "reports", label: "Laporan", short: "Laporan", icon: ChartLine },
];
const SETTINGS_NAV: NavItem = { id: "settings", label: "Settings", short: "Settings", icon: SettingsIcon };
const ALL_NAV: NavItem[] = [...NAV, SETTINGS_NAV];
const isFull = (v: View): v is FullView => ALL_NAV.some((n) => n.id === v && n.full);

/** Phones: the working pages in the bar, the rest behind More, grouped as the template's eyebrows group them. */
const PHONE_MAIN = NAV.filter((n) => !n.full && n.id !== "pipeline");
const PHONE_MORE: { id: string; label: string; items: NavItem[] }[] = [
  { id: "sell", label: "Sell", items: NAV.filter((n) => n.full || n.id === "pipeline") },
  { id: "workspace", label: "Workspace", items: [SETTINGS_NAV] },
];

function LockMark() {
  return (
    <>
      <Lock aria-hidden="true" className="h-3 w-3 flex-none text-[var(--hd-faint)] opacity-70" strokeWidth={2.2} />
      <span className="sr-only">, full template page</span>
    </>
  );
}

function TabBar({ view, onGo, uid, stokBadge = 0, stokOut = false }: { view: View; onGo: (v: View) => void; uid: string; stokBadge?: number; stokOut?: boolean }) {
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetId = `${uid}-more`;
  const moreOn = isFull(view) || view === "settings" || view === "pipeline";
  const moreLabel = ALL_NAV.find((n) => n.id === view)?.label;

  useEffect(() => {
    if (!open) return;
    sheetRef.current?.querySelector<HTMLElement>("[data-sheet-item]")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        moreRef.current?.focus();
      }
      if (e.key === "Tab" && sheetRef.current) {
        const els = [...sheetRef.current.querySelectorAll<HTMLElement>("button")];
        const first = els[0];
        const last = els[els.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const wide = () => {
      if (mq.matches) setOpen(false);
    };
    document.addEventListener("keydown", key);
    mq.addEventListener("change", wide);
    return () => {
      document.removeEventListener("keydown", key);
      mq.removeEventListener("change", wide);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    moreRef.current?.focus();
  };

  const cell = (on: boolean) =>
    `relative isolate flex h-[52px] w-full flex-col items-center justify-center gap-0.5 rounded-[13px] text-[11px] font-semibold transition-colors ${on ? "text-foreground" : "text-muted-foreground"}`;
  const pill = (
    <motion.span
      layoutId={`${uid}-dock`}
      className="absolute inset-0 -z-10 rounded-[13px] bg-card shadow-[0_0_0_1px_var(--hd-hair-strong),0_1px_2px_rgb(0_0_0/.06)]"
      transition={{ duration: 0.55, ease: EASE_IO }}
    />
  );

  return (
    <div className="lg:hidden">
      <AnimatePresence>
        {open && (
          <motion.button
            key="scrim"
            type="button"
            tabIndex={-1}
            aria-label="Close more pages"
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[39] cursor-default bg-[var(--hd-scrim)]"
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.div
            key="sheet"
            ref={sheetRef}
            id={sheetId}
            role="dialog"
            aria-modal="true"
            aria-label="More pages"
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: "spring", stiffness: 460, damping: 32 }}
            className="fixed inset-x-2.5 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[41] mx-auto max-w-md origin-bottom-right rounded-[20px] bg-card p-2.5 shadow-[var(--hd-pop)]"
          >
            <div className="flex items-center justify-between px-2.5 pb-1 pt-1">
              <p className="text-[15px] font-extrabold tracking-[-0.02em]">More</p>
              <button type="button" onClick={close} aria-label="Close" className={ICON_BTN}>
                <X className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
            {PHONE_MORE.map((g) => (
              <nav key={g.id} aria-labelledby={`${uid}-more-${g.id}`} className="mt-1">
                <p id={`${uid}-more-${g.id}`} className="px-3 pb-1.5 pt-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--hd-faint)]">
                  {g.label}
                </p>
                <ul className="grid gap-0.5">
                  {g.items.map((n) => {
                    const on = n.id === view;
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          data-sheet-item
                          aria-current={on ? "page" : undefined}
                          onClick={() => {
                            onGo(n.id);
                            close();
                          }}
                          className={`flex h-12 w-full items-center gap-3 rounded-[12px] px-3 text-left text-[15px] font-semibold transition-colors ${on ? "bg-[var(--hd-soft)] text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                        >
                          <n.icon className={`h-5 w-5 flex-none ${on ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.8} aria-hidden="true" />
                          {n.label}
                          {n.full && (
                            <span className="ml-auto flex">
                              <LockMark />
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <nav aria-label="Primary" className="fixed inset-x-2.5 bottom-[calc(10px+env(safe-area-inset-bottom))] z-40 rounded-[18px] bg-[var(--hd-bar)] p-1.5 shadow-[0_0_0_1px_var(--hd-hair-strong),0_12px_30px_-12px_rgb(0_0_0/.3)] backdrop-blur-md backdrop-saturate-150">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {PHONE_MAIN.map((nv) => {
            const on = view === nv.id;
            return (
              <li key={nv.id}>
                <button type="button" onClick={() => onGo(nv.id)} aria-current={on ? "page" : undefined} className={cell(on)}>
                  {on && pill}
                  <span className="relative">
                    <nv.icon className={`h-5 w-5 ${on ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.8} aria-hidden="true" />
                    {nv.id === "stok" && stokBadge > 0 && (
                      <span className={`absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold leading-none text-white ${stokOut ? "bg-[var(--hd-rose)]" : "bg-[var(--hd-amber)]"}`}>
                        {stokBadge}
                        <span className="sr-only"> barang perlu restock</span>
                      </span>
                    )}
                  </span>
                  {nv.short}
                </button>
              </li>
            );
          })}
          <li>
            <button
              ref={moreRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={open ? sheetId : undefined}
              onClick={() => setOpen((o) => !o)}
              className={cell(moreOn)}
            >
              {moreOn && pill}
              <Ellipsis className={`h-5 w-5 ${moreOn ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.8} aria-hidden="true" />
              More
              {moreOn && moreLabel ? <span className="sr-only">, showing {moreLabel}</span> : null}
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}

/** Jam di header mode kasir, diperbarui tiap 15 detik. */
function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="text-right leading-tight">
      <span className="block text-[15px] font-extrabold tracking-[-0.02em]">{fmtClock.format(now)}</span>
      <span className="block text-[11.5px] font-semibold text-muted-foreground">{fmtToday.format(now)}</span>
    </time>
  );
}

const POS_KEY = "smartstore.pos";

export default function SmartStore({
  accent = "#12707a",
  workspaceName = "Smart Store",
  userName = "Amara Osei",
  monthlyTarget = 30,
  theme: themeProp = "dark",
  className = "",
}: SmartStoreProps) {
  const uid = useId();
  /* Props only set the starting look; Settings (and the top-bar toggle) own it after that.
     A later change to a prop still wins, but nothing re-syncs on mount. */
  const [themePick, setThemePick] = useState<ThemePick>(themeProp);
  const [sysDark, setSysDark] = useState(false);
  const [accentId, setAccentId] = useState<AccentId>(() => accentIdOf(accent));
  const [profile, setProfile] = useState<Profile>({ name: userName, role: "Sales lead", email: "amara@halden.app" });
  const [prefs, setPrefs] = useState<Record<PrefId, boolean>>({ moves: true, digest: true, stalled: false, mentions: true });
  const [goalK, setGoalK] = useState(monthlyTarget);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) setThemePick(themeProp);
  }, [themeProp]);
  useEffect(() => {
    if (mounted.current) setAccentId(accentIdOf(accent));
  }, [accent]);
  useEffect(() => {
    if (mounted.current) setProfile((p) => ({ ...p, name: userName }));
  }, [userName]);
  useEffect(() => {
    if (mounted.current) setGoalK(monthlyTarget);
  }, [monthlyTarget]);
  useEffect(() => {
    mounted.current = true;
  }, []);
  useEffect(() => {
    if (themePick !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSysDark(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [themePick]);
  const theme: Theme = themePick === "system" ? (sysDark ? "dark" : "light") : themePick;
  const ramp = accentId === "custom" ? null : ACCENTS[accentId].ramp;
  const accentVars: Record<string, string> = ramp
    ? { "--hd-accent": ramp.a700, "--hd-a950": ramp.a950, "--hd-a800": ramp.a800, "--hd-a600": ramp.a600, "--hd-a400": ramp.a400, "--hd-a100": ramp.a100 }
    : { "--hd-accent": accent };
  const accentStyle = accentVars as CSSProperties;
  /* Toko membuka aplikasi langsung di halaman Transaksi. */
  const [view, setView] = useState<View>("kasir");
  const [deals, setDealsState] = useState<Deal[]>(SEED_DEALS);
  const [products, setProducts] = useState<Product[]>(SEED_PRODUCTS);
  const [alerts, setAlerts] = useState<StockAlerts>({ low: true, out: true, onSale: true, defaultMin: 5 });
  const [prodDialog, setProdDialog] = useState<{ open: boolean; product: Product | null }>({ open: false, product: null });
  const [restockFor, setRestockFor] = useState<Product | null>(null);
  const [sales, setSales] = useState<Sale[]>(seedSales);
  const [history] = useState<DayStat[]>(seedHistory);
  const [expenses, setExpenses] = useState<Expense[]>(seedExpenses);
  const [expDialog, setExpDialog] = useState(false);
  const [extraCos, setExtraCos] = useState<Record<string, Company>>({});
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filter, setFilter] = useState<DealFilter>("all");
  const [notices, setNotices] = useState<Notice[]>(SEED_NOTICES);
  const [trayOpen, setTrayOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ id: number; msg: string } | null>(null);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const newBtnFocus = useRef<HTMLElement | null>(null);

  const meName = profile.name;
  const reps = useMemo<Rep[]>(() => REP_BASE.map((r) => (r.id === ME ? { ...r, name: meName } : r)), [meName]);
  const repOf = useCallback((id: RepId) => reps.find((r) => r.id === id) ?? reps[0]!, [reps]);
  const coOf = useCallback((key: string) => companyOf(key, extraCos), [extraCos]);
  const goal = Math.max(1, goalK);
  const openCount = deals.filter((d) => d.stage !== "won").length;
  const unread = notices.filter((x) => !x.read).length;

  const toast = useCallback((msg: string) => setToastMsg({ id: Date.now(), msg }), []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), toastMsg.msg.length > 70 ? 4200 : 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  /* Satu transaksi: catat penjualan dan kurangi stok sekaligus. */
  const checkout = (lines: SaleLine[], method: PayMethod): { sale: Sale; warn: string | null } => {
    const at = new Date();
    const sale: Sale = {
      id: `s${Date.now()}`,
      no: (sales[sales.length - 1]?.no ?? 0) + 1,
      code: makeCode(
        at,
        sales.map((x) => x.code),
      ),
      at,
      lines,
      total: totalOf(lines),
      method,
    };
    setSales((s) => [...s, sale]);
    setProducts((ps) =>
      ps.map((p) => {
        const l = lines.find((x) => x.pid === p.id);
        return l ? { ...p, stock: Math.max(0, p.stock - l.qty) } : p;
      }),
    );
    /* peringatan: barang yang baru saja melewati batas karena transaksi ini */
    const gone: string[] = [];
    const thin: string[] = [];
    for (const l of lines) {
      const p = products.find((x) => x.id === l.pid);
      if (!p) continue;
      const after = Math.max(0, p.stock - l.qty);
      if (after === 0 && p.stock > 0 && alerts.out) gone.push(p.name);
      else if (after > 0 && after <= p.min && p.stock > p.min && alerts.low) thin.push(`${p.name} sisa ${after}`);
    }
    const parts = [gone.length ? `Habis: ${gone.join(", ")}` : "", thin.length ? `Menipis: ${thin.join(", ")}` : ""].filter(Boolean);
    return { sale, warn: alerts.onSale && parts.length ? parts.join(" · ") : null };
  };

  const saveProduct = (d: ProductDraft) => {
    const editing = prodDialog.product;
    if (editing) {
      setProducts((ps) => ps.map((p) => (p.id === editing.id ? { ...p, ...d } : p)));
      toast(`${d.name} diperbarui`);
    } else {
      setProducts((ps) => [...ps, { id: `p${Date.now()}`, ...d }]);
      toast(`${d.name} ditambahkan ke daftar barang`);
    }
    setProdDialog({ open: false, product: null });
  };
  const deleteProduct = () => {
    const target = prodDialog.product;
    if (!target) return;
    setProducts((ps) => ps.filter((p) => p.id !== target.id));
    setProdDialog({ open: false, product: null });
    toast(`${target.name} dihapus`);
  };
  const restock = (qty: number) => {
    const target = restockFor;
    if (!target) return;
    setProducts((ps) => ps.map((p) => (p.id === target.id ? { ...p, stock: p.stock + qty } : p)));
    setRestockFor(null);
    toast(`Stok ${target.name} +${qty} → ${target.stock + qty} ${target.unit}`);
  };
  const closeProdDialog = useCallback(() => setProdDialog({ open: false, product: null }), []);
  const closeRestock = useCallback(() => setRestockFor(null), []);

  /* barang yang perlu diperingatkan, sesuai pengaturan di halaman Stok */
  const stockWarn = products
    .filter((p) => (alerts.out && levelOf(p) === "habis") || (alerts.low && levelOf(p) === "menipis"))
    .sort((a, b) => a.stock - a.min - (b.stock - b.min));
  const stockOut = stockWarn.some((p) => p.stock === 0);

  /* Mode kasir: satu layar penuh khusus transaksi. Diingat per perangkat,
     jadi perangkat kasir langsung terbuka di mode ini. */
  const [pos, setPos] = useState(() => {
    try {
      return localStorage.getItem(POS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(POS_KEY, pos ? "1" : "0");
    } catch {
      /* penyimpanan diblokir: mode tetap jalan, hanya tidak diingat */
    }
  }, [pos]);
  useEffect(() => {
    const sync = () => setIsFs(!!document.fullscreenElement);
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const viewRef = useRef<View>("kasir");
  const go = useCallback((v: View, keepQuery = false) => {
    setTrayOpen(false);
    if (viewRef.current === v) return;
    viewRef.current = v;
    setView(v);
    if (!keepQuery) setQuery("");
    mainRef.current?.scrollTo({ top: 0 });
    if (window.innerWidth < 1024) window.scrollTo({ top: 0 });
  }, []);

  const enterPos = () => {
    go("kasir", true);
    setPos(true);
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const exitPos = () => {
    setPos(false);
    setQuery("");
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
  };

  const goPipeline = useCallback(
    (f: DealFilter) => {
      setFilter(f);
      go("pipeline");
    },
    [go],
  );

  const setDeals = useCallback((fn: (ds: Deal[]) => Deal[]) => setDealsState(fn), []);

  const newDeal = useCallback(() => {
    newBtnFocus.current = document.activeElement as HTMLElement | null;
    setDialog(true);
  }, []);
  const closeDialog = useCallback(() => {
    setDialog(false);
    newBtnFocus.current?.focus();
  }, []);

  const saveDeal = (x: { title: string; co: string; value: number; stage: StageId; hot: boolean }) => {
    const known = Object.entries({ ...COMPANIES, ...extraCos }).find(([, c]) => c.name.toLowerCase() === x.co.toLowerCase());
    let key = known?.[0];
    if (!key) {
      key = `co-${x.co.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const [f, b] = NEW_CO_PALETTE[Object.keys(extraCos).length % NEW_CO_PALETTE.length] ?? NEW_CO_PALETTE[0]!;
      const k2 = key;
      setExtraCos((m) => ({ ...m, [k2]: { name: x.co, f, b } }));
    }
    const d: Deal = { id: `d${Date.now()}`, title: x.title, co: key, value: x.value, stage: x.stage, close: 30, owner: ME, hot: x.hot };
    setDealsState((ds) => {
      const i = ds.findIndex((y) => y.stage === d.stage);
      const next = [...ds];
      next.splice(i < 0 ? 0 : i, 0, d);
      return next;
    });
    setDialog(false);
    setFilter("all");
    go("pipeline");
    toast(`“${x.title}” added to ${stageOf(x.stage).label}`);
  };

  /* tray: Esc and outside click close it */
  useEffect(() => {
    if (!trayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTrayOpen(false);
        bellRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (trayRef.current?.contains(e.target as Node) || bellRef.current?.contains(e.target as Node)) return;
      setTrayOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [trayOpen]);

  const ctx: Ctx = { deals, reps, repOf, coOf, goal, go, goPipeline, query, toast, newDeal };
  const searchLabel = view === "pipeline" ? "Search deals" : view === "kasir" ? "Cari produk" : view === "stok" ? "Cari barang" : "Cari produk (buka kasir)";
  /* Di luar kasir & pipeline, Enter di kolom cari membuka kasir dengan kata kunci itu. */
  const searchJumps = view !== "kasir" && view !== "pipeline" && view !== "stok";
  const store: StoreData = { products, sales, history, expenses, target: goal * 1_000_000 };
  const openExpense = () => {
    newBtnFocus.current = document.activeElement as HTMLElement | null;
    setExpDialog(true);
  };
  const closeExpense = useCallback(() => {
    setExpDialog(false);
    newBtnFocus.current?.focus();
  }, []);
  const saveExpense = (x: { label: string; amount: number; cat: ExpCat }) => {
    setExpenses((es) => [...es, { id: `e${Date.now()}`, ...x, at: new Date() }]);
    closeExpense();
    toast(`Pengeluaran dicatat · ${x.label}, ${rp(x.amount)}`);
  };

  const onNavKey = (e: ReactKeyboardEvent<HTMLElement>, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const list = e.currentTarget.closest("[data-hd-nav]")?.querySelectorAll<HTMLButtonElement>("button");
    if (!list?.length) return;
    list[(i + d + list.length) % list.length]?.focus();
  };

  const searchField = (
    <form
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        if (searchJumps && query.trim()) {
          go("kasir", true);
        }
      }}
    >
      <label className="sr-only" htmlFor={`${uid}-search`}>
        {searchLabel}
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
      <input
        id={`${uid}-search`}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={searchJumps ? "Cari produk" : searchLabel}
        autoComplete="off"
        className="hd-search h-[38px] w-full rounded-[10px] border-0 bg-card pl-[38px] pr-3 text-sm text-foreground shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] outline-none placeholder:text-[var(--hd-faint)] focus-visible:shadow-[inset_0_0_0_1px_var(--hd-a600),0_0_0_3px_color-mix(in_srgb,var(--hd-a600)_20%,transparent)]"
      />
    </form>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`hd-root ${theme === "dark" ? "dark hd-dark" : ""} relative flex min-h-[100dvh] w-full flex-col bg-background text-foreground lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden ${className}`}
        style={accentStyle}
      >
        <style>{STYLE}</style>

        {/* ---- mode kasir: bar tipis, hanya yang dibutuhkan saat transaksi ---- */}
        {pos && (
          <header className="sticky top-0 z-30 shrink-0 bg-[var(--hd-bar)] shadow-[0_1px_0_var(--border)] backdrop-blur-md backdrop-saturate-150">
            <div className="flex h-16 w-full items-center gap-2.5 px-3 sm:gap-3 lg:px-5">
              <span className="inline-flex shrink-0 items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--hd-a700)] text-[var(--hd-on)]" aria-hidden="true">
                  <Store className="h-[18px] w-[18px]" strokeWidth={2} />
                </span>
                <span className="hidden text-[19px] font-extrabold tracking-[-0.04em] md:inline">{workspaceName}</span>
                <span className="hidden rounded-md bg-[var(--hd-soft)] px-2 py-1 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--hd-ink-accent)] sm:inline">Mode kasir</span>
              </span>
              <div className="min-w-0 flex-1 sm:max-w-md lg:ml-4">{searchField}</div>
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
                <span className="mr-2 hidden lg:block">
                  <LiveClock />
                </span>
                <span className="mr-1.5 hidden rounded-[10px] bg-muted px-3 py-1.5 text-right leading-tight xl:block">
                  <span className="block text-[15px] font-extrabold">{sales.length}</span>
                  <span className="block text-[11px] font-semibold text-muted-foreground">transaksi hari ini</span>
                </span>
                <button type="button" className={`${ICON_BTN} hidden sm:grid`} onClick={toggleFs} aria-label={isFs ? "Keluar layar penuh" : "Layar penuh"} title={isFs ? "Keluar layar penuh" : "Layar penuh"}>
                  {isFs ? <Minimize2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /> : <Maximize2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />}
                </button>
                <button type="button" className={ICON_BTN} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setThemePick(theme === "dark" ? "light" : "dark")}>
                  {theme === "dark" ? <Moon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /> : <Sun className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  onClick={exitPos}
                  className="ml-1 inline-flex h-[38px] items-center gap-2 rounded-[10px] px-3 text-sm font-bold text-foreground shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] transition-colors hover:bg-muted"
                  aria-label="Kelola toko"
                  title="Kembali ke mode kelola (dashboard, laporan, pengaturan)"
                >
                  <LayoutDashboard className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                  <span className="hidden sm:inline" aria-hidden="true">Kelola toko</span>
                </button>
              </div>
            </div>
          </header>
        )}

        {/* ---- top bar: brand, the places, tools ---- */}
        {!pos && (
        <header className="sticky top-0 z-30 shrink-0 bg-[var(--hd-bar)] shadow-[0_1px_0_var(--border)] backdrop-blur-md backdrop-saturate-150">
          <div className="mx-auto flex h-16 w-full max-w-[100rem] items-center gap-3 px-4 lg:gap-5 lg:px-6">
            <button type="button" onClick={() => go("kasir")} className="inline-flex shrink-0 items-center gap-2.5 rounded-[10px]" aria-label={`${workspaceName}, transaksi`}>
              <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--hd-a700)] text-[var(--hd-on)]" aria-hidden="true">
                <Store className="h-[18px] w-[18px]" strokeWidth={2} />
              </span>
              <span className="text-[19px] font-extrabold tracking-[-0.04em]">{workspaceName}</span>
            </button>

            <nav aria-label="Primary" className="ml-2 hidden lg:block">
              <ul className="flex gap-0.5" data-hd-nav>
                {NAV.map((nv, i) => {
                  const on = view === nv.id;
                  return (
                    <li key={nv.id}>
                      <button
                        type="button"
                        onClick={() => go(nv.id)}
                        onKeyDown={(e) => onNavKey(e, i)}
                        aria-current={on ? "page" : undefined}
                        title={nv.label}
                        className={`relative isolate flex h-[38px] items-center gap-1.5 whitespace-nowrap rounded-[10px] px-[11px] text-sm font-semibold transition-colors min-[1400px]:gap-2 min-[1400px]:px-[13px] ${on ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        {on && (
                          <motion.span
                            layoutId={`${uid}-tab`}
                            className="absolute inset-0 -z-10 rounded-[10px] bg-card shadow-[0_0_0_1px_var(--hd-hair-strong),0_1px_2px_rgb(0_0_0/.06)]"
                            transition={{ duration: 0.55, ease: EASE_IO }}
                          />
                        )}
                        <nv.icon className={`h-5 w-5 min-[1400px]:h-[18px] min-[1400px]:w-[18px] ${on ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.8} aria-hidden="true" />
                        {/* halaman terkunci bawaan template cukup ikon, supaya bar muat */}
                        <span className={nv.full ? "sr-only" : "sr-only min-[1400px]:not-sr-only"}>{nv.label}</span>
                        {nv.full && <LockMark />}
                        {nv.id === "stok" && stockWarn.length > 0 && (
                          <span
                            className={`min-w-5 rounded-md px-1.5 py-px text-center text-[11px] font-bold text-white ${stockOut ? "bg-[var(--hd-rose)]" : "bg-[var(--hd-amber)]"}`}
                            aria-label={`${stockWarn.length} barang perlu restock`}
                          >
                            {stockWarn.length}
                          </span>
                        )}
                        {nv.id === "pipeline" && (
                          <span className="min-w-5 rounded-md bg-[var(--hd-a700)] px-1.5 py-px text-center text-[11px] font-bold text-[var(--hd-on)]" aria-label={`${openCount} open deals`}>
                            {openCount}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
              <div className="mr-1.5 hidden w-[clamp(170px,15vw,280px)] sm:block">{searchField}</div>
              <button type="button" className={`${ICON_BTN} sm:hidden`} aria-label="Search" aria-expanded={searchOpen} onClick={() => setSearchOpen((o) => !o)}>
                <Search className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button type="button" className={`${ICON_BTN} overflow-hidden`} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setThemePick(theme === "dark" ? "light" : "dark")}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={theme} initial={{ rotate: -90, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 90, opacity: 0, scale: 0.6 }} transition={{ duration: 0.25, ease: EASE }}>
                    {theme === "dark" ? <Moon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /> : <Sun className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />}
                  </motion.span>
                </AnimatePresence>
              </button>
              <div className="relative">
                <button
                  ref={bellRef}
                  type="button"
                  className={ICON_BTN}
                  aria-label={`Notifications${unread ? `, ${unread} new` : ""}${stockWarn.length ? `, ${stockWarn.length} peringatan stok` : ""}`}
                  aria-expanded={trayOpen}
                  onClick={() => setTrayOpen((o) => !o)}
                >
                  <Bell className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                  {(unread > 0 || stockWarn.length > 0) && <span className="absolute right-[9px] top-2 h-[7px] w-[7px] rounded-full bg-[var(--hd-rose)] shadow-[0_0_0_2px_var(--background)]" aria-hidden="true" />}
                </button>
                <AnimatePresence>
                  {trayOpen && (
                    <motion.div
                      ref={trayRef}
                      role="dialog"
                      aria-label="Notifications"
                      className="absolute -right-[52px] top-[calc(100%+12px)] z-[45] w-[min(360px,calc(100vw-24px))] origin-top-right rounded-[20px] bg-card p-4 shadow-[var(--hd-pop)] sm:-right-2"
                      initial={{ opacity: 0, scale: 0.92, y: -8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                      transition={{ type: "spring", stiffness: 480, damping: 32 }}
                    >
                      <div className="mb-2.5 flex items-center justify-between">
                        <p className="font-bold">Notifications</p>
                        <button type="button" className={`${LINK_BTN} disabled:opacity-50`} disabled={!unread} onClick={() => setNotices((ns) => ns.map((x) => ({ ...x, read: true })))}>
                          Mark all read
                        </button>
                      </div>
                      {stockWarn.length > 0 && (
                        <div className="mb-2.5 rounded-[14px] bg-muted p-1.5">
                          <p className="flex items-center gap-1.5 px-1.5 pb-1 pt-0.5 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                            <TriangleAlert className={`h-3.5 w-3.5 ${stockOut ? "text-[var(--hd-rose)]" : "text-[var(--hd-amber)]"}`} strokeWidth={2.2} aria-hidden="true" />
                            Peringatan stok
                          </p>
                          <ul className="grid">
                            {stockWarn.slice(0, 4).map((p) => (
                              <li key={p.id}>
                                <button
                                  type="button"
                                  onClick={() => go("stok")}
                                  className="flex w-full items-center gap-2.5 rounded-[10px] px-1.5 py-1.5 text-left text-[13.5px] transition-colors hover:bg-card"
                                >
                                  <CoMark co={productMark(p)} size={28} />
                                  <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
                                  {p.stock === 0 ? <Pill tone="rose">Habis</Pill> : <Pill tone="amber">Sisa {p.stock} / min {p.min}</Pill>}
                                </button>
                              </li>
                            ))}
                          </ul>
                          {stockWarn.length > 4 && (
                            <button type="button" onClick={() => go("stok")} className={`${LINK_BTN} px-1.5 py-1`}>
                              Lihat {stockWarn.length - 4} lainnya
                            </button>
                          )}
                        </div>
                      )}
                      <ul className="grid gap-1">
                        {notices.map((nt, i) => {
                          const r = repOf(nt.who);
                          return (
                            <motion.li key={nt.id} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3, delay: 0.05 + i * 0.04 }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setNotices((ns) => ns.map((x) => (x.id === nt.id ? { ...x, read: true } : x)));
                                  go(nt.go);
                                }}
                                className={`flex w-full items-start gap-3 rounded-[14px] p-2.5 text-left text-[13.5px] leading-[1.4] text-muted-foreground transition-colors hover:bg-muted ${nt.read ? "" : "bg-[var(--hd-soft)]"}`}
                              >
                                <Avatar rep={r} size={36} />
                                <span>
                                  <b className="font-bold text-foreground">{r.name.split(" ")[0]}</b> {nt.text} <b className="font-bold text-foreground">{nt.bold}</b>
                                  <span className="mt-0.5 block text-xs text-[var(--hd-faint)]">{nt.ago} ago</span>
                                </span>
                              </button>
                            </motion.li>
                          );
                        })}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <button type="button" onClick={enterPos} className={ICON_BTN} aria-label="Mode kasir (layar penuh)" title="Mode kasir (layar penuh)">
                <Maximize2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go("settings")}
                aria-current={view === "settings" ? "page" : undefined}
                className={`${ICON_BTN} hidden lg:grid ${view === "settings" ? "bg-card !text-foreground shadow-[0_0_0_1px_var(--hd-hair-strong)]" : ""}`}
                title="Settings"
              >
                <SettingsIcon className={`h-5 w-5 ${view === "settings" ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.8} aria-hidden="true" />
                <span className="sr-only">Settings</span>
              </button>
              <span className="ml-1.5 hidden sm:block" title={meName}>
                <Avatar rep={repOf(ME)} size={36} />
              </span>
            </div>
          </div>
          <AnimatePresence initial={false}>
            {searchOpen && (
              <motion.div className="overflow-hidden px-4 sm:hidden" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: EASE }}>
                <div className="pb-3">{searchField}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </header>
        )}

        {/* ---- mode kasir: produk + keranjang mengisi seluruh layar ---- */}
        {pos && (
          <main className="min-w-0 flex-1 px-3 pb-4 pt-3 lg:min-h-0 lg:overflow-hidden lg:px-5 lg:pb-5 lg:pt-4">
            <KasirView ctx={ctx} products={products} sales={sales} onCheckout={checkout} pos />
          </main>
        )}

        {/* ---- the page: scrolls inside the window on large screens ---- */}
        {!pos && (
        <main ref={mainRef} data-hd-main className="hd-scroll min-w-0 flex-1 lg:overflow-y-auto" style={{ scrollbarGutter: "stable" }}>
          <div className="mx-auto w-full max-w-[100rem] px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-5 lg:px-6 lg:pb-8 lg:pt-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                className={isFull(view) ? "flex flex-col lg:min-h-[calc(100dvh-64px-56px)]" : undefined}
                initial={{ opacity: 1 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, y: 10, transition: { duration: 0.16, ease: "easeIn" } }}
              >
                {view === "kasir" && <KasirView ctx={ctx} products={products} sales={sales} onCheckout={checkout} onPos={enterPos} />}
                {view === "stok" && (
                  <StokView
                    ctx={ctx}
                    products={products}
                    alerts={alerts}
                    onAlerts={setAlerts}
                    onAdd={() => setProdDialog({ open: true, product: null })}
                    onEdit={(p) => setProdDialog({ open: true, product: p })}
                    onRestock={setRestockFor}
                  />
                )}
                {view === "home" && <DashboardView ctx={ctx} store={store} onAddExpense={openExpense} />}
                {view === "pipeline" && <PipelineView ctx={ctx} setDeals={setDeals} overlay={overlay} filter={filter} setFilter={setFilter} />}
                {view === "reports" && <ReportsView ctx={ctx} store={store} />}
                {view === "settings" && (
                  <SettingsView
                    uid={uid}
                    themePick={themePick}
                    onTheme={setThemePick}
                    theme={theme}
                    accentId={accentId}
                    customAccent={accent}
                    onAccent={(a) => {
                      if (a === accentId) return;
                      setAccentId(a);
                      toast(`Accent set to ${a === "custom" ? "Custom" : ACCENTS[a].label}`);
                    }}
                    profile={profile}
                    onProfile={(p) => {
                      setProfile(p);
                      toast("Profile saved");
                    }}
                    prefs={prefs}
                    onPref={(id, on) => setPrefs((x) => ({ ...x, [id]: on }))}
                    goal={goal}
                    onGoal={setGoalK}
                  />
                )}
                {isFull(view) && <LockedView id={view} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
        )}

        {/* ---- phones and tablets: the working places as a floating tab bar, the rest behind More ---- */}
        {!pos && <TabBar view={view} onGo={go} uid={uid} stokBadge={stockWarn.length} stokOut={stockOut} />}

        <NewDealDialog open={dialog} onClose={closeDialog} onSave={saveDeal} />
        <ExpenseDialog open={expDialog} onClose={closeExpense} onSave={saveExpense} />
        <ProductDialog open={prodDialog.open} product={prodDialog.product} defaultMin={alerts.defaultMin} onClose={closeProdDialog} onSave={saveProduct} onDelete={deleteProduct} />
        <RestockDialog product={restockFor} onClose={closeRestock} onSave={restock} />

        <div className="pointer-events-none fixed inset-x-0 bottom-[150px] z-[60] flex justify-center px-4 lg:bottom-6" aria-live="polite">
          <AnimatePresence>
            {toastMsg && (
              <motion.div
                key={toastMsg.id}
                className="max-w-[calc(100vw-32px)] rounded-xl bg-foreground px-4 py-[11px] text-sm font-semibold text-background shadow-[0_16px_40px_-14px_rgb(0_0_0/.5)]"
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, transition: { duration: 0.3 } }}
                transition={{ duration: 0.4, ease: EASE }}
              >
                {toastMsg.msg}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div ref={setOverlay} />
      </div>
    </MotionConfig>
  );
}
