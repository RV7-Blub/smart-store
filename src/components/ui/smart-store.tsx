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
  type Dispatch,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import { readTable, type Table } from "../../lib/read-table";
import { AnimatePresence, MotionConfig, animate, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Bell,
  Download,
  FileSpreadsheet,
  ChartLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Copy,
  HandCoins,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Receipt,
  ScanSearch,
  Search,
  Send,
  Settings as SettingsIcon,
  ShoppingCart,
  Sparkles,
  Store,
  Sun,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  type LucideIcon,
} from "lucide-react";

/* ------------------------------------------------------------------ types */

type View = "kasir" | "stok" | "home" | "reports" | "settings";
/** Halaman di mode kasir: katalog (grid produk) atau cari cepat (cari produk + keranjang lebar). */
type PosPage = "katalog" | "cepat";
type ThemePick = Theme | "system";
type PresetId = "petrol" | "green" | "indigo" | "violet" | "berry" | "red" | "ochre" | "slate";
type AccentId = PresetId | "custom";
type Theme = "light" | "dark";
type Range = "7" | "30" | "90";

interface Company {
  name: string;
  f: string;
  b: string;
}

export interface SmartStoreProps {
  /** Initial accent. A hex from ACCENTS picks that ramp; any other hex is mixed into one. */
  accent?: string;
  /** Product / workspace name in the top bar. */
  workspaceName?: string;
  /** Target omzet bulanan, dalam juta Rupiah. Menggerakkan progres di Dashboard. */
  monthlyTarget?: number;
  /** Initial theme (dark by default). Settings and the top-bar toggle switch it; a new value from the parent wins. */
  theme?: Theme;
  className?: string;
}

/* ------------------------------------------------------------ kasir data */

type Cat = "makanan" | "minuman" | "sembako" | "rumah";
type CatFilter = Cat | "all";
/** "hutang": barang dibawa dulu, dibayar belakangan (kasbon). */
type PayMethod = "tunai" | "qris" | "transfer" | "hutang";

interface Product {
  id: string;
  /** Kode barang / barcode. Unik per barang, jadi pencarian dan scan tidak pernah tertukar. */
  code: string;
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

/** Kode barang dirapikan: tanpa spasi, huruf besar (barcode pabrik, SKU toko, dll). */
const normCode = (s: string) => s.replace(/\s+/g, "").toUpperCase();
/** Digit cek EAN-13. */
function eanCheck(d12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}
/** Kode buatan toko: EAN-13 berawalan 200, awalan khusus pemakaian di dalam toko, jadi tidak bentrok dengan barcode pabrik. */
const storeCode = (n: number) => {
  const d = `200${String(n).padStart(9, "0")}`;
  return d + eanCheck(d);
};
/** Kode toko berikutnya yang belum dipakai barang mana pun. */
function newCode(products: { code: string }[]): string {
  const taken = new Set(products.map((p) => p.code));
  for (let n = products.length + 1; ; n++) {
    const c = storeCode(n);
    if (!taken.has(c)) return c;
  }
}
/**
 * Seberapa cocok barang dengan kata kunci (huruf kecil): 0 kode persis, 1 awal kode, 2 awal nama,
 * 3 nama memuat, 4 kode memuat; -1 tidak cocok. Makin kecil makin di atas.
 */
function matchRank(p: Product, q: string): number {
  if (!q) return 3;
  const cq = q.replace(/\s+/g, "");
  const code = p.code.toLowerCase();
  const name = p.name.toLowerCase();
  if (cq && code === cq) return 0;
  if (cq.length >= 2 && code.startsWith(cq)) return 1;
  if (name.startsWith(q)) return 2;
  if (name.includes(q)) return 3;
  if (cq.length >= 3 && code.includes(cq)) return 4;
  return -1;
}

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
  /** Kategori saat terjual, supaya laporan per kategori tetap benar walau barangnya sudah dihapus. Transaksi lama belum punya. */
  cat?: Cat;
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
  /** Uang tunai yang diterima kasir (untuk kembalian di struk). Transaksi lama dan non-tunai tidak punya. */
  cash?: number;
  /** Hanya untuk transaksi hutang: siapa yang berhutang dan kapan dilunasi. */
  debt?: Debt;
  /** Waktu transaksi dibatalkan. Transaksi batal tidak dihitung di omzet, laba, maupun hutang. */
  voidedAt?: Date;
  /** Alasan batal (opsional). */
  voidReason?: string;
  /** Riwayat retur dan tukar barang. Perubahannya sudah masuk ke `lines` dan `total`. */
  returns?: SaleReturn[];
}

/** Satu kali retur atau tukar barang: barang yang dikembalikan pembeli, dan (kalau tukar) barang yang diambil sebagai gantinya. */
interface SaleReturn {
  at: Date;
  /** Barang yang dikembalikan pembeli (boleh kosong kalau cuma menambah barang). */
  lines: SaleLine[];
  /** Nilai barang yang dikembalikan. */
  amount: number;
  /** Barang pengganti atau tambahan yang diambil pembeli. Kosong/tidak ada berarti retur biasa. */
  added?: SaleLine[];
  /** Barang masuk lagi ke stok (false: rusak/dibuang). */
  restock: boolean;
  reason?: string;
}

interface Debt {
  /** Nama pembeli yang berhutang. */
  name: string;
  /** Catatan bebas: no. HP, janji bayar, dll. */
  note?: string;
  /** Waktu dilunasi; kosong berarti belum lunas. */
  paidAt?: Date;
  /** Cicilan yang sudah diterima, paling lama dulu. Hutang yang langsung dilunasi tidak punya. */
  payments?: DebtPayment[];
}

interface DebtPayment {
  at: Date;
  amount: number;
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
  { v: "hutang", label: "Hutang", icon: HandCoins },
];

const SEED_PRODUCTS: Product[] = [
  { id: "p1", code: storeCode(1), name: "Indomie Goreng", unit: "bungkus", cat: "makanan", price: 3500, cost: 2800, stock: 48, min: 20 },
  { id: "p2", code: storeCode(2), name: "Beras Premium 5 kg", unit: "karung", cat: "sembako", price: 72000, cost: 65000, stock: 14, min: 5 },
  { id: "p3", code: storeCode(3), name: "Minyak Goreng 1 L", unit: "botol", cat: "sembako", price: 18000, cost: 15500, stock: 22, min: 8 },
  { id: "p4", code: storeCode(4), name: "Gula Pasir 1 kg", unit: "pak", cat: "sembako", price: 17500, cost: 15000, stock: 19, min: 8 },
  { id: "p5", code: storeCode(5), name: "Telur Ayam 1 kg", unit: "kg", cat: "sembako", price: 29000, cost: 26000, stock: 9, min: 10 },
  { id: "p6", code: storeCode(6), name: "Kopi Sachet", unit: "sachet", cat: "minuman", price: 1500, cost: 1100, stock: 120, min: 30 },
  { id: "p7", code: storeCode(7), name: "Teh Botol 450 ml", unit: "botol", cat: "minuman", price: 5000, cost: 3800, stock: 36, min: 12 },
  { id: "p8", code: storeCode(8), name: "Air Mineral 600 ml", unit: "botol", cat: "minuman", price: 4000, cost: 2700, stock: 60, min: 24 },
  { id: "p9", code: storeCode(9), name: "Susu UHT 250 ml", unit: "kotak", cat: "minuman", price: 7000, cost: 5600, stock: 4, min: 6 },
  { id: "p10", code: storeCode(10), name: "Roti Tawar", unit: "bungkus", cat: "makanan", price: 16000, cost: 13000, stock: 6, min: 5 },
  { id: "p11", code: storeCode(11), name: "Sabun Mandi", unit: "batang", cat: "rumah", price: 4500, cost: 3500, stock: 30, min: 10 },
  { id: "p12", code: storeCode(12), name: "Sampo Sachet", unit: "sachet", cat: "rumah", price: 1000, cost: 700, stock: 0, min: 20 },
  { id: "p13", code: storeCode(13), name: "Pasta Gigi 190 g", unit: "tube", cat: "rumah", price: 12000, cost: 9500, stock: 11, min: 5 },
  { id: "p14", code: storeCode(14), name: "Deterjen 800 g", unit: "pak", cat: "rumah", price: 21000, cost: 17500, stock: 3, min: 5 },
  { id: "p15", code: storeCode(15), name: "Keripik Singkong", unit: "bungkus", cat: "makanan", price: 8000, cost: 6000, stock: 25, min: 8 },
  { id: "p16", code: storeCode(16), name: "Biskuit Kelapa", unit: "bungkus", cat: "makanan", price: 9500, cost: 7400, stock: 17, min: 6 },
];

/** Transaksi yang sudah terjadi hari ini: [menit yang lalu, metode, [produk, jumlah][], nama penghutang]. */
const SEED_BASKETS: [number, PayMethod, [string, number][], string?][] = [
  [410, "hutang", [["p2", 1], ["p4", 1]], "Bu Sri"],
  [372, "tunai", [["p1", 5], ["p6", 4]]],
  [341, "qris", [["p2", 1], ["p3", 2]]],
  [298, "tunai", [["p7", 3], ["p8", 2]]],
  [244, "transfer", [["p5", 1], ["p4", 2], ["p1", 10]]],
  [187, "tunai", [["p13", 1], ["p11", 2]]],
  [150, "hutang", [["p1", 5], ["p6", 6]], "Pak Darto"],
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

const lineOf = (p: Product, qty: number): SaleLine => ({ pid: p.id, name: p.name, qty, price: p.price, cost: p.cost, cat: p.cat });
const totalOf = (lines: SaleLine[]) => lines.reduce((a, l) => a + l.qty * l.price, 0);
/** Retur ini sebenarnya tukar/tambah barang. */
const isSwap = (r: SaleReturn) => !!r.added?.length;
/** Selisih tukar barang: positif = pembeli bayar tambahan, negatif = uang dikembalikan. */
const swapDiff = (r: SaleReturn) => totalOf(r.added ?? []) - r.amount;
const itemsText = (lines: SaleLine[]) => lines.map((l) => `${l.name} ×${l.qty}`).join(", ");
/** Label perubahan transaksi untuk riwayat: Tukar, Tambah, atau Retur. */
const fixTag = (s: Sale) => {
  const rs = s.returns ?? [];
  if (rs.some((r) => isSwap(r) && r.lines.length)) return "Tukar";
  const added = rs.some(isSwap);
  const returned = rs.some((r) => !isSwap(r));
  return added && returned ? "Retur & tambah" : added ? "Tambah" : "Retur";
};

function seedSales(): Sale[] {
  const now = Date.now();
  const codes: string[] = [];
  return SEED_BASKETS.map(([ago, method, items, debtor], i) => {
    const lines = items.map(([pid, qty]) => lineOf(SEED_PRODUCTS.find((p) => p.id === pid)!, qty));
    const at = new Date(now - ago * 60_000);
    const code = makeCode(at, codes);
    codes.push(code);
    return { id: `s${i + 1}`, no: i + 1, code, at, lines, total: totalOf(lines), method, ...(debtor ? { debt: { name: debtor } } : {}) };
  });
}

const IDR = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const rp = (v: number) => IDR.format(Math.round(v));
const fmtClock = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });
const fmtToday = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" });
const ceilTo = (v: number, step: number) => Math.ceil(v / step) * step;

/* ------------------------------------------------------------------- data */

const DAY = 86_400_000;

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
.hd-dash{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);grid-template-areas:"hero" "debt" "lab" "ins" "wk" "top" "rst" "exp"}
@media (min-width:768px){.hd-dash{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"hero hero" "lab debt" "wk wk" "top rst" "ins ins" "exp exp"}}
@media (min-width:1180px){.hd-dash{grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:"hero hero hero hero hero hero hero lab lab lab lab lab" "wk wk wk wk wk top top top top debt debt debt" "exp exp exp exp ins ins ins ins rst rst rst rst"}}
.hd-rgrid{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"k1 k2" "k3 k4" "ln ln" "fn fn" "sr sr" "ld ld" "hx hx"}
@media (min-width:768px){.hd-rgrid{grid-template-columns:repeat(4,minmax(0,1fr));grid-template-areas:"k1 k2 k3 k4" "ln ln ln ln" "fn fn sr sr" "ld ld ld ld" "hx hx hx hx"}}
@media (min-width:1180px){.hd-rgrid{grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:"k1 k1 k1 k2 k2 k2 k3 k3 k3 k4 k4 k4" "ln ln ln ln ln ln ln ln fn fn fn fn" "sr sr sr sr sr ld ld ld ld ld ld ld" "hx hx hx hx hx hx hx hx hx hx hx hx"}}
.hd-pos{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);align-items:start}
@media (min-width:1024px){.hd-pos{grid-template-columns:minmax(0,1fr) 380px}}
@media (min-width:1360px){.hd-pos{grid-template-columns:minmax(0,1fr) 420px}}
@media (min-width:1024px){.hd-pos.hd-pos-cari{grid-template-columns:380px minmax(0,1fr)}}
@media (min-width:1360px){.hd-pos.hd-pos-cari{grid-template-columns:440px minmax(0,1fr)}}
.hd-hero{color:#eef7f7;background:var(--hd-deep);box-shadow:none;overflow:hidden;isolation:isolate}
.hd-hero::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
  background:linear-gradient(90deg,rgb(255 255 255 / .05) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(rgb(255 255 255 / .05) 1px,transparent 1px) 0 0/28px 28px,radial-gradient(80% 120% at 100% 0%,color-mix(in srgb,var(--hd-a600) 70%,transparent),transparent 70%);
  -webkit-mask-image:linear-gradient(105deg,transparent 20%,#000 75%);mask-image:linear-gradient(105deg,transparent 20%,#000 75%)}
.hd-arrow{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px;box-shadow:inset 0 0 0 1px currentColor;transition:transform .3s var(--hd-ease),background-color .2s,color .2s}
.hd-arrow:hover{transform:rotate(45deg)}
.hd-hero .hd-arrow:hover{background:#eef7f7;color:var(--hd-a950)}
.hd-co{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:9px;font-size:12.5px;font-weight:800;letter-spacing:-.02em;color:var(--cf);background:var(--cb)}
.hd-dark .hd-co{color:var(--cb);background:color-mix(in srgb,var(--cf) 55%,var(--card))}
.hd-scroll{scrollbar-width:thin;scrollbar-color:var(--hd-hair-strong) transparent}
.hd-noscroll{scrollbar-width:none}.hd-noscroll::-webkit-scrollbar{display:none}
.hd-tip-notch::after{content:"";position:absolute;left:50%;top:100%;width:8px;height:8px;translate:-50% -4px;rotate:45deg;background:inherit;border-radius:1px}
.hd-field{width:100%;height:42px;padding:0 12px;border:0;border-radius:10px;background:var(--card);color:var(--foreground);font:inherit;font-size:14.5px;font-weight:500;box-shadow:inset 0 0 0 1px var(--hd-hair-strong);outline:none}
.hd-field:focus-visible{box-shadow:inset 0 0 0 1px var(--hd-a600),0 0 0 3px color-mix(in srgb,var(--hd-a600) 20%,transparent)!important}
.hd-search::-webkit-search-cancel-button{display:none}
.hd-num::-webkit-inner-spin-button,.hd-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}.hd-num{-moz-appearance:textfield}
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
  go: (v: View) => void;
  query: string;
  toast: (msg: string) => void;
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
  cart,
  setCart,
  onCheckout,
  onFix,
  onReceipt,
  pos = false,
  page = "katalog",
  onPos,
}: {
  ctx: Ctx;
  products: Product[];
  sales: Sale[];
  /** Isi keranjang (id barang → jumlah). Disimpan di komponen utama supaya tidak hilang saat pindah menu atau mode. */
  cart: Record<string, number>;
  setCart: Dispatch<SetStateAction<Record<string, number>>>;
  onCheckout: (lines: SaleLine[], method: PayMethod, debt?: Debt, cash?: number) => { sale: Sale; warn: string | null };
  /** Buka struk satu transaksi. */
  onReceipt?: (id: string) => void;
  /** Buka dialog batal / retur untuk satu transaksi. */
  onFix?: (id: string) => void;
  /** Mode kasir: satu layar penuh hanya untuk transaksi (tanpa ringkasan & kartu manajemen). */
  pos?: boolean;
  /** Halaman mode kasir. Keranjang tetap sama saat pindah halaman. */
  page?: PosPage;
  onPos?: () => void;
}) {
  const uid = useId();
  const [cat, setCat] = useState<CatFilter>("all");
  const [method, setMethod] = useState<PayMethod>("tunai");
  const [cash, setCash] = useState("");
  const [debtName, setDebtName] = useState("");
  const [debtNote, setDebtNote] = useState("");
  const cartRef = useRef<HTMLElement>(null);
  /* nama yang pernah berhutang, untuk saran isian */
  const debtors = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const s of sales) if (s.debt && !byKey.has(s.debt.name.toLowerCase())) byKey.set(s.debt.name.toLowerCase(), s.debt.name);
    return [...byKey.values()].sort((a, b) => a.localeCompare(b, "id"));
  }, [sales]);

  /* ---- halaman cari cepat: ketik nama, Enter menambah ke keranjang ---- */
  const cari = pos && page === "cepat";
  const [find, setFind] = useState("");
  const [hi, setHi] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);
  const hitsRef = useRef<HTMLUListElement>(null);
  const fq = find.trim().toLowerCase();
  const hits = !fq
    ? products
    : products
        .map((p) => ({ p, r: matchRank(p, fq) }))
        .filter((x) => x.r >= 0)
        .sort((a, b) => a.r - b.r)
        .map((x) => x.p);
  const hiAt = Math.min(hi, Math.max(hits.length - 1, 0));
  useEffect(() => {
    /* fokus ke kolom cari saat halaman dibuka (tidak di layar sentuh, supaya keyboard tidak langsung muncul) */
    if (cari && window.matchMedia("(pointer: fine)").matches) findRef.current?.focus();
  }, [cari]);
  useEffect(() => {
    if (!cari) return;
    /* tombol "/" dari mana saja kembali ke kolom cari */
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || t.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      findRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cari]);
  useEffect(() => {
    hitsRef.current?.querySelector<HTMLElement>(`[data-hit="${hiAt}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hiAt]);

  const q = ctx.query.trim().toLowerCase();
  const shown = products.filter((p) => (cat === "all" || p.cat === cat) && (!q || matchRank(p, q) >= 0));
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ p: products.find((x) => x.id === id), qty }))
    .filter((x): x is { p: Product; qty: number } => !!x.p && x.qty > 0);
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * l.p.price, 0);
  const paid = method === "tunai" ? Number(cash) || 0 : total;
  const change = paid - total;
  /* stok bisa berkurang setelah barang masuk keranjang (tab/perangkat lain, edit stok): jangan sampai terjual melebihi sisa */
  const over = lines.filter((l) => l.qty > l.p.stock);
  const canPay = count > 0 && over.length === 0 && (method !== "tunai" || paid >= total) && (method !== "hutang" || !!debtName.trim());
  /* hutang pembeli ini yang masih belum dibayar */
  const owed = method === "hutang" && debtName.trim() ? sales.filter((s) => isUnpaid(s) && s.debt!.name.toLowerCase() === debtName.trim().toLowerCase()) : [];
  const quick = [...new Set([total, ceilTo(total, 10_000), ceilTo(total, 50_000), ceilTo(total, 100_000)])].filter((v) => v > 0).slice(0, 4);

  /* angka hari ini: dihitung otomatis dari setiap transaksi */
  const today = sales.filter((s) => isLive(s) && isToday(s));
  const omzet = today.reduce((a, s) => a + s.total, 0);
  const laba = today.reduce((a, s) => a + s.lines.reduce((b, l) => b + (l.price - l.cost) * l.qty, 0), 0);
  const items = today.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.qty, 0), 0);
  const low = products.filter((p) => levelOf(p) !== "aman").sort((a, b) => a.stock - a.min - (b.stock - b.min));
  const recent = [...sales].reverse().slice(0, 5);
  const lastSale = sales[sales.length - 1];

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
    setDebtName("");
    setDebtNote("");
  };
  /** Tambah hasil cari ke keranjang, lalu kosongkan kolom cari untuk barang berikutnya. */
  const pickHit = (p: Product | undefined) => {
    if (!p) return;
    add(p);
    setFind("");
    setHi(0);
    movedRef.current = false;
    findRef.current?.focus();
  };
  /* Enter di kolom kosong hanya menambah kalau kasir sudah memilih dengan panah, supaya tidak salah tambah. */
  const movedRef = useRef(false);
  const onFindKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      movedRef.current = true;
      const d = e.key === "ArrowDown" ? 1 : -1;
      setHi((hiAt + d + hits.length) % Math.max(hits.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (fq && hits.length === 0) ctx.toast(`Tidak ada barang dengan nama atau kode “${find.trim()}”`);
      else if (fq || movedRef.current) pickHit(hits[hiAt]);
    } else if (e.key === "Escape" && find) {
      e.preventDefault();
      setFind("");
      setHi(0);
    }
  };
  /** Samakan jumlah di keranjang dengan stok yang tersisa sekarang. */
  const fitStock = () =>
    setCart((c) => {
      const n = { ...c };
      for (const { p } of over) {
        if (p.stock > 0) n[p.id] = p.stock;
        else delete n[p.id];
      }
      return n;
    });
  const pay = () => {
    if (over.length) {
      ctx.toast(`Stok berubah: ${over.map((l) => (l.p.stock ? `${l.p.name} tinggal ${l.p.stock}` : `${l.p.name} habis`)).join(", ")}`);
      return;
    }
    if (!canPay) return;
    /* nama yang sudah pernah dipakai (beda huruf besar/kecil) disamakan, supaya satu orang tidak jadi dua */
    const typed = debtName.trim().replace(/\s+/g, " ");
    const name = debtors.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;
    const debt: Debt | undefined = method === "hutang" ? { name, ...(debtNote.trim() ? { note: debtNote.trim() } : {}) } : undefined;
    const { sale, warn } = onCheckout(
      lines.map((l) => lineOf(l.p, l.qty)),
      method,
      debt,
      method === "tunai" ? paid : undefined,
    );
    const head = debt ? `Hutang ${debt.name} dicatat · ${sale.code} · ${rp(sale.total)}` : `Transaksi ${sale.code} berhasil · ${rp(sale.total)}`;
    ctx.toast(`${head}${method === "tunai" && change > 0 ? ` · kembali ${rp(change)}` : ""}${warn ? `. ⚠ ${warn}` : ""}`);
    clear();
    /* pembeli berikutnya mulai dari Tunai lagi, terutama supaya tidak sengaja tercatat sebagai hutang */
    setMethod("tunai");
    /* cari cepat: langsung siap untuk pembeli berikutnya */
    if (cari && window.matchMedia("(pointer: fine)").matches) findRef.current?.focus();
  };

  const kpis = [
    { label: "Omzet hari ini", value: omzet, fmt: rp },
    { label: "Laba kotor", value: laba, fmt: rp },
    { label: "Transaksi", value: today.length, fmt: (v: number) => `${Math.round(v)}` },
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

      <div className={`hd-pos ${cari ? "hd-pos-cari" : ""} ${pos ? "lg:h-full lg:items-stretch" : ""}`}>
        {/* ---- cari cepat: kolom cari + daftar hasil ---- */}
        {cari && (
          <motion.section
            {...land(0)}
            className="hd-card flex min-w-0 flex-col !p-3.5 lg:h-full lg:min-h-0"
            aria-labelledby={`${uid}-find`}
          >
            <h2 id={`${uid}-find`} className="sr-only">
              Cari produk
            </h2>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.9} aria-hidden="true" />
              <input
                ref={findRef}
                type="search"
                value={find}
                onChange={(e) => {
                  setFind(e.target.value);
                  setHi(0);
                  movedRef.current = false;
                }}
                onKeyDown={onFindKey}
                placeholder="Ketik nama / kode, atau scan barcode…"
                autoComplete="off"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${uid}-hits`}
                aria-activedescendant={hits.length ? `${uid}-hit-${hiAt}` : undefined}
                aria-label="Cari nama atau kode produk"
                className="hd-field !h-[52px] !pl-11 text-[17px] font-bold"
              />
            </div>
            <p className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[12.5px] text-[var(--hd-faint)]">
              <span>
                <b className="font-bold text-muted-foreground">{hits.length}</b> {fq ? "cocok" : "produk"}
              </span>
              <span className="hidden lg:inline">
                <kbd className="font-sans font-bold">↑↓</kbd> pilih · <kbd className="font-sans font-bold">Enter</kbd> tambah · <kbd className="font-sans font-bold">/</kbd> cari
              </span>
            </p>

            <ul
              ref={hitsRef}
              id={`${uid}-hits`}
              role="listbox"
              aria-label="Hasil cari"
              className="hd-scroll -mx-1.5 mt-2 grid max-h-[46vh] content-start gap-0.5 overflow-y-auto px-1.5 lg:max-h-none lg:min-h-0 lg:flex-1"
            >
              {hits.map((p, i) => {
                const inCart = cart[p.id] ?? 0;
                const left = p.stock - inCart;
                const out = p.stock === 0;
                const on = i === hiAt && (!!fq || movedRef.current);
                return (
                  <li
                    key={p.id}
                    id={`${uid}-hit-${i}`}
                    data-hit={i}
                    role="option"
                    aria-selected={on}
                    aria-disabled={out}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => !out && pickHit(p)}
                    className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2.5 py-2 transition-colors ${
                      on ? "bg-[var(--hd-soft)] shadow-[inset_0_0_0_1.5px_var(--hd-ink-accent)]" : "hover:bg-muted"
                    } ${out ? "cursor-not-allowed opacity-55" : ""}`}
                  >
                    <CoMark co={productMark(p)} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate text-[14.5px] font-bold leading-[1.3]">{p.name}</span>
                      <span className="block text-xs text-[var(--hd-faint)]">
                        <span className="font-mono">{p.code}</span> · {rp(p.price)} / {p.unit} ·{" "}
                        {out ? <span className="font-semibold text-[var(--hd-rose)]">habis</span> : left <= p.min ? <span className="font-semibold text-[var(--hd-amber)]">sisa {left}</span> : `stok ${left}`}
                      </span>
                    </span>
                    {inCart > 0 ? (
                      <span className="grid h-6 min-w-6 place-items-center rounded-full bg-[var(--hd-a700)] px-1.5 text-xs font-extrabold text-[var(--hd-on)]" aria-label={`${inCart} di keranjang`}>
                        {inCart}
                      </span>
                    ) : (
                      <Plus className="h-[18px] w-[18px] text-muted-foreground" strokeWidth={2} aria-hidden="true" />
                    )}
                  </li>
                );
              })}
              {hits.length === 0 && (
                <li className="px-2 py-6 text-center text-[13.5px] text-[var(--hd-faint)]">
                  {products.length === 0 ? "Belum ada barang. Tambahkan lewat menu Stok." : `Tidak ada produk yang cocok dengan “${find.trim()}”.`}
                </li>
              )}
            </ul>
          </motion.section>
        )}

        {/* ---- produk ---- */}
        {!cari && (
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
          {shown.length === 0 && <p className="hd-card text-center text-[13.5px] text-[var(--hd-faint)]">{products.length === 0 ? "Belum ada barang. Tambahkan lewat menu Stok." : q ? `Tidak ada produk yang cocok dengan “${ctx.query}”.` : "Belum ada barang di kategori ini."}</p>}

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
                {recent.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Belum ada transaksi.</li>}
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
                        className={i ? "border-t border-border" : ""}
                      >
                        <button
                          type="button"
                          onClick={() => onFix?.(s.id)}
                          aria-label={`Transaksi ${s.code}, ${rp(s.total)}${s.voidedAt ? ", dibatalkan" : ""}. Buka tukar, retur, atau batal`}
                          title="Tukar, retur, atau batal transaksi"
                          className="-mx-2 grid w-[calc(100%+16px)] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-muted"
                        >
                          <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-muted text-muted-foreground" aria-hidden="true">
                            <M.icon className="h-4 w-4" strokeWidth={1.8} />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-bold leading-[1.3]">
                              <span className={`font-mono tracking-[0.02em] ${s.voidedAt ? "text-[var(--hd-faint)] line-through" : ""}`}>{s.code}</span>{" "}
                              <span className="font-semibold text-[var(--hd-faint)]">
                                · {fmtClock.format(s.at)} · {M.label}
                                {s.debt ? ` ${s.debt.name}` : ""}
                              </span>
                              {s.voidedAt ? (
                                <span className="ml-1.5 align-middle">
                                  <Pill tone="rose">Dibatalkan</Pill>
                                </span>
                              ) : (
                                <>
                                  {s.debt && (
                                    <span className="ml-1.5 align-middle">
                                      <Pill tone={debtStatus(s).tone}>{debtStatus(s).label}</Pill>
                                    </span>
                                  )}
                                  {s.returns?.length ? (
                                    <span className="ml-1.5 align-middle">
                                      <Pill tone="amber">{fixTag(s)}</Pill>
                                    </span>
                                  ) : null}
                                </>
                              )}
                            </span>
                            <span className="block truncate text-xs text-[var(--hd-faint)]">{(s.lines.length ? s.lines : (s.returns ?? []).flatMap((r) => r.lines)).map((l) => `${l.name} ×${l.qty}`).join(", ")}</span>
                          </span>
                          <span className={`text-right text-sm font-extrabold ${s.voidedAt ? "text-[var(--hd-faint)] line-through" : ""}`}>{rp(s.total)}</span>
                        </button>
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
        )}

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
                <p className="text-[13px] text-[var(--hd-faint)]">{cari ? "Cari produk, lalu tekan Enter atau ketuk hasilnya." : "Ketuk produk di sebelah untuk mulai transaksi."}</p>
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
                      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 ${cari ? "py-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(110px,auto)] sm:gap-x-5" : "py-2.5"} ${i ? "border-t border-border" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className={`block truncate font-bold ${cari ? "text-[15.5px]" : "text-sm"}`}>{p.name}</span>
                        <span className={`block text-[var(--hd-faint)] ${cari ? "text-[13px]" : "text-xs"}`}>{rp(p.price)} / {p.unit}</span>
                      </span>
                      <span className={`text-right font-extrabold ${cari ? "text-base sm:order-last" : "text-sm"}`}>{rp(p.price * qty)}</span>
                      <span className={`col-span-2 flex items-center gap-1.5 ${cari ? "sm:col-span-1" : ""}`}>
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
                        {qty > p.stock ? (
                          <span className="ml-1 text-[11.5px] font-bold text-[var(--hd-rose)]">{p.stock ? `stok tinggal ${p.stock}` : "stok habis"}</span>
                        ) : (
                          qty >= p.stock && <span className="ml-1 text-[11.5px] font-semibold text-[var(--hd-amber)]">stok maks.</span>
                        )}
                      </span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>

          {over.length > 0 && (
            <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--hd-rose-bg)] px-3 py-2.5 text-[13px]">
              <TriangleAlert className="h-4 w-4 flex-none text-[var(--hd-rose)]" strokeWidth={2.2} aria-hidden="true" />
              <span className="min-w-0 flex-1 text-muted-foreground">
                <b className="text-foreground">Stok berubah.</b> {over.map((l) => (l.p.stock ? `${l.p.name} tinggal ${l.p.stock}` : `${l.p.name} habis`)).join(", ")}.
              </span>
              <button type="button" onClick={fitStock} className="h-8 rounded-[9px] bg-card px-2.5 text-[12.5px] font-bold shadow-[inset_0_0_0_1px_var(--hd-hair-strong)] hover:bg-muted">
                Sesuaikan
              </button>
            </div>
          )}

          <div className={`mt-3 grid gap-3.5 border-t border-border pt-3.5 ${cari ? "xl:grid-cols-2 xl:items-end xl:gap-x-6" : ""}`}>
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-muted-foreground">Total</span>
              <span className={`font-extrabold leading-none tracking-[-0.04em] ${cari ? "text-[clamp(30px,3vw,40px)]" : "text-[clamp(26px,2.4vw,32px)]"}`}>
                <Num value={total} fmt={rp} duration={0.5} />
              </span>
            </p>

            <div>
              <p className="mb-2 text-[13px] font-bold text-muted-foreground">Metode bayar</p>
              <div role="radiogroup" aria-label="Metode bayar" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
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
            ) : method === "hutang" ? (
              <div className="grid gap-2">
                <label className={FIELD_LABEL}>
                  Nama pembeli
                  <input
                    type="text"
                    list={`${uid}-debtors`}
                    placeholder="Contoh: Bu Sri"
                    value={debtName}
                    onChange={(e) => setDebtName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && pay()}
                    autoComplete="off"
                    maxLength={40}
                    className="hd-field text-[15px] font-bold"
                  />
                  <datalist id={`${uid}-debtors`}>
                    {debtors.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </label>
                <label className={FIELD_LABEL}>
                  <span>
                    Catatan <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
                  </span>
                  <input
                    type="text"
                    placeholder="No. HP, janji bayar tanggal…"
                    value={debtNote}
                    onChange={(e) => setDebtNote(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && pay()}
                    autoComplete="off"
                    maxLength={80}
                    className="hd-field"
                  />
                </label>
                <p className="rounded-xl bg-[var(--hd-rose-bg)] px-3 py-2.5 text-[13px] text-muted-foreground">
                  {owed.length ? (
                    <>
                      <b className="text-foreground">{debtName.trim()}</b> masih punya {owed.length} hutang belum lunas ({rp(sumLeft(owed))}).
                    </>
                  ) : (
                    "Barang dibawa sekarang, bayar belakangan. Stok tetap berkurang. Catat cicilan atau pelunasan di Beranda → Hutang pelanggan."
                  )}
                </p>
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
              {count === 0
                ? "Pilih produk dulu"
                : over.length
                  ? "Stok kurang, sesuaikan keranjang"
                  : method === "tunai" && paid < total
                  ? "Masukkan uang diterima"
                  : method === "hutang"
                    ? debtName.trim()
                      ? `Catat hutang ${rp(total)}`
                      : "Isi nama pembeli"
                    : `Bayar ${rp(total)}`}
            </motion.button>
            {onReceipt && count === 0 && lastSale && (
              <button type="button" onClick={() => onReceipt(lastSale.id)} className={`${LINK_BTN} -mt-1.5 inline-flex items-center justify-center gap-1.5 justify-self-center py-1`}>
                <Printer className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Struk terakhir · <span className="font-mono">{lastSale.code}</span>
              </button>
            )}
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
  restock,
}: {
  ctx: Ctx;
  products: Product[];
  /** Saran restock bersama (sama dengan Dashboard). */
  restock: RestockPlan[];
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

  const shown = products
    .filter((p) => (filter === "all" || levelOf(p) === filter) && (cat === "all" || p.cat === cat) && (!q || matchRank(p, q) >= 0))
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
                          {catLabel(p.cat)} · per {p.unit} · <span className="font-mono">{p.code}</span>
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
                <span className={CARD_SUB}>Stok ≤ minimum atau habis dalam 3 hari. Pesan untuk 14 hari penjualan, minimal 2× stok minimum.</span>
              </div>
              <Pill tone={restock.length ? (restock.some((r) => r.p.stock <= 0) ? "rose" : "amber") : "good"}>{restock.length ? `${restock.length} barang` : "Aman"}</Pill>
            </div>
            <ul className="mt-3 grid gap-2">
              {restock.map(({ p, avg, order, ...r }) => (
                <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-xl bg-muted py-2 pl-2.5 pr-1.5">
                  <CoMark co={productMark(p)} size={28} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-bold">{p.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {p.stock === 0 ? "Habis" : `Sisa ${p.stock}`} · min {p.min}
                      {avg > 0 ? ` · laku ±${fmtPerDay(avg)}/hari` : ""} · pesan {order} {p.unit}
                    </span>
                  </span>
                  <RestockLeft r={{ p, avg, order, ...r }} />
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
              {restock.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Semua stok di atas minimum dan cukup untuk 3 hari ke depan.</li>}
            </ul>
          </motion.article>
        </div>
      </div>
    </>
  );
}

/** Kerangka dialog: latar gelap, Esc untuk menutup, fokus tetap di dalam dialog. */
function Modal({ open, onClose, title, children, focusRef }: { open: boolean; onClose: () => void; title: string; children: ReactNode; focusRef?: RefObject<HTMLElement | null> }) {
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
        <motion.div className="fixed inset-0 z-[80] grid overflow-y-auto p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <button type="button" tabIndex={-1} aria-label="Tutup" className="fixed inset-0 cursor-default bg-[var(--hd-scrim)] backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-t`}
            /* m-auto: di tengah kalau muat, dan bisa di-scroll dari atas kalau dialognya lebih tinggi dari layar */
            className="relative m-auto w-[min(500px,100%)] rounded-[18px] bg-card text-foreground shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/.45)]"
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
  products,
  defaultMin,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  /** null: tambah barang baru. */
  product: Product | null;
  /** Semua barang, untuk memastikan kode tidak dobel. */
  products: Product[];
  defaultMin: number;
  onClose: () => void;
  onSave: (d: ProductDraft) => void;
  onDelete: () => void;
}) {
  const firstRef = useRef<HTMLInputElement>(null);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  useEffect(() => {
    if (!open) return;
    setCode(product?.code ?? "");
    setPrice(product ? String(product.price) : "");
    setCost(product ? String(product.cost) : "");
    setConfirmDel(false);
  }, [open, product]);

  const pr = Number(price) || 0;
  const co = Number(cost) || 0;
  const others = products.filter((p) => p.id !== product?.id);
  const cleanCode = normCode(code);
  const dup = cleanCode ? others.find((p) => p.code === cleanCode) : undefined;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    if (dup) {
      codeRef.current?.focus();
      return;
    }
    if (!name || pr <= 0) return;
    onSave({
      /* kosong: dibuatkan kode toko otomatis */
      code: cleanCode || newCode(others),
      name,
      cat: (String(f.get("cat")) as Cat) || "makanan",
      unit: String(f.get("unit") ?? "").trim() || "pcs",
      price: Math.round(pr),
      cost: Math.max(0, Math.round(co)),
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
        <div className={FIELD_LABEL}>
          <label htmlFor={`${uid}-code`}>Kode / barcode</label>
          <span className="flex gap-2">
            <input
              ref={codeRef}
              id={`${uid}-code`}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              /* scanner barcode mengirim Enter setelah kode: pindah ke kolom berikutnya, jangan langsung simpan */
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                (e.currentTarget.form?.elements.namedItem("cat") as HTMLElement | null)?.focus();
              }}
              maxLength={24}
              autoComplete="off"
              spellCheck={false}
              placeholder="Scan / ketik, kosong = otomatis"
              aria-invalid={!!dup}
              aria-describedby={`${uid}-code-note`}
              className="hd-field font-mono"
            />
            <button type="button" onClick={() => setCode(newCode(others))} className={`${BTN_GHOST} shrink-0 !px-3 !text-[13.5px]`}>
              Buat kode
            </button>
          </span>
          <span id={`${uid}-code-note`} className={`text-[12.5px] font-semibold ${dup ? "text-[var(--hd-rose)]" : "font-medium text-[var(--hd-faint)]"}`}>
            {dup ? `Kode ini sudah dipakai ${dup.name}. Satu kode hanya untuk satu barang.` : "Pakai barcode di kemasan. Barang tanpa barcode dapat kode toko berawalan 200."}
          </span>
        </div>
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

function RestockDialog({
  product,
  suggest,
  onClose,
  onSave,
}: {
  product: Product | null;
  /** Saran jumlah pesan dari rumus restock bersama. */
  suggest: number;
  onClose: () => void;
  onSave: (qty: number) => void;
}) {
  const inRef = useRef<HTMLInputElement>(null);
  const [qty, setQty] = useState("");
  useEffect(() => {
    if (product) setQty(String(suggest));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isi saran hanya saat dialog dibuka untuk barang ini
  }, [product]);
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  const after = product ? { ...product, stock: product.stock + n } : null;
  const lv = after ? levelOf(after) : "aman";
  const quick = product ? [...new Set([product.min, suggest, product.min * 4].filter((v) => v > 0))].sort((a, b) => a - b) : [];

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
              <button
                key={v}
                type="button"
                onClick={() => setQty(String(v))}
                aria-label={v === suggest ? `Tambah ${v}, saran pesan` : `Tambah ${v}`}
                className={`h-9 rounded-[9px] px-3 text-[12.5px] font-bold ${v === suggest ? "bg-[var(--hd-a700)] text-[var(--hd-on)] hover:bg-[var(--hd-a800)]" : "bg-muted hover:bg-[var(--hd-hair-strong)]"}`}
              >
                +{v}
                {v === suggest ? " · saran" : ""}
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

/* ================================================================ HUTANG */

type DebtTab = "belum" | "lunas";
const fmtDebtDay = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short" });

/** Isian cicilan untuk satu hutang. Jumlah yang melebihi sisa ditolak. */
function InstallmentForm({ name, left, onCancel, onSave }: { name: string; left: number; onCancel: () => void; onSave: (amount: number) => void }) {
  const uid = useId();
  const inRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  useEffect(() => inRef.current?.focus(), []);
  const n = Number(value);
  const over = n > left;
  const ok = Number.isInteger(n) && n > 0 && !over;
  return (
    <form
      className="col-span-2 grid gap-2 rounded-xl bg-muted p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave(n);
      }}
    >
      <label className={FIELD_LABEL}>
        Jumlah dibayar (Rp)
        <input
          ref={inRef}
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="0"
          aria-label={`Jumlah cicilan ${name}`}
          aria-invalid={over}
          aria-describedby={`${uid}-info`}
          className="hd-field hd-num text-[16px] font-bold"
        />
      </label>
      <p id={`${uid}-info`} aria-live="polite" className={`text-[12.5px] ${over ? "font-semibold text-[var(--hd-rose)]" : "text-muted-foreground"}`}>
        {over ? `Melebihi sisa hutang (${rp(left)}).` : ok ? (n === left ? "Hutang ini jadi lunas." : `Sisa hutang jadi ${rp(left - n)}.`) : `Sisa hutang ${rp(left)}.`}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${BTN_GHOST} h-9 rounded-[9px] px-3 text-[13px]`}>
          Tidak jadi
        </button>
        <button type="submit" disabled={!ok} className={`${BTN_PRIMARY} h-9 rounded-[9px] px-3 text-[13px] disabled:opacity-50`}>
          Simpan cicilan
        </button>
      </div>
    </form>
  );
}

/** Daftar transaksi hutang: catat cicilan, tandai sudah bayar, atau kembalikan ke belum bayar. */
function DebtDialog({
  open,
  sales,
  onClose,
  onPaid,
  onInstall,
  onUndoInstall,
}: {
  open: boolean;
  sales: Sale[];
  onClose: () => void;
  onPaid: (id: string, paid: boolean) => void;
  onInstall: (id: string, amount: number) => void;
  onUndoInstall: (id: string) => void;
}) {
  const uid = useId();
  const [tab, setTab] = useState<DebtTab>("belum");
  const [q, setQ] = useState("");
  /** Hutang yang isian cicilannya sedang terbuka. */
  const [payId, setPayId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setPayId(null);
    setTab("belum");
    setQ("");
  }, [open]);

  const all = sales.filter((s) => isLive(s) && s.method === "hutang" && s.debt);
  const unpaid = all.filter((s) => !s.debt!.paidAt);
  const paid = all.filter((s) => s.debt!.paidAt);
  const needle = q.trim().toLowerCase();
  const shown = (tab === "belum" ? [...unpaid].sort((a, b) => a.at.getTime() - b.at.getTime()) : [...paid].sort((a, b) => b.debt!.paidAt!.getTime() - a.debt!.paidAt!.getTime())).filter(
    (s) => !needle || s.debt!.name.toLowerCase().includes(needle) || s.code.includes(needle),
  );
  const owed = sumLeft(unpaid);
  /* uang yang sudah diterima: hutang lunas + cicilan dari hutang yang belum lunas */
  const received = paid.reduce((a, s) => a + s.total, 0) + unpaid.reduce((a, s) => a + installed(s.debt), 0);
  const shownTotal = tab === "belum" ? sumLeft(shown) : shown.reduce((a, s) => a + s.total, 0);

  return (
    <Modal open={open} onClose={onClose} title="Hutang pelanggan">
      <div className="grid grid-cols-2 gap-2.5">
        <p className="rounded-xl bg-[var(--hd-rose-bg)] px-3 py-2.5">
          <span className="block text-[12.5px] font-semibold text-muted-foreground">Belum dibayar</span>
          <b className="block text-lg font-extrabold tracking-[-0.03em] text-[var(--hd-rose)]">{rp(owed)}</b>
        </p>
        <p className="rounded-xl bg-[var(--hd-good-bg)] px-3 py-2.5">
          <span className="block text-[12.5px] font-semibold text-muted-foreground">Sudah dibayar</span>
          <b className="block text-lg font-extrabold tracking-[-0.03em] text-[var(--hd-good)]">{rp(received)}</b>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Seg
          id={`${uid}-tab`}
          label="Status hutang"
          value={tab}
          onChange={setTab}
          options={[
            { v: "belum", label: `Belum bayar (${unpaid.length})` },
            { v: "lunas", label: `Sudah bayar (${paid.length})` },
          ]}
        />
      </div>
      <label className="relative block">
        <span className="sr-only">Cari nama pelanggan atau kode transaksi</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama pelanggan atau kode" autoComplete="off" className="hd-field hd-search !pl-[38px]" />
      </label>

      <ul className="hd-scroll -mx-1 grid max-h-[min(46vh,420px)] content-start gap-2 overflow-y-auto px-1" aria-label={tab === "belum" ? "Hutang belum dibayar" : "Hutang sudah dibayar"}>
        <AnimatePresence initial={false}>
          {shown.map((s) => {
            const d = s.debt!;
            return (
              <motion.li
                key={s.id}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: tab === "belum" ? 24 : -24, transition: { duration: 0.2 } }}
                transition={{ duration: 0.3, ease: EASE }}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-bold">{d.name}</span>
                  <span className="block text-xs text-[var(--hd-faint)]">
                    <span className="font-mono">{s.code}</span> · {fmtDebtDay.format(s.at)}, {fmtClock.format(s.at)}
                  </span>
                </span>
                <b className={`text-right text-[15px] font-extrabold ${d.paidAt ? "" : "text-[var(--hd-rose)]"}`}>{rp(d.paidAt ? s.total : debtLeft(s))}</b>
                <span className="col-span-2 -mt-1 block truncate text-xs text-muted-foreground">{s.lines.map((l) => `${l.name} ×${l.qty}`).join(", ")}</span>
                {d.note && <span className="col-span-2 -mt-1.5 block text-xs italic text-muted-foreground">“{d.note}”</span>}
                {!!d.payments?.length && (
                  <div className="col-span-2 grid gap-1 rounded-lg bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                    <p className="flex justify-between gap-3">
                      <span>Total hutang</span>
                      <b className="text-foreground">{rp(s.total)}</b>
                    </p>
                    {d.payments.map((p, i) => (
                      <p key={i} className="flex justify-between gap-3">
                        <span>
                          Cicilan {i + 1} · {fmtDebtDay.format(p.at)}, {fmtClock.format(p.at)}
                        </span>
                        <span className="font-bold text-[var(--hd-good)]">−{rp(p.amount)}</span>
                      </p>
                    ))}
                    {!d.paidAt && (
                      <button type="button" onClick={() => onUndoInstall(s.id)} className={`${LINK_BTN} justify-self-start text-xs`} aria-label={`Hapus cicilan terakhir ${d.name}`}>
                        Hapus cicilan terakhir
                      </button>
                    )}
                  </div>
                )}
                {payId === s.id && !d.paidAt ? (
                  <InstallmentForm
                    name={d.name}
                    left={debtLeft(s)}
                    onCancel={() => setPayId(null)}
                    onSave={(n) => {
                      onInstall(s.id, n);
                      setPayId(null);
                    }}
                  />
                ) : (
                <span className="col-span-2 flex flex-wrap items-center justify-between gap-2">
                  {d.paidAt ? (
                    <>
                      <Pill tone="good">Lunas {fmtDebtDay.format(d.paidAt)}</Pill>
                      <button type="button" onClick={() => onPaid(s.id, false)} className={`${BTN_GHOST} h-9 rounded-[9px] px-3 text-[13px]`}>
                        <Undo2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        Belum bayar
                      </button>
                    </>
                  ) : (
                    <>
                      <Pill tone={installed(d) ? "amber" : "rose"}>{installed(d) ? "Dicicil" : "Belum bayar"}</Pill>
                      <span className="flex gap-2 max-sm:w-full">
                        <button type="button" onClick={() => setPayId(s.id)} className={`${BTN_GHOST} h-9 rounded-[9px] px-3 text-[13px] max-sm:flex-1 max-sm:px-2`} aria-label={`Bayar sebagian hutang ${d.name}, sisa ${rp(debtLeft(s))}`}>
                          <HandCoins className="h-4 w-4 max-sm:hidden" strokeWidth={2} aria-hidden="true" />
                          Bayar sebagian
                        </button>
                        <button type="button" onClick={() => onPaid(s.id, true)} className={`${BTN_PRIMARY} h-9 rounded-[9px] px-3 text-[13px] max-sm:flex-1 max-sm:px-2`} aria-label={`Tandai hutang ${d.name} ${rp(debtLeft(s))} sudah bayar`}>
                          <CircleCheck className="h-4 w-4 max-sm:hidden" strokeWidth={2} aria-hidden="true" />
                          {installed(d) ? "Lunasi" : "Sudah bayar"}
                        </button>
                      </span>
                    </>
                  )}
                </span>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
        {shown.length === 0 && (
          <li className="rounded-xl px-3 py-7 text-center text-[13.5px] text-[var(--hd-faint)] shadow-[inset_0_0_0_1.5px_var(--border)]">
            {needle ? `Tidak ada hutang yang cocok dengan “${q.trim()}”.` : tab === "belum" ? "Tidak ada hutang yang belum dibayar. 🎉" : "Belum ada hutang yang dilunasi."}
          </li>
        )}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3.5">
        <span className="text-[13px] text-muted-foreground">
          {shown.length} transaksi · <b className="text-foreground">{rp(shownTotal)}</b>
        </span>
        <button type="button" onClick={onClose} className={BTN_GHOST}>
          Tutup
        </button>
      </div>
    </Modal>
  );
}

/* ========================================================= BATAL & RETUR */

type FixMode = "tukar" | "retur" | "batal";
const fmtFixStamp = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Tombol − angka + untuk jumlah di dialog ubah transaksi. */
function QtyStepper({ n, max, name, what, set }: { n: number; max: number; name: string; what: string; set: (v: number) => void }) {
  return (
    <span className="flex items-center gap-1.5">
      <button type="button" onClick={() => set(n - 1)} disabled={n <= 0} aria-label={`Kurangi ${what} ${name}`} className="grid h-8 w-8 place-items-center rounded-[9px] bg-muted hover:bg-[var(--hd-hair-strong)] disabled:opacity-40">
        <Minus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        /* 0 tampil sebagai kolom kosong (placeholder), supaya mengetik ulang tidak jadi "03" */
        value={n || ""}
        placeholder="0"
        onChange={(e) => set(Math.floor(Number(e.target.value) || 0))}
        aria-label={`Jumlah ${what} ${name}`}
        className="hd-field hd-num !h-8 !w-12 !px-1 text-center font-extrabold"
      />
      <button type="button" onClick={() => set(n + 1)} disabled={n >= max} aria-label={`Tambah ${what} ${name}`} className="grid h-8 w-8 place-items-center rounded-[9px] bg-muted hover:bg-[var(--hd-hair-strong)] disabled:opacity-40">
        <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
      </button>
    </span>
  );
}

/** Tukar/tambah barang, retur sebagian barang, atau batalkan seluruh transaksi. */
function FixDialog({
  sale,
  products,
  onClose,
  onVoid,
  onReturn,
  onReceipt,
}: {
  sale: Sale | null;
  products: Product[];
  onClose: () => void;
  /** Buka struk transaksi ini. */
  onReceipt?: (id: string) => void;
  onVoid: (id: string, restock: boolean, reason: string) => void;
  onReturn: (id: string, qty: Record<string, number>, restock: boolean, reason: string, add?: Record<string, number>) => void;
}) {
  const uid = useId();
  const [mode, setMode] = useState<FixMode>("tukar");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [add, setAdd] = useState<Record<string, number>>({});
  const [find, setFind] = useState("");
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const saleId = sale?.id;
  useEffect(() => {
    if (!saleId) return;
    setMode("tukar");
    setQty({});
    setAdd({});
    setFind("");
    setRestock(true);
    setReason("");
  }, [saleId]);

  const s = sale;
  const M = s ? METHODS.find((m) => m.v === s.method)! : null;
  const swap = mode === "tukar";
  const back = s ? s.lines.map((l) => ({ l, n: Math.min(l.qty, qty[l.pid] ?? 0) })).filter((x) => x.n > 0) : [];
  const backTotal = back.reduce((a, x) => a + x.n * x.l.price, 0);
  const backCount = back.reduce((a, x) => a + x.n, 0);
  const backOf = (pid: string) => back.find((x) => x.l.pid === pid)?.n ?? 0;
  const all = s ? back.length === s.lines.length && back.every((x) => x.n === x.l.qty) : false;

  /* barang pengganti/tambahan: harga ikut transaksi kalau barangnya sudah ada di sana */
  const maxAdd = (p: Product) => p.stock + (restock ? backOf(p.id) : 0);
  const priceIn = (p: Product) => s?.lines.find((l) => l.pid === p.id)?.price ?? p.price;
  /* baris tetap tampil walau jumlahnya 0 (mis. sedang mengetik ulang), tapi hanya yang > 0 yang dihitung */
  const rows = products.filter((p) => p.id in add).map((p) => ({ p, n: Math.min(maxAdd(p), add[p.id] ?? 0) }));
  const picked = rows.filter((x) => x.n > 0);
  const addTotal = picked.reduce((a, x) => a + x.n * priceIn(x.p), 0);
  const addCount = picked.reduce((a, x) => a + x.n, 0);
  const setAddN = (p: Product, v: number) => setAdd((a) => ({ ...a, [p.id]: Math.min(maxAdd(p), Math.max(0, v)) }));
  const q = find.trim().toLowerCase();
  const hits = q
    ? products
        .map((p) => ({ p, r: matchRank(p, q) }))
        .filter((x) => x.r >= 0)
        .sort((a, b) => a.r - b.r || a.p.name.localeCompare(b.p.name))
        .slice(0, 5)
        .map((x) => x.p)
    : [];
  const pick = (p: Product) => {
    if (maxAdd(p) <= (add[p.id] ?? 0)) return;
    setAddN(p, (add[p.id] ?? 0) + 1);
    setFind("");
  };

  const owes = s ? isUnpaid(s) : false;
  const diff = addTotal - backTotal;
  /* nilai transaksi yang turun: berapa yang memotong hutang, berapa uang cicilan yang dikembalikan */
  const cut = s ? splitCut(s, mode === "batal" ? s.total : swap ? Math.max(0, -diff) : backTotal) : { debt: 0, cash: 0 };
  const cutCash = owes && cut.cash > 0 && (
    <p className="flex items-center justify-between gap-3 rounded-xl bg-[var(--hd-rose-bg)] px-3 py-2.5 text-sm">
      <span className="font-semibold text-muted-foreground">Cicilan dikembalikan ke pembeli</span>
      <b className="text-base font-extrabold">{rp(cut.cash)}</b>
    </p>
  );
  const can = !!s && !s.voidedAt && (mode === "batal" ? s.lines.length > 0 : swap ? addCount > 0 : backCount > 0);
  const submit = () => {
    if (!s || !can) return;
    const why = reason.trim();
    const backQty = Object.fromEntries(back.map((x) => [x.l.pid, x.n]));
    if (mode === "batal") onVoid(s.id, restock, why);
    else if (swap) onReturn(s.id, backQty, restock, why, Object.fromEntries(picked.map((x) => [x.p.id, x.n])));
    else onReturn(s.id, backQty, restock, why);
  };

  const returnList = (title: string) =>
    s && (
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between text-[13px] font-bold text-muted-foreground">
          <span>{title}</span>
          <button type="button" className={LINK_BTN} onClick={() => setQty(all ? {} : Object.fromEntries(s.lines.map((l) => [l.pid, l.qty])))}>
            {all ? "Kosongkan" : "Pilih semua"}
          </button>
        </div>
        <ul className="hd-scroll -mx-1 grid max-h-[min(30vh,260px)] gap-1.5 overflow-y-auto px-1">
          {s.lines.map((l) => {
            const n = Math.min(l.qty, qty[l.pid] ?? 0);
            return (
              <li key={l.pid} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2 shadow-[inset_0_0_0_1px_var(--border)] ${n ? "bg-[var(--hd-soft)]" : ""}`}>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{l.name}</span>
                  <span className="block text-xs text-[var(--hd-faint)]">
                    dibeli {l.qty} × {rp(l.price)}
                  </span>
                </span>
                <QtyStepper n={n} max={l.qty} name={l.name} what="retur" set={(v) => setQty((x) => ({ ...x, [l.pid]: Math.min(l.qty, Math.max(0, v)) }))} />
              </li>
            );
          })}
        </ul>
      </div>
    );

  return (
    <Modal open={!!s} onClose={onClose} title="Ubah transaksi">
      {s && M && (
        <>
          <p className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted px-3 py-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-card text-muted-foreground" aria-hidden="true">
              <M.icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
            </span>
            <span className="min-w-0">
              <b className="block font-mono tracking-[0.02em]">{s.code}</b>
              <span className="block truncate text-xs text-muted-foreground">
                {fmtFixStamp.format(s.at)} · {M.label}
                {s.debt ? ` ${s.debt.name} · ${debtStatus(s).label}` : ""}
              </span>
            </span>
            <b className="text-right text-base font-extrabold">{rp(s.total)}</b>
          </p>
          {onReceipt && (
            <button type="button" onClick={() => onReceipt(s.id)} className={`${LINK_BTN} -mt-1.5 inline-flex items-center gap-1.5 justify-self-start`}>
              <Printer className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Lihat / cetak struk
            </button>
          )}

          {s.voidedAt ? (
            <p className="rounded-xl bg-[var(--hd-rose-bg)] px-3 py-2.5 text-[13.5px] text-muted-foreground">
              Transaksi ini sudah <b className="text-[var(--hd-rose)]">dibatalkan</b> pada {fmtFixStamp.format(s.voidedAt)}
              {s.voidReason ? ` (${s.voidReason})` : ""}.
            </p>
          ) : (
            <>
              <Seg
                id={`${uid}-mode`}
                label="Pilih tindakan"
                value={mode}
                onChange={setMode}
                options={[
                  { v: "tukar", label: "Tukar / tambah" },
                  { v: "retur", label: "Retur" },
                  { v: "batal", label: "Batalkan" },
                ]}
              />

              {mode === "batal" ? (
                <p className="rounded-xl bg-muted px-3 py-2.5 text-[13.5px] text-muted-foreground">
                  Seluruh transaksi dihapus dari omzet, laba, dan laporan. Pakai ini kalau kasir salah input atau pembeli batal beli. Riwayatnya tetap terlihat dengan tanda <b className="text-[var(--hd-rose)]">Dibatalkan</b>.
                </p>
              ) : (
                returnList(swap ? "Barang yang dikembalikan (boleh kosong)" : "Jumlah yang dikembalikan")
              )}

              {swap && (
                <div className="grid gap-1.5">
                  <label htmlFor={`${uid}-find`} className="text-[13px] font-bold text-muted-foreground">
                    Barang pengganti / tambahan
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--hd-faint)]" strokeWidth={2} aria-hidden="true" />
                    <input
                      id={`${uid}-find`}
                      type="search"
                      value={find}
                      onChange={(e) => setFind(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const first = hits.find((p) => maxAdd(p) > (add[p.id] ?? 0));
                          if (first) pick(first);
                        } else if (e.key === "Escape" && find) {
                          /* Esc hanya mengosongkan kolom cari; dialog (dan pilihan barangnya) tetap terbuka */
                          e.preventDefault();
                          e.stopPropagation();
                          setFind("");
                        }
                      }}
                      placeholder="Cari nama atau kode, Enter untuk tambah"
                      autoComplete="off"
                      className="hd-field !pl-9"
                    />
                  </div>
                  {q && (
                    <ul className="grid gap-1" aria-label="Hasil cari barang">
                      {hits.map((p) => {
                        const left = maxAdd(p) - (add[p.id] ?? 0);
                        return (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => pick(p)}
                              disabled={left <= 0}
                              className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-muted disabled:opacity-45"
                            >
                              <CoMark co={productMark(p)} size={26} />
                              <span className="min-w-0">
                                <span className="block truncate text-[13.5px] font-bold">{p.name}</span>
                                <span className="block text-xs text-[var(--hd-faint)]">{left > 0 ? `stok ${maxAdd(p)}` : "stok habis"}</span>
                              </span>
                              <b className="text-[13.5px]">{rp(priceIn(p))}</b>
                            </button>
                          </li>
                        );
                      })}
                      {hits.length === 0 && <li className="px-2.5 py-1.5 text-[13px] text-[var(--hd-faint)]">Tidak ada barang dengan nama atau kode itu.</li>}
                    </ul>
                  )}
                  {rows.length > 0 && (
                    <ul className="grid gap-1.5">
                      {rows.map(({ p, n }) => (
                        <li key={p.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2 ${n ? "bg-[var(--hd-good-bg)]" : "shadow-[inset_0_0_0_1px_var(--border)]"}`}>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold">{p.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {n} × {rp(priceIn(p))} · stok {maxAdd(p)}
                            </span>
                          </span>
                          <QtyStepper n={n} max={maxAdd(p)} name={p.name} what="barang baru" set={(v) => setAddN(p, v)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {(mode === "batal" || backCount > 0) && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-muted p-3">
                  <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] flex-none accent-[var(--hd-a700)]" />
                  <span>
                    <b className="block text-[14px] font-bold">Barang kembali ke stok</b>
                    <span className={CARD_SUB}>Matikan kalau barangnya rusak atau dibuang.</span>
                  </span>
                </label>
              )}
              <label className={FIELD_LABEL}>
                <span>
                  Alasan <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
                </span>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && submit()}
                  maxLength={60}
                  placeholder={mode === "batal" ? "mis. salah input, pembeli batal" : swap ? "mis. ganti rasa, salah ambil ukuran" : "mis. kemasan rusak, salah ambil"}
                  autoComplete="off"
                  className="hd-field"
                />
              </label>

              {swap ? (
                <div className="grid gap-1 rounded-xl bg-muted px-3 py-2.5 text-sm">
                  <p className="flex justify-between gap-3 text-muted-foreground">
                    <span>Barang dikembalikan</span>
                    <span className="font-bold">−{rp(backTotal)}</span>
                  </p>
                  <p className="flex justify-between gap-3 text-muted-foreground">
                    <span>Barang baru</span>
                    <span className="font-bold">+{rp(addTotal)}</span>
                  </p>
                  <p className={`mt-1 flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 ${diff > 0 ? "bg-[var(--hd-good-bg)]" : diff < 0 ? "bg-[var(--hd-rose-bg)]" : "bg-card"}`}>
                    <span className="font-semibold text-muted-foreground">
                      {diff === 0 ? "Selisih" : owes ? (diff > 0 ? "Hutang bertambah" : "Hutang berkurang") : diff > 0 ? "Pembeli bayar tambahan" : "Uang kembalian"}
                    </span>
                    <b className="text-base font-extrabold">{diff === 0 ? "Pas, tanpa selisih" : rp(owes && diff < 0 ? cut.debt : Math.abs(diff))}</b>
                  </p>
                  <span className="text-xs text-[var(--hd-faint)]">
                    Total transaksi jadi <b className="text-foreground">{rp(s.total + diff)}</b>
                  </span>
                </div>
              ) : (
                <p className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${(mode === "batal" ? s.total : backTotal) ? "bg-[var(--hd-rose-bg)]" : "bg-muted"}`}>
                  <span className="font-semibold text-muted-foreground">{owes ? "Hutang berkurang" : "Uang dikembalikan"}</span>
                  <b className="text-base font-extrabold">{rp(owes ? cut.debt : mode === "batal" ? s.total : backTotal)}</b>
                </p>
              )}
              {cutCash}
            </>
          )}

          <div className="mt-1 flex flex-wrap justify-end gap-2.5">
            <button type="button" onClick={onClose} className={BTN_GHOST}>
              {s.voidedAt ? "Tutup" : "Tidak jadi"}
            </button>
            {!s.voidedAt && (
              <button
                type="button"
                onClick={submit}
                disabled={!can}
                className={`${BTN} ${mode === "batal" ? "bg-[#b23333] text-white hover:bg-[#962828]" : "bg-[var(--hd-a700)] text-[var(--hd-on)] hover:bg-[var(--hd-a800)]"} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {swap ? <ArrowLeftRight className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" /> : <Undo2 className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />}
                {mode === "batal" ? "Batalkan transaksi" : swap ? (addCount ? (backCount ? "Simpan tukar" : `Tambah ${addCount} barang`) : "Pilih barang baru") : backCount ? `Retur ${backCount} barang` : "Pilih barang"}
              </button>
            )}
          </div>
        </>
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
/** Jumlah pengeluaran yang langsung tampil di Dashboard. */
const EXP_SHOWN = 6;
const expOf = (c: ExpCat) => EXP_CATS.find((e) => e.v === c) ?? EXP_CATS[0]!;

const CAT_COLOR: Record<Cat, string> = { makanan: "var(--hd-cat-2)", minuman: "var(--hd-cat-1)", sembako: "var(--hd-cat-4)", rumah: "var(--hd-cat-3)" };
const METHOD_COLOR: Record<PayMethod, string> = { tunai: "var(--hd-cat-3)", qris: "var(--hd-cat-1)", transfer: "var(--hd-cat-4)", hutang: "var(--hd-rose)" };
/** Transaksi yang masih berlaku (tidak dibatalkan). */
const isLive = (s: Sale) => !s.voidedAt;
/** Transaksi hutang yang belum dibayar. */
const isUnpaid = (s: Sale) => isLive(s) && s.method === "hutang" && !!s.debt && !s.debt.paidAt;
/** Jumlah cicilan yang sudah diterima. */
const installed = (d: Debt | undefined) => (d?.payments ?? []).reduce((a, p) => a + p.amount, 0);
/** Sisa hutang satu transaksi: total dikurangi cicilan. 0 kalau sudah lunas, batal, atau bukan hutang. */
const debtLeft = (s: Sale) => (isUnpaid(s) ? Math.max(0, s.total - installed(s.debt)) : 0);
const sumLeft = (sales: Sale[]) => sales.reduce((a, s) => a + debtLeft(s), 0);
/** Label status hutang yang sama di kasir, laporan, dan dialog. */
const debtStatus = (s: Sale): { tone: "good" | "amber" | "rose"; label: string } =>
  s.debt?.paidAt ? { tone: "good", label: "Lunas" } : installed(s.debt) ? { tone: "amber", label: `Sisa ${rp(debtLeft(s))}` } : { tone: "rose", label: "Belum bayar" };
/** Nilai transaksi turun sebesar `amount`: potong sisa hutang dulu, selebihnya uang cicilan yang dikembalikan ke pembeli. */
const splitCut = (s: Sale, amount: number) => {
  const debt = Math.min(debtLeft(s), amount);
  return { debt, cash: amount - debt };
};
/**
 * Cocokkan cicilan dengan total transaksi yang baru (setelah retur/tukar), supaya cicilan tidak pernah melebihi total:
 * kelebihannya dianggap sudah dikembalikan, dan hutang yang cicilannya sudah menutup total menjadi lunas.
 */
function settleDebt(d: Debt, total: number, at: Date): Debt {
  if (!d.payments?.length) return d;
  const payments: DebtPayment[] = [];
  let room = total;
  for (const p of d.payments) {
    const amount = Math.min(p.amount, room);
    if (amount > 0) payments.push({ ...p, amount });
    room -= amount;
  }
  /* sudah lunas lalu menambah barang: selisihnya dibayar saat itu juga */
  if (d.paidAt && room > 0) payments.push({ at, amount: room });
  return { ...d, payments, ...(d.paidAt || room <= 0 ? { paidAt: d.paidAt ?? at } : {}) };
}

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
/** Berapa hari yang lalu (0 = hari ini, minus = belum terjadi). */
const dayIndex = (d: Date) => Math.round((startOfDay(new Date()).getTime() - startOfDay(d).getTime()) / DAY);
const isToday = (s: Sale) => dayIndex(s.at) === 0;
const emptyCat = (): Record<Cat, number> => ({ makanan: 0, minuman: 0, sembako: 0, rumah: 0 });
const emptyMethod = (): Record<PayMethod, number> => ({ tunai: 0, qris: 0, transfer: 0, hutang: 0 });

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
    out.push({ date, omzet, laba, trx: Math.max(1, Math.round(items / 3.4)), items, units, cat, method: { tunai: omzet * t, qris: omzet * qr, transfer: omzet * Math.max(0, 1 - t - qr), hutang: 0 } });
  }
  return out;
}

/** Ringkasan satu hari, dihitung langsung dari transaksi kasir. */
function statOf(date: Date, sales: Sale[], products: Product[]): DayStat {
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
      const c = l.cat ?? products.find((p) => p.id === l.pid)?.cat;
      if (c) cat[c] += l.qty * l.price;
    }
  }
  return { date, omzet, laba, trx: sales.length, items, units, cat, method };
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

/** Satu entri per hari (indeks 0 = hari ini): riwayat harian ditambah transaksi kasir pada tanggal itu. Hari tanpa catatan bernilai nol. */
function buildDays({ sales, products, history }: Pick<StoreData, "sales" | "products" | "history">): DayStat[] {
  const past = new Map<number, DayStat>();
  const sold = new Map<number, Sale[]>();
  let last = HISTORY_DAYS;
  for (const h of history) {
    const k = dayIndex(h.date);
    past.set(k, h);
    last = Math.max(last, k);
  }
  for (const s of sales) {
    if (!isLive(s)) continue;
    const k = dayIndex(s.at);
    sold.set(k, [...(sold.get(k) ?? []), s]);
    last = Math.max(last, k);
  }
  return Array.from({ length: last + 1 }, (_, k) => {
    const date = daysAgo(k);
    const live = statOf(date, sold.get(k) ?? [], products);
    const old = past.get(k);
    return old ? { ...sumRange([old, live], 0, 1), date } : live;
  });
}

function useDays({ sales, products, history }: StoreData) {
  const today = isoDate(new Date());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` menggeser indeks hari saat lewat tengah malam
  return useMemo(() => buildDays({ sales, products, history }), [sales, products, history, today]);
}

/* ============================================================ SARAN RESTOCK */

/** Rata-rata penjualan dihitung dari 14 hari terakhir, dan pesanan mengisi stok untuk 14 hari. */
const RESTOCK_DAYS = 14;
/** Barang yang diperkirakan habis dalam 3 hari ikut disarankan, walaupun stoknya masih di atas minimum. */
const RESTOCK_WARN_DAYS = 3;

interface RestockPlan {
  p: Product;
  /** Rata-rata terjual per hari. */
  avg: number;
  /** Perkiraan sisa hari sampai stok habis (Infinity kalau belum ada penjualan). */
  left: number;
  /** Saran jumlah pesan. */
  order: number;
}

/**
 * Satu rumus saran restock untuk halaman Stok, Dashboard, dan dialog Stok masuk:
 * isi stok sampai cukup untuk 14 hari penjualan, minimal 2× stok minimum.
 */
function restockOf(p: Product, units: Record<string, number>): RestockPlan {
  const avg = (units[p.id] ?? 0) / RESTOCK_DAYS;
  const left = p.stock <= 0 ? 0 : avg > 0 ? p.stock / avg : Infinity;
  const target = Math.max(p.min * 2, Math.ceil(avg * RESTOCK_DAYS));
  return { p, avg, left, order: Math.max(1, target - p.stock) };
}

/** Jumlah terjual per barang selama 14 hari terakhir. */
const soldRecent = (days: DayStat[]) => sumRange(days, 0, RESTOCK_DAYS - 1).units;

/** Barang yang perlu restock: stok di bawah/sama dengan minimum, atau habis dalam 3 hari. Paling mendesak di atas. */
function restockList(products: Product[], days: DayStat[]): RestockPlan[] {
  const units = soldRecent(days);
  return products
    .map((p) => restockOf(p, units))
    .filter((r) => r.p.stock <= r.p.min || r.left <= RESTOCK_WARN_DAYS)
    .sort((a, b) => a.left - b.left || LEVEL_RANK[levelOf(a.p)] - LEVEL_RANK[levelOf(b.p)]);
}

/** Label sisa hari, sama di Stok dan Dashboard. */
function RestockLeft({ r }: { r: RestockPlan }) {
  if (r.p.stock <= 0) return <Pill tone="rose">Habis</Pill>;
  if (r.left === Infinity) return <Pill tone="amber">Menipis</Pill>;
  return <Pill tone={r.left < 3 ? "rose" : "amber"}>±{Math.max(1, Math.floor(r.left))} hari</Pill>;
}

const fmtPerDay = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: 1 });

/* ============================================================ DASHBOARD */

function DashboardView({
  ctx,
  store,
  restockAll,
  onAddExpense,
  onEditExpense,
  onDebts,
}: {
  ctx: Ctx;
  store: StoreData;
  /** Saran restock bersama (sama dengan halaman Stok). */
  restockAll: RestockPlan[];
  onAddExpense: () => void;
  onEditExpense: (e: Expense) => void;
  onDebts: () => void;
}) {
  const uid = useId();
  const reduce = useReducedMotion();
  const { products, expenses, target } = store;
  const days = useDays(store);

  /* hutang pelanggan yang belum dibayar, dikelompokkan per nama */
  const unpaid = store.sales.filter(isUnpaid);
  const owedTotal = sumLeft(unpaid);
  const paidCount = store.sales.filter((s) => isLive(s) && s.debt?.paidAt).length;
  const byName = [...unpaid.reduce((m, s) => {
    const k = s.debt!.name.toLowerCase();
    const r = m.get(k) ?? { name: s.debt!.name, n: 0, total: 0, since: s.at };
    r.n++;
    r.total += debtLeft(s);
    if (s.at < r.since) r.since = s.at;
    return m.set(k, r);
  }, new Map<string, { name: string; n: number; total: number; since: Date }>()).values()].sort((a, b) => b.total - a.total);

  /* bulan ini vs hari yang sama bulan lalu */
  const now = new Date();
  const dom = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const prevStart = Math.round((startOfDay(now).getTime() - new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime()) / DAY);
  const month = sumRange(days, 0, dom - 1);
  /* bulan lalu bisa lebih pendek (31 Mar vs Februari): ambil paling banyak sampai akhir bulan lalu, jangan masuk ke bulan ini */
  const prevDays = Math.min(dom, new Date(now.getFullYear(), now.getMonth(), 0).getDate());
  const prevMonth = sumRange(days, prevStart - prevDays + 1, prevStart);
  const growth = pct(month.omzet, prevMonth.omzet);
  const goalPct = Math.round((month.omzet / target) * 100);
  const projection = (month.omzet / dom) * daysInMonth;
  const margin = month.omzet ? Math.round((month.laba / month.omzet) * 100) : 0;

  /* pengeluaran & laba bersih */
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const exp = expenses.filter((e) => e.at >= monthStart).sort((a, b) => b.at.getTime() - a.at.getTime());
  /* kartu menampilkan 6 terbaru; sisanya lewat tombol, supaya semuanya tetap bisa diubah */
  const [allExp, setAllExp] = useState(false);
  const expTotal = exp.reduce((a, e) => a + e.amount, 0);
  const net = month.laba - expTotal;
  const labMax = Math.max(month.laba, expTotal, 1);

  /* 7 hari terakhir */
  const week = days.slice(0, 7).reverse();
  const weekSum = week.reduce((a, d) => a + d.omzet, 0);
  const lastWeek = sumRange(days, 7, 13).omzet;
  const weekGrowth = pct(weekSum, lastWeek);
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
    .filter((t) => t.q > 0)
    .sort((a, b) => b.q * b.p.price - a.q * a.p.price)
    .slice(0, 5);
  const topMax = Math.max(...top.map((t) => t.q * t.p.price), 1);

  /* saran restock: rumus bersama dengan halaman Stok, tampilkan 5 paling mendesak */
  const restock = restockAll.slice(0, 5);

  /* insight otomatis */
  const dowSum = Array<number>(7).fill(0);
  for (let i = 1; i <= 28; i++) {
    const d = days[i];
    if (d) dowSum[d.date.getDay()]! += d.omzet;
  }
  const bestDow = dowSum.indexOf(Math.max(...dowSum));
  const bestDowName = fmtWeekdayLong.format(new Date(2026, 0, 4 + bestDow));
  const best = products.map((p) => ({ p, q: month.units[p.id] ?? 0 })).sort((a, b) => b.q - a.q)[0];
  const insights: ReactNode[] = [];
  if (lastWeek > 0)
    insights.push(
      <>
        Omzet 7 hari terakhir <b className="text-foreground">{weekGrowth >= 0 ? "naik" : "turun"} {Math.abs(weekGrowth)}%</b> dibanding minggu sebelumnya.
      </>,
    );
  if (best?.q)
    insights.push(
      <>
        <b className="text-foreground">{best.p.name}</b> paling laris bulan ini ({best.q} {best.p.unit}).
      </>,
    );
  if (dowSum[bestDow]! > 0)
    insights.push(
      <>
        Hari paling ramai: <b className="text-foreground">{bestDowName}</b>. Pastikan stok aman sebelum hari itu.
      </>,
    );
  if (month.omzet > 0)
    insights.push(
      <>
        Margin laba kotor <b className="text-foreground">{margin}%</b> dari omzet.
      </>,
    );
  if (insights.length === 0) insights.push("Insight muncul setelah ada transaksi di kasir.");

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
                {prevMonth.omzet > 0 ? (
                  <>
                    <Trend up={growth >= 0} onHero>
                      {Math.abs(growth)}%
                    </Trend>
                    {prevDays < dom ? "dibanding sebulan penuh bulan lalu" : `dibanding ${dom} hari pertama bulan lalu`}
                  </>
                ) : (
                  "Belum ada data bulan lalu untuk dibandingkan"
                )}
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
            {net !== 0 && <Pill tone={net > 0 ? "good" : "rose"}>{net > 0 ? "Untung" : "Rugi"}</Pill>}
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

        {/* hutang pelanggan */}
        <motion.article {...land(2)} className="hd-card flex flex-col" style={{ gridArea: "debt" }} aria-labelledby={`${uid}-debt`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-debt`} className={`${CARD_TITLE} inline-flex items-center gap-2`}>
                <HandCoins className="h-[18px] w-[18px] text-[var(--hd-ink-accent)]" strokeWidth={2} aria-hidden="true" />
                Hutang pelanggan
              </h2>
              <p className={CARD_SUB}>Belum dibayar · semua waktu</p>
            </div>
            <Pill tone={unpaid.length ? "rose" : "good"}>{unpaid.length ? `${unpaid.length} transaksi` : "Lunas semua"}</Pill>
          </div>
          <button type="button" onClick={onDebts} className="group mt-3 grid gap-1 rounded-xl text-left" aria-label={`Atur hutang: ${unpaid.length} transaksi belum dibayar, total ${rp(owedTotal)}`}>
            <span className={`text-[clamp(28px,2.4vw,34px)] font-extrabold leading-none tracking-[-0.045em] ${owedTotal ? "text-[var(--hd-rose)]" : ""}`}>
              <Num value={owedTotal} fmt={rp} delay={0.3} />
            </span>
            <span className="text-[13px] text-muted-foreground">
              {unpaid.length ? (
                <>
                  <b className="text-foreground">{unpaid.length}</b> transaksi hutang dari <b className="text-foreground">{byName.length}</b> pelanggan
                </>
              ) : paidCount ? (
                `${paidCount} hutang sudah dilunasi`
              ) : (
                "Belum ada transaksi hutang"
              )}
            </span>
          </button>
          <ul className="mt-3 grid gap-1.5">
            {byName.slice(0, 3).map((r) => (
              <li key={r.name}>
                <button type="button" onClick={onDebts} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl bg-muted px-3 py-2 text-left transition-colors hover:bg-[var(--hd-hair-strong)]">
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-bold">{r.name}</span>
                    <span className="block text-xs text-[var(--hd-faint)]">
                      {r.n} transaksi · sejak {fmtDay.format(r.since)}
                    </span>
                  </span>
                  <b className="text-[13.5px] font-extrabold">{rp(r.total)}</b>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-3.5">
            <button type="button" onClick={onDebts} className={`${BTN_GHOST} h-10 w-full text-[13.5px]`}>
              Atur pembayaran hutang
              <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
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
          {top.length === 0 && <p className="mt-3.5 text-[13.5px] text-[var(--hd-faint)]">Belum ada penjualan 30 hari terakhir.</p>}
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
              {(allExp ? exp : exp.slice(0, EXP_SHOWN)).map((e, i) => (
                <motion.li
                  key={e.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: EASE }}
                  className={i ? "border-t border-border" : ""}
                >
                  <button
                    type="button"
                    onClick={() => onEditExpense(e)}
                    aria-label={`Ubah pengeluaran ${e.label}, ${rp(e.amount)}`}
                    className="-mx-2 grid w-[calc(100%+16px)] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <span className="h-8 w-1.5 rounded-full" style={{ background: expOf(e.cat).c }} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{e.label}</span>
                      <span className="block text-xs text-[var(--hd-faint)]">
                        {fmtDay.format(e.at)} · {expOf(e.cat).label}
                      </span>
                    </span>
                    <b className="text-right text-sm font-extrabold">{rp(e.amount)}</b>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
            {exp.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Belum ada pengeluaran bulan ini.</li>}
          </ul>
          {exp.length > EXP_SHOWN && (
            <button type="button" onClick={() => setAllExp(!allExp)} aria-expanded={allExp} className={`${LINK_BTN} mt-2 justify-self-start self-start`}>
              {allExp ? "Tampilkan 6 terbaru" : `Lihat ${exp.length - EXP_SHOWN} lainnya`}
            </button>
          )}
        </motion.article>

        {/* saran restock */}
        <motion.article {...land(6)} className="hd-card flex flex-col" style={{ gridArea: "rst" }} aria-labelledby={`${uid}-rst`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`${uid}-rst`} className={CARD_TITLE}>
                Saran restock
              </h2>
              <p className={CARD_SUB}>Stok ≤ minimum atau habis dalam 3 hari · pesan untuk 14 hari</p>
            </div>
            <Pill tone={restockAll.length ? (restockAll.some((r) => r.p.stock <= 0) ? "rose" : "amber") : "good"}>
              {restockAll.length ? `${restockAll.length} produk` : "Aman"}
            </Pill>
          </div>
          <ul className="mt-3.5 grid gap-2">
            {restock.map((r) => (
              <li key={r.p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl bg-muted px-2.5 py-2">
                <CoMark co={productMark(r.p)} size={28} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-bold">{r.p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Stok {r.p.stock}
                    {r.avg > 0 ? ` · laku ±${fmtPerDay(r.avg)}/hari` : ""} · pesan {r.order} {r.p.unit}
                  </span>
                </span>
                <RestockLeft r={r} />
              </li>
            ))}
            {restock.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Semua stok di atas minimum dan cukup untuk 3 hari ke depan.</li>}
          </ul>
          {restockAll.length > restock.length && (
            <button type="button" onClick={() => ctx.go("stok")} className="mt-2.5 self-start text-[13px] font-bold text-muted-foreground hover:text-foreground">
              Lihat {restockAll.length - restock.length} lainnya di Stok →
            </button>
          )}
        </motion.article>
      </div>
    </>
  );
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
  if (v <= 0) return 100_000;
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

function ReportsView({ ctx, store, onFix, onReceipt }: { ctx: Ctx; store: StoreData; onFix: (id: string) => void; onReceipt?: (id: string) => void }) {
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
    .filter((r) => r.q > 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);
  const top = rows[0]?.v || 1;

  const exportCsv = () => {
    const lines = [["Tanggal", "Omzet", "Laba kotor", "Transaksi", "Item terjual", "Tunai", "QRIS", "Transfer", "Hutang"].join(";")];
    for (let i = n - 1; i >= 0; i--) {
      const d = days[i]!;
      lines.push([isoDate(d.date), d.omzet, d.laba, d.trx, d.items, d.method.tunai, d.method.qris, d.method.transfer, d.method.hutang].map((x) => (typeof x === "number" ? Math.round(x) : x)).join(";"));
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
              {prev.trx > 0 ? (
                <>
                  <Trend up={kp.d >= 0}>{Math.abs(kp.d)}%</Trend>
                  vs {n} hari sebelumnya
                </>
              ) : (
                "Belum ada pembanding"
              )}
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
            {rows.length === 0 && <li className="text-[13.5px] text-[var(--hd-faint)]">Belum ada penjualan pada rentang ini.</li>}
          </ol>
        </motion.article>

        <HistoryCard sales={store.sales} days={n} onFix={onFix} onReceipt={onReceipt} />
      </div>
    </>
  );
}

const fmtStamp = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const HISTORY_PAGE = 10;

/** Riwayat belanja: setiap transaksi kasir, dibedakan dengan kode waktunya. */
function HistoryCard({ sales, days, onFix, onReceipt }: { sales: Sale[]; days: number; onFix: (id: string) => void; onReceipt?: (id: string) => void }) {
  const uid = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(HISTORY_PAGE);
  const from = startOfDay(new Date()).getTime() - (days - 1) * DAY;
  const needle = q.trim().toLowerCase();
  const inRange = sales.filter((s) => s.at.getTime() >= from);
  const shown = inRange
    .filter((s) => !needle || s.code.includes(needle) || s.lines.some((l) => l.name.toLowerCase().includes(needle)) || !!s.debt?.name.toLowerCase().includes(needle))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const sum = shown.filter(isLive).reduce((a, s) => a + s.total, 0);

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
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className={`font-mono text-[15px] font-extrabold tracking-[0.03em] ${s.voidedAt ? "text-[var(--hd-faint)] line-through" : ""}`}>{s.code}</span>
                  {s.voidedAt ? <Pill tone="rose">Dibatalkan</Pill> : s.returns?.length ? <Pill tone="amber">{`Ada ${fixTag(s).toLowerCase()}`}</Pill> : null}
                </span>
                <span className={`text-right text-[15px] font-extrabold lg:hidden ${s.voidedAt ? "text-[var(--hd-faint)] line-through" : ""}`}>{rp(s.total)}</span>
                <span className="text-[13px] text-muted-foreground lg:text-sm lg:text-foreground">
                  {fmtStamp.format(s.at)} · {fmtClock.format(s.at)}
                </span>
                <span className="col-span-2 truncate text-[13px] text-[var(--hd-faint)] lg:col-span-1 lg:text-sm lg:text-muted-foreground">
                  {s.lines.length ? `${items} item · ${s.lines.map((l) => `${l.name} ×${l.qty}`).join(", ")}` : `Semua diretur · ${(s.returns ?? []).flatMap((r) => r.lines).map((l) => `${l.name} ×${l.qty}`).join(", ")}`}
                </span>
                <span className="hidden items-center gap-1.5 text-sm font-semibold lg:inline-flex">
                  <M.icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
                  {M.label}
                  {s.debt && <span className={`h-2 w-2 rounded-full ${{ good: "bg-[var(--hd-good)]", amber: "bg-[var(--hd-amber)]", rose: "bg-[var(--hd-rose)]" }[debtStatus(s).tone]}`} title={debtStatus(s).label} />}
                </span>
                <span className={`hidden text-right font-extrabold lg:block ${s.voidedAt ? "text-[var(--hd-faint)] line-through" : ""}`}>{rp(s.total)}</span>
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
                          {M.label}
                          {s.debt && (
                            <>
                              {" "}
                              <b className="text-foreground">{s.debt.name}</b> ({s.debt.paidAt ? `Lunas ${fmtDay.format(s.debt.paidAt)}` : s.voidedAt ? "Batal" : debtStatus(s).label})
                            </>
                          )}{" "}
                          · laba kotor <b className="text-[var(--hd-good)]">{rp(laba)}</b>
                        </span>
                        <span>
                          Total <b className="text-foreground">{rp(s.total)}</b>
                        </span>
                      </p>
                      {!!s.debt?.payments?.length && (
                        <p className="mt-2 rounded-lg bg-[var(--hd-good-bg)] px-2.5 py-2 text-[13px] text-muted-foreground">
                          <b className="text-[var(--hd-good)]">Cicilan:</b> {s.debt.payments.map((p) => `${fmtDay.format(p.at)} ${rp(p.amount)}`).join(" · ")}
                        </p>
                      )}
                      {s.returns?.map((r, k) => (
                        <p key={k} className="mt-2 rounded-lg bg-[var(--hd-amber-bg)] px-2.5 py-2 text-[13px] text-muted-foreground">
                          {isSwap(r) ? (
                            <>
                              <b className="text-[var(--hd-amber)]">
                                {r.lines.length ? "Tukar" : "Tambah barang"} {fmtStamp.format(r.at)}, {fmtClock.format(r.at)}:
                              </b>{" "}
                              {r.lines.length ? `${itemsText(r.lines)} → ` : ""}
                              {itemsText(r.added ?? [])} ·{" "}
                              <b className="text-foreground">{swapDiff(r) === 0 ? "tanpa selisih" : `${swapDiff(r) > 0 ? "+" : "−"}${rp(Math.abs(swapDiff(r)))}`}</b>
                            </>
                          ) : (
                            <>
                              <b className="text-[var(--hd-amber)]">
                                Retur {fmtStamp.format(r.at)}, {fmtClock.format(r.at)}:
                              </b>{" "}
                              {itemsText(r.lines)} · <b className="text-foreground">−{rp(r.amount)}</b>
                            </>
                          )}
                          {r.reason ? ` · ${r.reason}` : ""}
                          {r.lines.length ? ` · ${r.restock ? "stok dikembalikan" : "tidak masuk stok"}` : ""}
                        </p>
                      ))}
                      {s.voidedAt && (
                        <p className="mt-2 rounded-lg bg-[var(--hd-rose-bg)] px-2.5 py-2 text-[13px] text-muted-foreground">
                          <b className="text-[var(--hd-rose)]">Dibatalkan {fmtStamp.format(s.voidedAt)}, {fmtClock.format(s.voidedAt)}</b>
                          {s.voidReason ? ` · ${s.voidReason}` : ""}. Tidak dihitung di omzet dan laba.
                        </p>
                      )}
                      {(!s.voidedAt || onReceipt) && (
                        <div className="mt-2.5 flex flex-wrap justify-end gap-2">
                          {onReceipt && (
                            <button type="button" onClick={() => onReceipt(s.id)} className={`${BTN_GHOST} h-9 rounded-[9px] px-3 text-[13px]`}>
                              <Printer className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                              Struk
                            </button>
                          )}
                          {!s.voidedAt && (
                            <button type="button" onClick={() => onFix(s.id)} className={`${BTN_GHOST} h-9 rounded-[9px] px-3 text-[13px]`}>
                              <Undo2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                              Tukar / retur / batal
                            </button>
                          )}
                        </div>
                      )}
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

function ExpenseDialog({
  open,
  expense,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  /** null: catat pengeluaran baru. */
  expense: Expense | null;
  onClose: () => void;
  onSave: (e: { label: string; amount: number; cat: ExpCat }) => void;
  onDelete: () => void;
}) {
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => {
    if (open) setConfirmDel(false);
  }, [open]);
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
            <form key={expense?.id ?? "new"} onSubmit={submit} className="grid gap-3.5 p-6">
              <h2 id={`${uid}-t`} className="text-xl font-extrabold tracking-[-0.035em]">
                {expense ? "Ubah pengeluaran" : "Catat pengeluaran"}
              </h2>
              <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                Keterangan
                <input ref={firstRef} name="label" required maxLength={50} defaultValue={expense?.label} placeholder="mis. Token listrik" className="hd-field" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Jumlah (Rp)
                  <input name="amount" type="number" min={1} step={1} required defaultValue={expense?.amount} inputMode="numeric" placeholder="0" className="hd-field hd-num" />
                </label>
                <label className="grid gap-1.5 text-[13px] font-bold text-muted-foreground">
                  Kategori
                  <select name="cat" defaultValue={expense?.cat ?? "operasional"} className="hd-field">
                    {EXP_CATS.map((c) => (
                      <option key={c.v} value={c.v}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-[12.5px] text-[var(--hd-faint)]">{expense ? `Tanggalnya tetap ${fmtDay.format(expense.at)}. Laba bersih dihitung ulang otomatis.` : "Dicatat dengan tanggal hari ini dan langsung mengurangi laba bersih."}</p>
              <div className="mt-1.5 flex justify-end gap-2.5">
                {expense && (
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
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ================================================================ STRUK */

/** Info toko di kepala & kaki struk. Ikut tersimpan di file data toko. */
interface ShopInfo {
  name: string;
  address: string;
  phone: string;
  /** Pesan di bagian bawah struk. */
  footer: string;
}
type Paper = "58" | "80";
/** Pengaturan struk per perangkat, karena tiap perangkat bisa memakai printer yang berbeda. */
interface ReceiptPrefs {
  /** Lebar kertas printer thermal, dalam mm. */
  paper: Paper;
  /** Buka struk otomatis setelah bayar. */
  auto: boolean;
}
const RECEIPT_KEY = "smartstore.receipt";
const DEFAULT_FOOTER = "Terima kasih, selamat belanja kembali";
const shopDefault = (name: string): ShopInfo => ({ name, address: "", phone: "", footer: DEFAULT_FOOTER });
/** Info toko dari file/penyimpanan. Isian yang tidak ada atau bukan teks diisi bawaan, karena struk tidak boleh membuat file ditolak. */
function shopOf(v: unknown): ShopInfo {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const txt = (x: unknown, max: number, def: string) => (typeof x === "string" ? x.slice(0, max) : def);
  const d = shopDefault("Smart Store");
  return { name: txt(o.name, 40, d.name), address: txt(o.address, 90, d.address), phone: txt(o.phone, 30, d.phone), footer: txt(o.footer, 90, d.footer) };
}
function savedReceiptPrefs(): ReceiptPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(RECEIPT_KEY) ?? "{}") as { paper?: unknown; auto?: unknown } | null;
    return { paper: v?.paper === "80" ? "80" : "58", auto: v?.auto !== false };
  } catch {
    return { paper: "58", auto: true };
  }
}

const NUM0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const num0 = (v: number) => NUM0.format(Math.round(v));
/** Rupiah tanpa spasi khusus (nbsp), supaya lebar baris struk tetap pas. */
const rpTxt = (v: number) => rp(v).replace(/\s/g, " ");
const fmtRcpt = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Karakter per baris: 32 untuk kertas 58 mm, 48 untuk 80 mm. */
const receiptCols = (paper: Paper) => (paper === "80" ? 48 : 32);

/** Pecah teks per kata supaya muat `w` karakter per baris. */
function wrapText(text: string, w: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (let word of para.trim().split(/\s+/).filter(Boolean)) {
      while (word.length > w) {
        if (line) out.push(line);
        line = "";
        out.push(word.slice(0, w));
        word = word.slice(w);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= w) line += ` ${word}`;
      else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}
const centerText = (s: string, w: number) => " ".repeat(Math.max(0, Math.floor((w - s.length) / 2))) + s;
/** Teks kiri dan kanan dalam satu baris; kalau tidak muat, yang kanan turun ke baris sendiri. */
const lrText = (l: string, r: string, w: number): string[] =>
  l.length + r.length + 1 <= w ? [l + " ".repeat(w - l.length - r.length) + r] : [...wrapText(l, w), " ".repeat(Math.max(0, w - r.length)) + r];

/** Isi struk sebagai baris teks lebar tetap: dipakai untuk cetak, pratinjau, dan WhatsApp. */
function receiptLines(s: Sale, shop: ShopInfo, w: number): string[] {
  const out: string[] = [];
  const hr = "-".repeat(w);
  const mid = (t: string) => wrapText(t, w).map((l) => centerText(l, w));
  out.push(...mid((shop.name.trim() || "Toko").toUpperCase()));
  if (shop.address.trim()) out.push(...mid(shop.address));
  if (shop.phone.trim()) out.push(...mid(shop.phone));
  out.push(hr);
  if (s.voidedAt) out.push(centerText("*** DIBATALKAN ***", w));
  out.push(...lrText("No", s.code, w), ...lrText("Waktu", fmtRcpt.format(s.at), w));
  if (s.debt) out.push(...lrText("Pembeli", s.debt.name, w));
  out.push(hr);
  for (const l of s.lines) out.push(...wrapText(l.name, w), ...lrText(`  ${l.qty} x ${num0(l.price)}`, num0(l.qty * l.price), w));
  if (!s.lines.length) out.push("(semua barang diretur)");
  out.push(hr);
  const items = s.lines.reduce((a, l) => a + l.qty, 0);
  out.push(...lrText(`TOTAL (${items} item)`, rpTxt(s.total), w));
  const M = METHODS.find((m) => m.v === s.method)!;
  /* uang diterima & kembalian hanya cocok dengan transaksi aslinya, jadi tidak ditampilkan kalau sudah ada retur/tukar */
  if (s.method === "tunai" && s.cash !== undefined && !s.returns?.length && !s.voidedAt) {
    out.push(...lrText("Tunai", rpTxt(s.cash), w), ...lrText("Kembali", rpTxt(Math.max(0, s.cash - s.total)), w));
  } else {
    out.push(...lrText("Bayar", M.label, w));
  }
  if (s.debt?.payments?.length && !s.voidedAt) {
    for (const p of s.debt.payments) out.push(...lrText(`Cicilan ${fmtRcpt.format(p.at).split(",")[0]}`, `-${num0(p.amount)}`, w));
    if (!s.debt.paidAt) out.push(...lrText("Sisa hutang", rpTxt(debtLeft(s)), w));
  }
  if (s.debt && !s.voidedAt) out.push(...lrText("Status", s.debt.paidAt ? `Lunas ${fmtRcpt.format(s.debt.paidAt).split(",")[0]}` : installed(s.debt) ? "Belum lunas" : "Belum bayar", w));
  if (s.returns?.length) {
    out.push(hr, "Perubahan:");
    for (const r of s.returns) {
      out.push(`${isSwap(r) ? (r.lines.length ? "Tukar" : "Tambah") : "Retur"} ${fmtRcpt.format(r.at)}`);
      for (const l of r.lines) out.push(...lrText(`  - ${l.name} x${l.qty}`, `-${num0(l.qty * l.price)}`, w));
      for (const l of r.added ?? []) out.push(...lrText(`  + ${l.name} x${l.qty}`, `+${num0(l.qty * l.price)}`, w));
    }
  }
  if (s.voidedAt) out.push(hr, ...wrapText(`Dibatalkan ${fmtRcpt.format(s.voidedAt)}${s.voidReason ? `: ${s.voidReason}` : ""}`, w));
  if (shop.footer.trim()) out.push(hr, ...mid(shop.footer));
  return out;
}

/** Nomor HP pertama di catatan (mis. catatan hutang). */
const phoneIn = (t?: string) => t?.match(/(?:\+?62|0)\s?8[\d\s-]{7,14}\d/)?.[0].trim() ?? "";
/** 0812-3456-7890 / +62 812… / 812… → 628123456789. Kosong kalau bukan nomor HP yang masuk akal. */
function waNumber(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return /^62\d{8,13}$/.test(d) ? d : "";
}

/** Struk untuk dicetak: hanya tampil saat print, ukuran halaman mengikuti lebar kertas dan panjang struk. */
function ReceiptPrint({ lines, paper }: { lines: string[]; paper: Paper }) {
  const width = Number(paper);
  /* area cetak printer thermal: ±48 mm (kertas 58) dan ±72 mm (kertas 80) */
  const pad = paper === "80" ? 4 : 5;
  /* huruf monospace ±0,6 em per karakter → 2,5 mm muat 32 / 48 karakter */
  const height = Math.ceil(lines.length * 2.5 * 1.3 + 14);
  return createPortal(
    <div className="ss-print" aria-hidden="true">
      <style>{`@media screen{.ss-print{display:none!important}}
@media print{@page{size:${width}mm ${height}mm;margin:0}html,body{background:#fff!important;margin:0!important}body>*:not(.ss-print){display:none!important}
.ss-print{display:block!important;width:${width}mm;padding:4mm ${pad}mm 6mm;box-sizing:border-box}
.ss-print pre{margin:0;font:700 2.5mm/1.3 ui-monospace,Menlo,Consolas,"Courier New",monospace;color:#000;white-space:pre}}`}</style>
      <pre>{lines.join("\n")}</pre>
    </div>,
    document.body,
  );
}

function ReceiptDialog({
  sale,
  shop,
  prefs,
  onClose,
  onSettings,
  toast,
}: {
  sale: Sale | null;
  shop: ShopInfo;
  prefs: ReceiptPrefs;
  onClose: () => void;
  /** Buka Settings untuk mengisi info toko. */
  onSettings?: () => void;
  toast: (msg: string) => void;
}) {
  const uid = useId();
  const printRef = useRef<HTMLButtonElement>(null);
  const [phone, setPhone] = useState("");
  const saleId = sale?.id;
  const debtNote = sale?.debt?.note;
  useEffect(() => {
    if (saleId) setPhone(phoneIn(debtNote));
  }, [saleId, debtNote]);
  /* setelah struk ditutup, fokus kembali ke tempat semula (mis. kolom cari cepat) */
  useEffect(() => {
    if (!saleId) return;
    const prev = document.activeElement as HTMLElement | null;
    return () => {
      setTimeout(() => {
        if (prev?.isConnected) prev.focus();
      }, 0);
    };
  }, [saleId]);

  const lines = sale ? receiptLines(sale, shop, receiptCols(prefs.paper)) : [];
  const text = lines.join("\n");
  const wa = waNumber(phone);
  const phoneBad = phone.trim() !== "" && !wa;
  const sendWa = () => {
    if (phoneBad) return;
    /* ``` membuat WhatsApp memakai huruf monospace, jadi kolomnya tetap rapi */
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(`\`\`\`\n${text}\n\`\`\``)}`, "_blank", "noopener");
  };
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => toast("Teks struk disalin"),
      () => toast("Gagal menyalin teks struk"),
    ) ?? toast("Browser tidak mengizinkan menyalin");
  const bare = !shop.address.trim() && !shop.phone.trim();

  return (
    <Modal open={!!sale} onClose={onClose} title="Struk transaksi" focusRef={printRef}>
      {sale && (
        <>
          <div className="hd-scroll max-h-[min(44vh,420px)] overflow-auto rounded-xl bg-muted p-3">
            <pre
              aria-label={`Pratinjau struk ${sale.code}`}
              className="mx-auto w-max rounded-md bg-white px-4 py-3.5 font-mono text-[12px] font-semibold leading-[1.35] text-[#111] shadow-[0_6px_18px_-10px_rgb(0_0_0/.45)]"
            >
              {text}
            </pre>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor={`${uid}-wa`} className="text-[13px] font-bold text-muted-foreground">
              No. WhatsApp pembeli <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
            </label>
            <div className="flex gap-2">
              <input
                id={`${uid}-wa`}
                type="tel"
                inputMode="tel"
                placeholder="0812 3456 7890"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    sendWa();
                  }
                }}
                autoComplete="off"
                maxLength={20}
                aria-invalid={phoneBad}
                aria-describedby={`${uid}-wa-hint`}
                className="hd-field min-w-0 flex-1"
              />
              <button type="button" onClick={sendWa} aria-disabled={phoneBad} className={`${BTN_GHOST} ${phoneBad ? "cursor-not-allowed opacity-60" : ""}`}>
                <Send className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                Kirim WA
              </button>
            </div>
            <p id={`${uid}-wa-hint`} className={`text-[12.5px] ${phoneBad ? "font-semibold text-[var(--hd-rose)]" : "text-muted-foreground"}`}>
              {phoneBad ? "Nomor belum benar. Contoh: 0812 3456 7890." : "Kosongkan nomor untuk memilih kontak sendiri di WhatsApp."}
            </p>
          </div>

          {bare && (
            <p className="rounded-xl bg-[var(--hd-soft)] px-3 py-2.5 text-[13px] text-muted-foreground">
              Alamat dan no. HP toko belum diisi.{" "}
              {onSettings ? (
                <button type="button" className={LINK_BTN} onClick={onSettings}>
                  Isi di Settings → Struk
                </button>
              ) : (
                "Isi di Settings → Struk."
              )}
            </p>
          )}

          <div className="mt-1 flex flex-wrap justify-end gap-2.5">
            <button type="button" onClick={copy} className={`${BTN_GHOST} sm:mr-auto`}>
              <Copy className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
              Salin teks
            </button>
            <button type="button" onClick={onClose} className={BTN_GHOST}>
              Tutup
            </button>
            <button ref={printRef} type="button" onClick={() => window.print()} className={BTN_PRIMARY}>
              <Printer className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
              Cetak ({prefs.paper} mm)
            </button>
          </div>
          <ReceiptPrint lines={lines} paper={prefs.paper} />
        </>
      )}
    </Modal>
  );
}

/* ============================================================ FILE DATA */

/** Semua data toko yang ikut disimpan ke file (warna & mode tampilan tetap milik perangkat). */
interface Snapshot {
  products: Product[];
  sales: Sale[];
  history: DayStat[];
  expenses: Expense[];
  alerts: StockAlerts;
  /** Target omzet bulanan, dalam juta Rupiah. */
  goal: number;
  /** Info toko untuk struk. */
  shop: ShopInfo;
}

const BACKUP_APP = "smart-store";
const BACKUP_VERSION = 1;
const GOAL_MIN = 5;
const GOAL_MAX = 100;

const packBackup = (data: Snapshot, at: Date, indent?: number) => JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, savedAt: at.toISOString(), data }, null, indent);

function downloadBackup(data: Snapshot): string {
  const now = new Date();
  const name = `smart-store-${isoDate(now)}-${two(now.getHours())}${two(now.getMinutes())}.json`;
  const url = URL.createObjectURL(new Blob([packBackup(data, now, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

/** Baca file simpanan. Setiap isian diperiksa; satu saja rusak, seluruh file ditolak supaya data toko tidak setengah jadi. */
function parseBackup(text: string): { savedAt: Date; data: Snapshot } {
  type Obj = Record<string, unknown>;
  const bad = (what: string): never => {
    throw new Error(`File rusak: ${what} tidak terbaca.`);
  };
  const obj = (v: unknown, what: string): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : bad(what));
  const list = (v: unknown, what: string): Obj[] => (Array.isArray(v) ? v.map((x) => obj(x, what)) : bad(what));
  const str = (v: unknown, what: string): string => (typeof v === "string" && v.trim() ? v : bad(what));
  const num = (v: unknown, what: string): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : bad(what));
  const bool = (v: unknown, what: string): boolean => (typeof v === "boolean" ? v : bad(what));
  const date = (v: unknown, what: string): Date => {
    const d = new Date(str(v, what));
    return d.getFullYear() >= 2000 ? d : bad(what);
  };
  const oneOf = <T extends string>(v: unknown, all: readonly T[], what: string): T => all.find((x) => x === v) ?? bad(what);
  const nums = <T extends string>(v: unknown, keys: readonly T[], what: string) => {
    const o = obj(v, what);
    return Object.fromEntries(keys.map((k) => [k, num(o[k], what)])) as Record<T, number>;
  };
  const uniq = <T extends { id: string }>(rows: T[], what: string): T[] => (new Set(rows.map((r) => r.id)).size === rows.length ? rows : bad(what));
  /** Kode barang harus unik; barang tanpa kode diberi kode toko baru. */
  const withCodes = (rows: Product[]): Product[] => {
    const coded = rows.filter((r) => r.code);
    if (new Set(coded.map((r) => r.code)).size !== coded.length) bad("kode barang (ada yang dobel)");
    const taken = [...coded];
    return rows.map((r) => {
      if (r.code) return r;
      const next = { ...r, code: newCode(taken) };
      taken.push(next);
      return next;
    });
  };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("File ini bukan file simpanan Smart Store.");
  }
  const root = raw as Obj | null;
  if (!root || typeof root !== "object" || root.app !== BACKUP_APP) throw new Error("File ini bukan file simpanan Smart Store.");
  if (root.version !== BACKUP_VERSION) throw new Error("File dibuat oleh versi Smart Store yang berbeda.");

  const d = obj(root.data, "data toko");
  const cats = Object.keys(CAT_COLOR) as Cat[];
  const methods = METHODS.map((m) => m.v);
  /** Ringkasan per metode. File lama belum punya "hutang": dianggap 0. */
  const methodNums = (v: unknown, what: string) => {
    const o = obj(v, what);
    return nums({ hutang: 0, ...o }, methods, what);
  };
  const debtOf = (v: unknown): Debt | undefined => {
    if (v === undefined || v === null) return undefined;
    const o = obj(v, "data hutang");
    return {
      name: str(o.name, "nama penghutang"),
      ...(typeof o.note === "string" && o.note.trim() ? { note: o.note } : {}),
      ...(o.paidAt !== undefined && o.paidAt !== null ? { paidAt: date(o.paidAt, "tanggal lunas") } : {}),
      /* cicilan: file sebelum 26 Des 2026 belum punya */
      ...(Array.isArray(o.payments) && o.payments.length ? { payments: list(o.payments, "data cicilan").map((p) => ({ at: date(p.at, "tanggal cicilan"), amount: num(p.amount, "jumlah cicilan") })) } : {}),
    };
  };
  const saleLines = (v: unknown): SaleLine[] =>
    list(v, "isi transaksi").map((l) => ({
      pid: str(l.pid, "isi transaksi"),
      name: str(l.name, "isi transaksi"),
      qty: num(l.qty, "isi transaksi"),
      price: num(l.price, "isi transaksi"),
      cost: num(l.cost, "isi transaksi"),
      /* transaksi lama belum menyimpan kategori */
      ...(l.cat === undefined ? {} : { cat: oneOf(l.cat, cats, "kategori transaksi") }),
    }));
  const al = obj(d.alerts, "pengaturan stok");
  return {
    savedAt: date(root.savedAt, "tanggal simpan"),
    data: {
      products: withCodes(uniq(
        list(d.products, "daftar barang").map((p) => ({
          id: str(p.id, "barang"),
          /* file lama belum punya kode: diisi otomatis di bawah */
          code: typeof p.code === "string" ? normCode(p.code) : "",
          name: str(p.name, "nama barang"),
          unit: str(p.unit, "satuan barang"),
          cat: oneOf(p.cat, cats, "kategori barang"),
          price: num(p.price, "harga jual"),
          cost: num(p.cost, "harga modal"),
          stock: num(p.stock, "stok"),
          min: num(p.min, "stok minimum"),
        })),
        "daftar barang",
      )),
      sales: uniq(
        list(d.sales, "transaksi").map((s) => {
          const lines = saleLines(s.lines);
          const method = oneOf(s.method, methods, "metode bayar");
          const debt = debtOf(s.debt);
          if (method === "hutang" && !debt) bad("nama penghutang");
          /* batal & retur: file lama belum punya, jadi boleh kosong */
          const returns =
            s.returns === undefined
              ? undefined
              : list(s.returns, "data retur").map((r) => {
                  const rl = r.lines === undefined ? [] : saleLines(r.lines);
                  /* tukar barang: file sebelum 13 Des 2026 belum punya `added` */
                  const added = r.added === undefined ? [] : saleLines(r.added);
                  if (!rl.length && !added.length) bad("data retur");
                  return {
                    at: date(r.at, "tanggal retur"),
                    lines: rl,
                    amount: totalOf(rl),
                    ...(added.length ? { added } : {}),
                    restock: bool(r.restock, "data retur"),
                    ...(typeof r.reason === "string" && r.reason.trim() ? { reason: r.reason } : {}),
                  };
                });
          return {
            id: str(s.id, "transaksi"),
            no: num(s.no, "transaksi"),
            code: str(s.code, "kode transaksi"),
            at: date(s.at, "waktu transaksi"),
            lines,
            total: totalOf(lines),
            method,
            ...(method === "tunai" && typeof s.cash === "number" && Number.isFinite(s.cash) && s.cash >= 0 ? { cash: s.cash } : {}),
            ...(method === "hutang" && debt ? { debt: s.voidedAt ? debt : settleDebt(debt, totalOf(lines), debt.payments?.at(-1)?.at ?? new Date()) } : {}),
            ...(s.voidedAt === undefined || s.voidedAt === null ? {} : { voidedAt: date(s.voidedAt, "tanggal batal") }),
            ...(typeof s.voidReason === "string" && s.voidReason.trim() ? { voidReason: s.voidReason } : {}),
            ...(returns?.length ? { returns } : {}),
          };
        }),
        "transaksi",
      ),
      history: list(d.history, "riwayat harian").map((h) => {
        const units = obj(h.units, "riwayat harian");
        return {
          date: date(h.date, "riwayat harian"),
          omzet: num(h.omzet, "riwayat harian"),
          /* laba boleh minus: barang bisa dijual di bawah modal */
          laba: typeof h.laba === "number" && Number.isFinite(h.laba) ? h.laba : bad("riwayat harian"),
          trx: num(h.trx, "riwayat harian"),
          items: num(h.items, "riwayat harian"),
          units: nums(units, Object.keys(units), "riwayat harian"),
          method: methodNums(h.method, "riwayat harian"),
          cat: nums(h.cat, cats, "riwayat harian"),
        };
      }),
      expenses: uniq(
        list(d.expenses, "pengeluaran").map((e) => ({
          id: str(e.id, "pengeluaran"),
          label: str(e.label, "pengeluaran"),
          amount: num(e.amount, "pengeluaran"),
          cat: oneOf(
            e.cat,
            EXP_CATS.map((x) => x.v),
            "kategori pengeluaran",
          ),
          at: date(e.at, "tanggal pengeluaran"),
        })),
        "pengeluaran",
      ),
      alerts: { low: bool(al.low, "pengaturan stok"), out: bool(al.out, "pengaturan stok"), onSale: bool(al.onSale, "pengaturan stok"), defaultMin: num(al.defaultMin, "pengaturan stok") },
      goal: Math.min(GOAL_MAX, Math.max(GOAL_MIN, num(d.goal, "target omzet"))),
      /* info toko: file sebelum fitur struk belum punya */
      shop: shopOf(d.shop),
    },
  };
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

/** Pilihan warna tema, masing-masing satu ramp lengkap. Toska adalah bawaan. */
const ACCENTS: Record<PresetId, { label: string; ramp: Ramp }> = {
  petrol: { label: "Toska", ramp: { a950: "#0a3338", a800: "#0d4f57", a700: "#12707a", a600: "#198591", a400: "#55b4bc", a100: "#dff1f1" } },
  green: { label: "Hijau", ramp: { a950: "#0b3320", a800: "#12532f", a700: "#1c7a45", a600: "#268f54", a400: "#62bd8a", a100: "#e0f3e7" } },
  indigo: { label: "Biru", ramp: { a950: "#1d2166", a800: "#2b3196", a700: "#3f47c4", a600: "#5058d6", a400: "#8c92ec", a100: "#e8e9fb" } },
  violet: { label: "Ungu", ramp: { a950: "#34185c", a800: "#54278f", a700: "#7a3cc0", a600: "#8c50d1", a400: "#ba93ea", a100: "#f2e9fb" } },
  berry: { label: "Pink", ramp: { a950: "#4a1230", a800: "#74204b", a700: "#a8336b", a600: "#bd4580", a400: "#e08bb3", a100: "#fbe8f1" } },
  red: { label: "Merah", ramp: { a950: "#4a1414", a800: "#7a2020", a700: "#b23333", a600: "#c74545", a400: "#e98d8d", a100: "#fce9e8" } },
  ochre: { label: "Oranye", ramp: { a950: "#3f2504", a800: "#6b3f07", a700: "#9a5b0b", a600: "#b06c12", a400: "#e0a24e", a100: "#fbf0df" } },
  slate: { label: "Abu", ramp: { a950: "#1e2a35", a800: "#33434f", a700: "#4c6070", a600: "#5d7284", a400: "#9aadbc", a100: "#e8edf1" } },
};
const PRESET_IDS = Object.keys(ACCENTS) as PresetId[];
const accentIdOf = (hex: string): AccentId => PRESET_IDS.find((k) => ACCENTS[k].ramp.a700.toLowerCase() === hex.trim().toLowerCase()) ?? "custom";

type Period = "bulan" | "tahun";
const fmtMonthShort = new Intl.DateTimeFormat("id-ID", { month: "short" });
const fmtMonthLong = new Intl.DateTimeFormat("id-ID", { month: "long" });
const fmtFull = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" });

/** Ringkasan satu bulan atau satu tahun; panah berpindah ke periode sebelumnya. */
function StatsCard({ uid, store }: { uid: string; store: StoreData }) {
  const [period, setPeriod] = useState<Period>("bulan");
  const [back, setBack] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const barRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const days = useDays(store);
  const monthly = period === "bulan";

  const now = new Date();
  const startAt = (b: number) => (monthly ? new Date(now.getFullYear(), now.getMonth() - b, 1) : new Date(now.getFullYear() - b, 0, 1));
  const start = startAt(back);
  const end = startAt(back - 1);
  /* [dari, sampai): hari pertama ikut, hari terakhir tidak */
  const between = (a: Date, b: Date) => sumRange(days, dayIndex(b) + 1, dayIndex(a));
  const cur = between(start, end);
  const spent = store.expenses.filter((e) => e.at >= start && e.at < end).reduce((a, e) => a + e.amount, 0);
  const net = cur.laba - spent;

  /* catatan tertua menentukan sejauh mana panah bisa mundur */
  let oldest = startOfDay(now);
  for (const d of days) if (d.trx > 0 && d.date < oldest) oldest = d.date;
  for (const e of store.expenses) if (e.at < oldest) oldest = startOfDay(e.at);
  const maxBack = monthly ? (now.getFullYear() - oldest.getFullYear()) * 12 + now.getMonth() - oldest.getMonth() : now.getFullYear() - oldest.getFullYear();

  /* pembanding hanya tampil kalau periode sebelumnya tercatat penuh */
  const prevStart = startAt(back + 1);
  const prevEnd = new Date(prevStart);
  if (back === 0) prevEnd.setDate(prevEnd.getDate() + dayIndex(start) + 1);
  const prev = between(prevStart, back === 0 && prevEnd < start ? prevEnd : start);
  const growth = prevStart >= oldest && prev.omzet > 0 ? pct(cur.omzet, prev.omzet) : null;

  const bars = monthly
    ? Array.from({ length: new Date(end.getTime() - 1).getDate() }, (_, i) => {
        const at = new Date(start.getFullYear(), start.getMonth(), i + 1);
        return { at, v: days[dayIndex(at)]?.omzet ?? 0, name: `${fmtWeekdayLong.format(at)}, ${fmtDay.format(at)}`, tick: i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : "" };
      })
    : Array.from({ length: 12 }, (_, i) => {
        const at = new Date(start.getFullYear(), i, 1);
        return { at, v: between(at, new Date(start.getFullYear(), i + 1, 1)).omzet, name: fmtMonth.format(at), tick: fmtMonthShort.format(at) };
      });
  const max = Math.max(...bars.map((b) => b.v), 1);
  const top = bars.reduce((a, b) => (b.v > a.v ? b : a));
  const nowBar = back === 0 ? (monthly ? now.getDate() - 1 : now.getMonth()) : -1;
  const sel = pick !== null && pick < bars.length ? pick : bars.indexOf(top);
  const best = store.products
    .map((p) => ({ p, q: cur.units[p.id] ?? 0 }))
    .filter((x) => x.q > 0)
    .sort((a, b) => b.q * b.p.price - a.q * a.p.price)[0];

  const count = (v: number) => Math.round(v).toLocaleString("id-ID");
  const rows: { k: string; v: string; tone?: string }[] = [
    { k: "Laba kotor", v: rp(cur.laba) },
    { k: "Pengeluaran", v: rp(spent) },
    { k: "Laba bersih", v: rp(net), tone: net < 0 ? "text-[var(--hd-rose)]" : "text-[var(--hd-good)]" },
    { k: "Transaksi", v: count(cur.trx) },
    { k: "Item terjual", v: count(cur.items) },
    { k: "Rata-rata belanja", v: rp(cur.trx ? cur.omzet / cur.trx : 0) },
  ];
  /* periode ini baru tercatat sebagian */
  const partial = start < oldest && (cur.trx > 0 || spent > 0);
  const label = monthly ? fmtMonth.format(start) : String(start.getFullYear());
  const move = (b: number) => {
    setBack(b);
    setPick(null);
  };
  const onBarKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = Math.min(bars.length - 1, Math.max(0, sel + step));
    setPick(next);
    barRefs.current[next]?.focus();
  };

  return (
    <motion.article {...land(0)} className="hd-card md:col-span-2" aria-labelledby={`${uid}-h-stat`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${uid}-h-stat`} className={CARD_TITLE}>
          Ringkasan {period}
        </h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <Seg
            id={`${uid}-period`}
            label="Periode ringkasan"
            value={period}
            onChange={(p) => {
              setPeriod(p);
              move(0);
            }}
            options={[
              { v: "bulan", label: "Bulan" },
              { v: "tahun", label: "Tahun" },
            ]}
          />
          <div className="flex items-center">
            <button type="button" className={`${ICON_BTN} disabled:pointer-events-none disabled:opacity-35`} disabled={back >= maxBack} onClick={() => move(back + 1)} aria-label={monthly ? "Bulan sebelumnya" : "Tahun sebelumnya"}>
              <ChevronLeft className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
            </button>
            <span className="min-w-[124px] text-center text-sm font-bold" aria-live="polite">
              {label}
            </span>
            <button type="button" className={`${ICON_BTN} disabled:pointer-events-none disabled:opacity-35`} disabled={back === 0} onClick={() => move(back - 1)} aria-label={monthly ? "Bulan berikutnya" : "Tahun berikutnya"}>
              <ChevronRight className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted-foreground">Omzet</p>
          <p className="mt-1 text-[clamp(30px,4vw,42px)] font-extrabold leading-tight tracking-[-0.045em]">{rp(cur.omzet)}</p>
          {growth !== null && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
              <Trend up={growth >= 0}>{Math.abs(growth)}%</Trend>
              {back === 0 ? `vs tanggal yang sama ${period} lalu` : `vs ${period} sebelumnya`}
            </p>
          )}
          <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
            {rows.map((r) => (
              <div key={r.k} className="min-w-0">
                <dt className="text-[13px] font-semibold text-muted-foreground">{r.k}</dt>
                <dd className={`mt-0.5 text-[17px] font-extrabold tracking-[-0.02em] ${r.tone ?? ""}`}>{r.v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-sm font-semibold text-muted-foreground">Omzet per {monthly ? "hari" : "bulan"}</p>
            {cur.omzet > 0 && (
              <p className="text-[13px] text-muted-foreground">
                {bars[sel]!.name}: <b className="font-extrabold text-foreground">{rp(bars[sel]!.v)}</b>
              </p>
            )}
          </div>
          {cur.omzet > 0 ? (
            <ol className={`mt-3 grid h-[190px] ${monthly ? "gap-0.5" : "gap-1.5"}`} style={{ gridTemplateColumns: `repeat(${bars.length},minmax(0,1fr))` }} aria-label={`Omzet ${label} per ${monthly ? "hari" : "bulan"}`} onKeyDown={onBarKey}>
              {bars.map((b, i) => (
                <li key={b.at.getTime()} className="grid min-w-0 grid-rows-[minmax(0,1fr)_18px] gap-1.5">
                  <button
                    ref={(el) => {
                      barRefs.current[i] = el;
                    }}
                    type="button"
                    tabIndex={i === sel ? 0 : -1}
                    aria-pressed={i === sel}
                    aria-label={`${b.name}: ${rp(b.v)}`}
                    onClick={() => setPick(i)}
                    onFocus={() => setPick(i)}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setPick(i)}
                    className="flex min-h-0 items-end justify-center rounded-t-[4px] border-b border-border"
                  >
                    <span
                      className="block w-full max-w-[28px] rounded-t-[4px] transition-opacity"
                      style={{ height: b.v ? `max(2px,${(b.v / max) * 100}%)` : 0, background: "var(--hd-ink-accent)", opacity: i === sel ? 1 : 0.5 }}
                    />
                  </button>
                  <span aria-hidden="true" className={`flex justify-center whitespace-nowrap text-[11px] ${i === nowBar ? "font-extrabold text-foreground" : "font-semibold text-[var(--hd-faint)]"}`}>
                    {b.tick}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 grid min-h-[120px] flex-1 place-items-center rounded-xl bg-muted px-4 text-center text-sm text-muted-foreground">Belum ada penjualan di {label}.</p>
          )}
        </div>
      </div>

      {(best || partial) && (
        <div className="mt-5 flex flex-wrap gap-x-8 gap-y-1.5 border-t border-border pt-4 text-[13.5px] text-muted-foreground">
          {best && (
            <p>
              Produk terlaris:{" "}
              <b className="font-bold text-foreground">
                {best.p.name} ({count(best.q)} {best.p.unit})
              </b>
            </p>
          )}
          {top.v > 0 && (
            <p>
              {monthly ? "Hari" : "Bulan"} terbaik: <b className="font-bold text-foreground">{monthly ? `${fmtWeekdayLong.format(top.at)}, ${fmtDay.format(top.at)}` : fmtMonthLong.format(top.at)}</b>
            </p>
          )}
          {partial && <p>Data tercatat mulai {fmtFull.format(oldest)}.</p>}
        </div>
      )}
    </motion.article>
  );
}

/* ------------------------------------------------------ impor data barang */

type ImportField = "code" | "name" | "cat" | "unit" | "price" | "cost" | "stock" | "min";
/** Nama kolom yang dikenali (huruf kecil, tanpa spasi/tanda baca, tanpa isi kurung seperti "(Rp)"). */
const IMPORT_FIELDS: { f: ImportField; label: string; keys: string[] }[] = [
  { f: "code", label: "Kode", keys: ["kode", "kodebarang", "kodeproduk", "kodeitem", "barcode", "sku", "plu", "code", "itemcode"] },
  { f: "name", label: "Nama barang", keys: ["nama", "namabarang", "namaproduk", "namaitem", "produk", "barang", "item", "name", "product", "productname", "itemname"] },
  { f: "cat", label: "Kategori", keys: ["kategori", "kategoribarang", "category", "jenis", "golongan", "kelompok"] },
  { f: "unit", label: "Satuan", keys: ["satuan", "unit", "uom"] },
  { f: "price", label: "Harga jual", keys: ["hargajual", "harga", "jual", "hargaecer", "hargasatuan", "price", "sellingprice"] },
  { f: "cost", label: "Harga modal", keys: ["hargamodal", "modal", "hargabeli", "beli", "hpp", "hargapokok", "hargadasar", "cost", "costprice"] },
  { f: "stock", label: "Stok", keys: ["stok", "stock", "stokakhir", "jumlahstok", "qty", "jumlah", "persediaan", "sisa", "sisastok", "quantity"] },
  { f: "min", label: "Stok minimum", keys: ["stokminimum", "stokminimal", "stokmin", "minstok", "minimum", "minimal", "min", "batasstok", "reorder", "minstock"] },
];
const headKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]/g, "");

interface ImportHeader {
  /** Indeks baris judul kolom. */
  at: number;
  cols: Partial<Record<ImportField, number>>;
  ignored: string[];
}

/** Baris judul: baris pertama (dari 15 teratas) yang punya kolom nama atau kode, plus minimal satu kolom lain. */
function findHeader(rows: string[][]): ImportHeader | null {
  for (let at = 0; at < Math.min(rows.length, 15); at++) {
    const cols: Partial<Record<ImportField, number>> = {};
    const ignored: string[] = [];
    rows[at].forEach((h, i) => {
      const k = headKey(h);
      if (!k) return;
      const hit = IMPORT_FIELDS.find((x) => x.keys.includes(k) && cols[x.f] === undefined);
      if (hit) cols[hit.f] = i;
      else ignored.push(h);
    });
    if ((cols.name !== undefined || cols.code !== undefined) && Object.keys(cols).length >= 2) return { at, cols, ignored };
  }
  return null;
}

/** "Rp 3.500", "3,500", "17500", "2.5" → angka; kosong → null; tidak terbaca → NaN. */
function parseNum(s: string): number | null {
  let t = s.replace(/rp\.?/gi, "").replace(/\s/g, "");
  if (!t || t === "-") return null;
  if (!/^-?[\d.,]+$/.test(t)) return NaN;
  const dot = t.lastIndexOf(".");
  const comma = t.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    const dec = dot > comma ? "." : ",";
    t = t
      .split(dec === "." ? "," : ".")
      .join("")
      .replace(dec, ".");
  } else if (dot >= 0 || comma >= 0) {
    const parts = t.split(dot >= 0 ? "." : ",");
    /* 3.500 / 1.250.000 = ribuan; 2.5 / 0,75 = desimal */
    const thousands = parts.length > 2 || (parts[parts.length - 1].length === 3 && parts[0].replace("-", "").length <= 3 && Number(parts[0]) !== 0);
    t = thousands ? parts.join("") : parts.join(".");
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const CAT_WORDS: [Cat, string[]][] = [
  ["rumah", ["rumah", "household", "kebersihan", "toilet", "perlengkapan", "mandi", "cuci", "sabun"]],
  ["minuman", ["minum", "drink", "beverage", "kopi", "teh", "susu", "jus"]],
  ["sembako", ["sembako", "pokok", "dapur", "bumbu", "beras", "minyak", "gula", "telur", "grocery"]],
  ["makanan", ["makan", "food", "snack", "camilan", "cemilan", "jajan", "roti", "mie", "kue", "biskuit"]],
];
function parseCat(s: string): Cat | null {
  const k = headKey(s);
  if (!k) return null;
  for (const [c, words] of CAT_WORDS) if (words.some((w) => k.includes(w))) return c;
  return null;
}

type ImportMode = "merge" | "replace";
interface ImportPlan {
  next: Product[];
  added: number;
  updated: number;
  /** Barang yang cocok tapi isinya sama persis. */
  same: number;
  /** Barang lama yang hilang karena mode ganti semua. */
  removed: number;
  skipped: { line: number; reason: string }[];
  /** Barang baru yang kategorinya kosong/tidak dikenali, jadi memakai kategori bawaan. */
  guessedCat: number;
  /** Barang baru tanpa harga modal. */
  noCost: number;
  /** Beberapa barang pertama dari file, untuk dicek sebelum impor. */
  sample: Product[];
}

/**
 * Cocokkan baris file dengan barang yang ada: kode sama dulu, lalu nama sama (huruf besar/kecil diabaikan).
 * Yang cocok diperbarui (kolom kosong tidak mengubah apa pun), sisanya jadi barang baru.
 */
function buildPlan(rows: string[][], h: ImportHeader, products: Product[], mode: ImportMode, defCat: Cat, defaultMin: number): ImportPlan {
  const cell = (r: string[], f: ImportField) => {
    const i = h.cols[f];
    return i === undefined ? "" : (r[i] ?? "").trim();
  };
  const byCode = new Map(products.map((p) => [p.code, p]));
  const byName = new Map<string, Product>();
  for (const p of products) if (!byName.has(p.name.toLowerCase())) byName.set(p.name.toLowerCase(), p);
  const used = new Map<string, number>();
  const codeLine = new Map<string, number>();
  const patches = new Map<string, Product>();
  const order: Product[] = [];
  const skipped: ImportPlan["skipped"] = [];
  let added = 0;
  let guessedCat = 0;
  let noCost = 0;
  const stamp = Date.now();

  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i];
    const line = i + 1;
    if (r.every((c) => !c.trim())) continue;
    const skip = (reason: string) => skipped.push({ line, reason });
    const name = cell(r, "name").replace(/\s+/g, " ").slice(0, 80);
    const rawCode = cell(r, "code");
    const code = normCode(rawCode);
    if (!name && !code) {
      skip("nama dan kode kosong");
      continue;
    }
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(code)) {
      skip(`kode “${rawCode}” terpotong jadi angka oleh Excel; format kolom Kode sebagai Teks`);
      continue;
    }
    if (code.length > 24) {
      skip("kode lebih dari 24 karakter");
      continue;
    }
    if (code && codeLine.has(code)) {
      skip(`kode ${code} dobel dengan baris ${codeLine.get(code)}`);
      continue;
    }
    const match = (code ? byCode.get(code) : undefined) ?? (name ? byName.get(name.toLowerCase()) : undefined);
    const key = match?.id ?? `new:${code || name.toLowerCase()}`;
    if (used.has(key)) {
      skip(`barang yang sama dengan baris ${used.get(key)}`);
      continue;
    }

    const nums: Partial<Record<"price" | "cost" | "stock" | "min", number | null>> = {};
    let bad = "";
    for (const f of ["price", "cost", "stock", "min"] as const) {
      const raw = cell(r, f);
      const n = parseNum(raw);
      if (n !== null && (Number.isNaN(n) || n < 0 || (f === "price" && n === 0))) {
        bad = `${IMPORT_FIELDS.find((x) => x.f === f)!.label.toLowerCase()} “${raw}” tidak terbaca`;
        break;
      }
      nums[f] = n === null ? null : f === "stock" || f === "min" ? Math.floor(n) : Math.round(n);
    }
    if (bad) {
      skip(bad);
      continue;
    }
    if (!match && !name) {
      skip(`kode ${code} belum ada di Stok dan namanya kosong`);
      continue;
    }
    if (!match && !nums.price) {
      skip("harga jual kosong");
      continue;
    }
    used.set(key, line);
    if (code) codeLine.set(code, line);
    const cat = parseCat(cell(r, "cat"));
    const unit = cell(r, "unit").slice(0, 16);

    if (match) {
      const p: Product = {
        ...match,
        ...(name ? { name } : {}),
        ...(code ? { code } : {}),
        ...(cat ? { cat } : {}),
        ...(unit ? { unit } : {}),
        ...(nums.price != null ? { price: nums.price } : {}),
        ...(nums.cost != null ? { cost: nums.cost } : {}),
        ...(nums.stock != null ? { stock: nums.stock } : {}),
        ...(nums.min != null ? { min: nums.min } : {}),
      };
      patches.set(match.id, p);
      order.push(p);
    } else {
      const price = nums.price!;
      if (!cat) guessedCat++;
      if (nums.cost == null) noCost++;
      added++;
      order.push({ id: `p${stamp}-${i}`, code, name, cat: cat ?? defCat, unit: unit || "pcs", price, cost: nums.cost ?? price, stock: nums.stock ?? 0, min: nums.min ?? defaultMin });
    }
  }

  const next = mode === "replace" ? order : [...products.map((p) => patches.get(p.id) ?? p), ...order.filter((p) => !patches.has(p.id))];
  /* barang baru tanpa kode: dibuatkan kode toko yang belum dipakai */
  const taken = new Set(next.map((p) => p.code).filter(Boolean));
  let n = 1;
  for (const p of next) {
    if (p.code) continue;
    while (taken.has(storeCode(n))) n++;
    p.code = storeCode(n);
    taken.add(p.code);
  }
  let updated = 0;
  for (const [id, p] of patches) {
    const old = products.find((x) => x.id === id)!;
    if ((Object.keys(p) as (keyof Product)[]).some((k) => p[k] !== old[k])) updated++;
  }
  return {
    next,
    added,
    updated,
    same: patches.size - updated,
    removed: mode === "replace" ? products.length - patches.size : 0,
    skipped,
    guessedCat,
    noCost,
    sample: order.slice(0, 4),
  };
}

const TSV_HEAD = ["Kode", "Nama barang", "Kategori", "Satuan", "Harga jual", "Harga modal", "Stok", "Stok minimum"];

/** Daftar barang sekarang sebagai TSV: bisa diedit di Excel lalu dimuat lagi. Kosong: diisi dua contoh. */
function downloadProductsTsv(products: Product[]): string {
  const list = products.length ? products : SEED_PRODUCTS.slice(0, 2);
  const clean = (v: string | number) => String(v).replace(/[\t\r\n]+/g, " ");
  const lines = [TSV_HEAD, ...list.map((p) => [p.code, p.name, catLabel(p.cat), p.unit, p.price, p.cost, p.stock, p.min])].map((r) => r.map(clean).join("\t"));
  const name = products.length ? `barang-smart-store-${new Date().toISOString().slice(0, 10)}.tsv` : "template-barang-smart-store.tsv";
  /* BOM: supaya Excel membaca huruf seperti é dengan benar */
  const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n") + "\r\n"], { type: "text/tab-separated-values;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

interface GoodsFile {
  name: string;
  table: Table;
  header: ImportHeader;
}

function ImportProductsDialog({
  file,
  products,
  defaultMin,
  onClose,
  onApply,
}: {
  file: GoodsFile | null;
  products: Product[];
  defaultMin: number;
  onClose: () => void;
  onApply: (next: Product[], msg: string) => void;
}) {
  const uid = useId();
  const [mode, setMode] = useState<ImportMode>("merge");
  const [defCat, setDefCat] = useState<Cat>("sembako");
  const [showSkips, setShowSkips] = useState(false);
  useEffect(() => {
    if (!file) return;
    setMode("merge");
    setShowSkips(false);
  }, [file]);
  const plan = useMemo(() => (file ? buildPlan(file.table.rows, file.header, products, mode, defCat, defaultMin) : null), [file, products, mode, defCat, defaultMin]);
  const dataRows = file ? file.table.rows.slice(file.header.at + 1).filter((r) => r.some((c) => c.trim())).length : 0;
  /* ganti semua: semua barang di file dihitung; tambah & perbarui: hanya yang berubah */
  const count = !plan ? 0 : mode === "replace" ? plan.added + plan.updated + plan.same : plan.added + plan.updated;
  const read = file ? IMPORT_FIELDS.filter((x) => file.header.cols[x.f] !== undefined) : [];
  const tiles = plan
    ? [
        { label: "Barang baru", v: plan.added },
        { label: "Diperbarui", v: plan.updated },
        ...(plan.same ? [{ label: "Sudah sama", v: plan.same }] : []),
        ...(mode === "replace" ? [{ label: "Dihapus", v: plan.removed, warn: plan.removed > 0 }] : []),
        { label: "Dilewati", v: plan.skipped.length, warn: plan.skipped.length > 0 },
      ]
    : [];

  return (
    <Modal open={!!file} onClose={onClose} title="Muat data barang">
      {file && plan && (
        <>
          <p className="text-muted-foreground">
            <b className="break-all font-bold text-foreground">{file.name}</b> ({file.table.source}), {dataRows} baris barang.
          </p>
          <div className="grid gap-1.5">
            <p className="text-[13px] font-bold text-muted-foreground">Kolom terbaca</p>
            <div className="flex flex-wrap gap-1.5">
              {read.map((x) => (
                <span key={x.f} className="rounded-full bg-[var(--hd-soft)] px-2.5 py-1 text-[12.5px] font-bold text-[var(--hd-ink-accent)]">
                  {x.label}
                </span>
              ))}
            </div>
            {file.header.ignored.length > 0 && <p className={CARD_SUB}>Diabaikan: {file.header.ignored.join(", ")}</p>}
          </div>

          <Seg
            id={`${uid}-mode`}
            label="Cara memuat"
            value={mode}
            onChange={setMode}
            options={[
              { v: "merge", label: "Tambah & perbarui" },
              { v: "replace", label: "Ganti semua barang" },
            ]}
          />
          <p className="text-[13px] text-muted-foreground">
            {mode === "merge"
              ? "Barang dengan kode (atau nama) yang sama diperbarui, sisanya ditambahkan. Sel yang kosong tidak mengubah data lama."
              : `Daftar barang di Stok diganti isi file. ${plan.removed} barang yang tidak ada di file dihapus. Riwayat transaksi dan laporan tetap aman.`}
          </p>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(92px,1fr))] gap-2">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl bg-muted px-3 py-2.5">
                <b className={`block text-[22px] font-extrabold tracking-[-0.03em] ${"warn" in t && t.warn ? "text-[var(--hd-rose)]" : ""}`}>{t.v}</b>
                <span className="text-[12px] font-semibold text-muted-foreground">{t.label}</span>
              </div>
            ))}
          </div>

          {plan.sample.length > 0 && (
            <ul className="grid gap-1 text-[13px]">
              {plan.sample.map((p) => (
                <li key={p.id + p.code} className="flex justify-between gap-3 border-b border-border pb-1 last:border-0">
                  <span className="min-w-0 truncate font-semibold">{p.name}</span>
                  <span className="flex-none text-muted-foreground">
                    {rp(p.price)} · stok {p.stock} {p.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {plan.guessedCat > 0 && (
            <label className={FIELD_LABEL}>
              Kategori untuk {plan.guessedCat} barang baru yang kategorinya kosong atau tidak dikenali
              <select value={defCat} onChange={(e) => setDefCat(e.target.value as Cat)} className="hd-field">
                {CATS.filter((c) => c.v !== "all").map((c) => (
                  <option key={c.v} value={c.v}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {plan.noCost > 0 && (
            <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-[13px] font-semibold">
              <TriangleAlert className="mt-0.5 h-4 w-4 flex-none text-[var(--hd-rose)]" strokeWidth={2} aria-hidden="true" />
              {plan.noCost} barang baru tanpa harga modal. Modalnya disamakan dengan harga jual (laba 0) sampai kamu isi di Stok.
            </p>
          )}
          {plan.skipped.length > 0 && (
            <div className="grid gap-1.5">
              <button type="button" onClick={() => setShowSkips((v) => !v)} aria-expanded={showSkips} className="inline-flex items-center gap-1.5 justify-self-start text-[13px] font-bold text-[var(--hd-a700)]">
                {showSkips ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                {showSkips ? "Sembunyikan" : "Lihat"} {plan.skipped.length} baris yang dilewati
              </button>
              {showSkips && (
                <ul className="max-h-40 overflow-y-auto rounded-xl bg-muted p-3 text-[13px]">
                  {plan.skipped.map((s) => (
                    <li key={s.line}>
                      <b className="font-bold">Baris {s.line}:</b> {s.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-1.5 flex flex-wrap justify-end gap-2.5">
            <button type="button" onClick={onClose} className={BTN_GHOST}>
              Batal
            </button>
            <button
              type="button"
              disabled={count === 0}
              onClick={() => {
                const parts = [plan.added && `${plan.added} baru`, plan.updated && `${plan.updated} diperbarui`, plan.removed && `${plan.removed} dihapus`, plan.skipped.length && `${plan.skipped.length} dilewati`].filter(Boolean);
                onApply(plan.next, `Data barang dimuat · ${parts.join(", ") || "tidak ada perubahan"}`);
              }}
              className={`${BTN_PRIMARY} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {mode === "replace" ? `Ganti dengan ${count} barang` : `Muat ${count} barang`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

interface SettingsProps {
  uid: string;
  store: StoreData;
  themePick: ThemePick;
  onTheme: (t: ThemePick) => void;
  accentId: AccentId;
  customAccent: string;
  onAccent: (a: AccentId) => void;
  goal: number;
  onGoal: (k: number) => void;
  /** Browser menolak menyimpan otomatis. */
  saveFailed: boolean;
  onSave: () => void;
  onImport: (data: Snapshot) => void;
  onClear: (withProducts: boolean, keepDebts: boolean) => void;
  /** Stok minimum bawaan untuk barang baru dari file. */
  defaultMin: number;
  onImportProducts: (next: Product[], msg: string) => void;
  shop: ShopInfo;
  onShop: (patch: Partial<ShopInfo>) => void;
  receiptPrefs: ReceiptPrefs;
  onReceiptPrefs: (patch: Partial<ReceiptPrefs>) => void;
  /** Buka struk transaksi terakhir sebagai contoh. */
  onPreviewReceipt?: () => void;
  toast: (msg: string) => void;
}

function SettingsView({ uid, store, themePick, onTheme, accentId, customAccent, onAccent, goal, onGoal, saveFailed, onSave, onImport, onClear, defaultMin, onImportProducts, shop, onShop, receiptPrefs, onReceiptPrefs, onPreviewReceipt, toast }: SettingsProps) {
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const goodsRef = useRef<HTMLInputElement>(null);
  const goodsBtnRef = useRef<HTMLButtonElement>(null);
  const [goods, setGoods] = useState<GoodsFile | null>(null);
  const [goodsError, setGoodsError] = useState("");
  const [goodsBusy, setGoodsBusy] = useState(false);
  const readGoods = async (file: File) => {
    setGoodsError("");
    setGoodsBusy(true);
    try {
      const table = await readTable(file);
      const header = findHeader(table.rows);
      if (!header) throw new Error("Judul kolom tidak dikenali. Baris pertama harus berisi nama kolom, minimal Nama barang dan Harga jual. Unduh template untuk contohnya.");
      if (!table.rows.slice(header.at + 1).some((r) => r.some((c) => c.trim()))) throw new Error("File ini tidak berisi barang di bawah judul kolom.");
      setGoods({ name: file.name, table, header });
    } catch (e) {
      setGoodsError(e instanceof Error ? e.message : "File tidak bisa dibaca.");
    } finally {
      setGoodsBusy(false);
    }
  };
  const closeGoods = useCallback(() => {
    setGoods(null);
    goodsBtnRef.current?.focus();
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLButtonElement>(null);
  const [incoming, setIncoming] = useState<{ name: string; savedAt: Date; data: Snapshot } | null>(null);
  const [fileError, setFileError] = useState("");
  const clearRef = useRef<HTMLButtonElement>(null);
  const [clearing, setClearing] = useState(false);
  const [withProducts, setWithProducts] = useState(false);
  /* hutang yang belum dibayar adalah uang toko yang masih di luar: bawaannya ikut disimpan */
  const [keepDebts, setKeepDebts] = useState(true);
  const unpaid = store.sales.filter(isUnpaid);
  const closeClear = useCallback(() => {
    setClearing(false);
    clearRef.current?.focus();
  }, []);
  const options: { id: AccentId; label: string; color: string }[] = [
    ...PRESET_IDS.map((k) => ({ id: k as AccentId, label: ACCENTS[k].label, color: ACCENTS[k].ramp.a700 })),
    ...(accentId === "custom" ? [{ id: "custom" as AccentId, label: "Khusus", color: customAccent }] : []),
  ];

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

  const readFile = async (file: File) => {
    setFileError("");
    try {
      setIncoming({ name: file.name, ...parseBackup(await file.text()) });
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "File tidak bisa dibaca.");
    }
  };
  const closeImport = useCallback(() => {
    setIncoming(null);
    importRef.current?.focus();
  }, []);

  return (
    <div>
      <PageHead eyebrow="Smart Store" title="Settings" sub="Ringkasan toko, tampilan, dan file data." />
      <div className="grid items-start gap-3.5 md:grid-cols-2">
        <StatsCard uid={uid} store={store} />

        <motion.article {...land(1)} className="hd-card" aria-labelledby={`${uid}-h-look`}>
          <h2 id={`${uid}-h-look`} className={CARD_TITLE}>
            Tampilan
          </h2>
          <p className="mb-2.5 mt-5 text-[13.5px] font-bold text-muted-foreground">Mode</p>
          <Seg
            id={`${uid}-theme`}
            label="Mode tampilan"
            value={themePick}
            onChange={onTheme}
            options={[
              { v: "light", label: "Terang" },
              { v: "dark", label: "Gelap" },
              { v: "system", label: "Ikuti perangkat" },
            ]}
          />
          <p id={`${uid}-lbl-accent`} className="mb-2.5 mt-5 text-[13.5px] font-bold text-muted-foreground">
            Warna tema
          </p>
          <div role="radiogroup" aria-labelledby={`${uid}-lbl-accent`} className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2.5" onKeyDown={onSwatchKey}>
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
                  className={`inline-flex h-11 items-center gap-[9px] rounded-[11px] pl-[9px] pr-3 text-sm font-semibold transition-shadow duration-200 ${on ? "shadow-[inset_0_0_0_2px_var(--foreground)]" : "shadow-[inset_0_0_0_1.5px_var(--border)] hover:shadow-[inset_0_0_0_1.5px_var(--hd-hair-strong)]"}`}
                >
                  <span aria-hidden="true" className="h-[26px] w-[26px] flex-none rounded-[7px] shadow-[inset_0_0_0_2px_rgb(255_255_255/.25)]" style={{ background: o.color }} />
                  {o.label}
                </button>
              );
            })}
          </div>
        </motion.article>

        <div className="grid gap-3.5">
          <motion.article {...land(2)} className="hd-card" aria-labelledby={`${uid}-h-file`}>
            <h2 id={`${uid}-h-file`} className={CARD_TITLE}>
              File data toko
            </h2>
            {saveFailed ? (
              <p className="mt-0.5 text-[12.5px] font-semibold text-[var(--hd-rose)]">Data gagal tersimpan otomatis karena penyimpanan browser penuh atau diblokir. Simpan file sebelum menutup halaman.</p>
            ) : (
              <p className={CARD_SUB}>Data tersimpan otomatis di browser ini. Simpan file untuk cadangan atau pindah ke perangkat lain.</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button type="button" onClick={onSave} className={`${BTN_PRIMARY} flex-1`}>
                <Download className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                Simpan file
              </button>
              <button ref={importRef} type="button" onClick={() => fileRef.current?.click()} className={`${BTN_GHOST} flex-1`}>
                <Upload className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                Import file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label="Pilih file data toko"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void readFile(file);
                }}
              />
            </div>
            {fileError && (
              <p role="alert" className="mt-3 flex items-start gap-2 text-[13.5px] font-semibold text-[var(--hd-rose)]">
                <TriangleAlert className="mt-0.5 h-4 w-4 flex-none" strokeWidth={2} aria-hidden="true" />
                {fileError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="min-w-0 flex-1 basis-[180px] text-[13px] text-muted-foreground">Hapus penjualan dan pengeluaran contoh sebelum dipakai di toko.</p>
              <button
                ref={clearRef}
                type="button"
                onClick={() => {
                  setWithProducts(false);
                  setClearing(true);
                }}
                className={`${BTN_GHOST} !text-[var(--hd-rose)]`}
              >
                <Trash2 className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                Kosongkan data
              </button>
            </div>
          </motion.article>

          <motion.article {...land(3)} className="hd-card" aria-labelledby={`${uid}-h-goods`}>
            <h2 id={`${uid}-h-goods`} className={CARD_TITLE}>
              Data barang
            </h2>
            <p className={CARD_SUB}>Sudah punya daftar barang? Muat dari file TSV, CSV, atau Excel (.xlsx). Baris pertama berisi judul kolom: Nama barang dan Harga jual, lalu opsional Kode, Kategori, Satuan, Harga modal, Stok, dan Stok minimum.</p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button ref={goodsBtnRef} type="button" disabled={goodsBusy} onClick={() => goodsRef.current?.click()} className={`${BTN_PRIMARY} flex-1 disabled:opacity-60`}>
                <FileSpreadsheet className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                {goodsBusy ? "Membaca file…" : "Muat file barang"}
              </button>
              <button type="button" onClick={() => toast(`Diunduh: ${downloadProductsTsv(store.products)}${store.products.length ? ` (${store.products.length} barang sekarang)` : ""}`)} className={`${BTN_GHOST} flex-1`}>
                <Download className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                {store.products.length ? "Unduh daftar (TSV)" : "Unduh template"}
              </button>
              <input
                ref={goodsRef}
                type="file"
                accept=".tsv,.txt,.csv,.xlsx,.xlsm,text/tab-separated-values,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                aria-label="Pilih file data barang"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void readGoods(file);
                }}
              />
            </div>
            {goodsError && (
              <p role="alert" className="mt-3 flex items-start gap-2 text-[13.5px] font-semibold text-[var(--hd-rose)]">
                <TriangleAlert className="mt-0.5 h-4 w-4 flex-none" strokeWidth={2} aria-hidden="true" />
                {goodsError}
              </p>
            )}
            {store.products.length > 0 && <p className="mt-3 text-[12.5px] text-muted-foreground">Tips: unduh daftar, ubah di Excel (harga, stok, barang baru), lalu muat lagi. Barang dicocokkan lewat kode.</p>}
          </motion.article>

          <motion.article {...land(4)} className="hd-card" aria-labelledby={`${uid}-h-goal`}>
            <h2 id={`${uid}-h-goal`} className={CARD_TITLE}>
              Target omzet bulanan
            </h2>
            <output htmlFor={`${uid}-goal`} className="mt-2 block text-[28px] font-extrabold tracking-[-0.04em]">
              {rp(goal * 1_000_000)}
            </output>
            <input
              id={`${uid}-goal`}
              type="range"
              min={GOAL_MIN}
              max={GOAL_MAX}
              step={1}
              value={goal}
              onChange={(e) => onGoal(Number(e.target.value))}
              aria-label="Target omzet bulanan dalam juta Rupiah"
              aria-valuetext={`${goal} juta Rupiah`}
              className="mt-1.5 h-7 w-full accent-[var(--hd-a700)]"
            />
            <div aria-hidden="true" className="flex justify-between text-[12.5px] font-semibold text-[var(--hd-faint)]">
              <span>Rp {GOAL_MIN} jt</span>
              <span>Rp {GOAL_MAX} jt</span>
            </div>
          </motion.article>
        </div>

        <motion.article {...land(5)} className="hd-card" aria-labelledby={`${uid}-h-rcpt`}>
          <h2 id={`${uid}-h-rcpt`} className={CARD_TITLE}>
            Struk
          </h2>
          <p className={CARD_SUB}>Info toko di bagian atas dan bawah struk. Ikut tersimpan di file data toko.</p>
          <div className="mt-4 grid gap-3">
            <label className={FIELD_LABEL}>
              Nama toko
              <input type="text" value={shop.name} maxLength={40} placeholder="Contoh: Toko Berkah" onChange={(e) => onShop({ name: e.target.value })} className="hd-field font-bold" />
            </label>
            <label className={FIELD_LABEL}>
              <span>
                Alamat <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
              </span>
              <input type="text" value={shop.address} maxLength={90} placeholder="Jl. Mawar No. 3, Bandung" onChange={(e) => onShop({ address: e.target.value })} className="hd-field" />
            </label>
            <label className={FIELD_LABEL}>
              <span>
                No. HP / WA toko <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
              </span>
              <input type="tel" inputMode="tel" value={shop.phone} maxLength={30} placeholder="0812 3456 7890" onChange={(e) => onShop({ phone: e.target.value })} className="hd-field" />
            </label>
            <label className={FIELD_LABEL}>
              <span>
                Pesan di bawah struk <span className="font-medium text-[var(--hd-faint)]">(opsional)</span>
              </span>
              <input type="text" value={shop.footer} maxLength={90} placeholder={DEFAULT_FOOTER} onChange={(e) => onShop({ footer: e.target.value })} className="hd-field" />
            </label>
          </div>

          <p id={`${uid}-lbl-paper`} className="mb-2.5 mt-5 text-[13.5px] font-bold text-muted-foreground">
            Lebar kertas printer <span className="font-medium text-[var(--hd-faint)]">(perangkat ini)</span>
          </p>
          <Seg
            id={`${uid}-paper`}
            label="Lebar kertas printer"
            value={receiptPrefs.paper}
            onChange={(paper) => onReceiptPrefs({ paper })}
            options={[
              { v: "58", label: "58 mm" },
              { v: "80", label: "80 mm" },
            ]}
          />
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
            <span className="min-w-0">
              <b className="block text-[14px] font-bold">Tampilkan struk setelah bayar</b>
              <span className={CARD_SUB}>Mati: struk tetap bisa dibuka lewat “Struk terakhir” atau Riwayat transaksi.</span>
            </span>
            <Switch on={receiptPrefs.auto} label="Tampilkan struk setelah bayar" onChange={(auto) => onReceiptPrefs({ auto })} />
          </div>
          {onPreviewReceipt && (
            <button type="button" onClick={onPreviewReceipt} className={`${BTN_GHOST} mt-4 w-full`}>
              <Printer className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
              Lihat contoh struk
            </button>
          )}
        </motion.article>
      </div>

      <Modal open={clearing} onClose={closeClear} title="Kosongkan data toko?">
        <p className="text-muted-foreground">Semua transaksi, riwayat penjualan, dan pengeluaran dihapus, termasuk yang kamu catat sendiri. Ini tidak bisa dibatalkan, jadi simpan file dulu kalau masih perlu.</p>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-muted p-3.5">
          <input type="checkbox" checked={withProducts} onChange={(e) => setWithProducts(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] flex-none accent-[var(--hd-a700)]" />
          <span>
            <b className="block font-bold">Hapus juga {store.products.length} barang di Stok</b>
            <span className={CARD_SUB}>Kalau tidak dicentang, barang, harga, dan jumlah stoknya tetap ada.</span>
          </span>
        </label>
        {unpaid.length > 0 && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-[var(--hd-rose-bg)] p-3.5">
            <input type="checkbox" checked={keepDebts} onChange={(e) => setKeepDebts(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] flex-none accent-[var(--hd-a700)]" />
            <span>
              <b className="block font-bold">
                Simpan {unpaid.length} hutang yang belum lunas ({rp(sumLeft(unpaid))})
              </b>
              <span className={CARD_SUB}>Kalau tidak dicentang, catatan siapa yang masih berhutang ikut terhapus.</span>
            </span>
          </label>
        )}
        <div className="mt-1.5 flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onSave} className={`${BTN_GHOST} sm:mr-auto`}>
            <Download className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
            Simpan file
          </button>
          <button type="button" onClick={closeClear} className={BTN_GHOST}>
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              onClear(withProducts, keepDebts && unpaid.length > 0);
              closeClear();
            }}
            className={`${BTN} bg-[#b23333] text-white hover:bg-[#962828]`}
          >
            Kosongkan
          </button>
        </div>
      </Modal>

      <Modal open={!!incoming} onClose={closeImport} title="Ganti data dengan isi file?">
        {incoming && (
          <>
            <p className="text-muted-foreground">
              <b className="break-all font-bold text-foreground">{incoming.name}</b>, disimpan {fmtFull.format(incoming.savedAt)} pukul {fmtClock.format(incoming.savedAt)}. Isinya {incoming.data.products.length} barang, {incoming.data.sales.length} transaksi, dan {incoming.data.expenses.length} pengeluaran.
            </p>
            <p className="text-muted-foreground">Semua data yang sedang terbuka akan diganti dan tidak bisa dikembalikan, kecuali sudah kamu simpan ke file.</p>
            <div className="mt-1.5 flex flex-wrap justify-end gap-2.5">
              <button type="button" onClick={closeImport} className={BTN_GHOST}>
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onImport(incoming.data);
                  closeImport();
                }}
                className={BTN_PRIMARY}
              >
                Ganti data
              </button>
            </div>
          </>
        )}
      </Modal>

      <ImportProductsDialog
        file={goods}
        products={store.products}
        defaultMin={defaultMin}
        onClose={closeGoods}
        onApply={(next, msg) => {
          onImportProducts(next, msg);
          closeGoods();
        }}
      />
    </div>
  );
}

/* ================================================================ SHELL */

interface NavItem {
  id: View;
  label: string;
  short: string;
  icon: LucideIcon;
}

/** Transaksi (kasir) paling depan: halaman yang terbuka pertama. Di layar lebar, Settings ada di ikon gerigi. */
const NAV: NavItem[] = [
  { id: "kasir", label: "Transaksi", short: "Kasir", icon: ShoppingCart },
  { id: "home", label: "Dashboard", short: "Beranda", icon: LayoutDashboard },
  { id: "stok", label: "Stok", short: "Stok", icon: Package },
  { id: "reports", label: "Laporan", short: "Laporan", icon: ChartLine },
];
const PHONE_NAV: NavItem[] = [...NAV, { id: "settings", label: "Settings", short: "Settings", icon: SettingsIcon }];

function TabBar({ view, onGo, uid, stokBadge = 0, stokOut = false }: { view: View; onGo: (v: View) => void; uid: string; stokBadge?: number; stokOut?: boolean }) {
  return (
    <nav aria-label="Primary" className="fixed inset-x-2.5 bottom-[calc(10px+env(safe-area-inset-bottom))] z-40 rounded-[18px] bg-[var(--hd-bar)] p-1.5 shadow-[0_0_0_1px_var(--hd-hair-strong),0_12px_30px_-12px_rgb(0_0_0/.3)] backdrop-blur-md backdrop-saturate-150 lg:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {PHONE_NAV.map((nv) => {
          const on = view === nv.id;
          return (
            <li key={nv.id}>
              <button
                type="button"
                onClick={() => onGo(nv.id)}
                aria-current={on ? "page" : undefined}
                className={`relative isolate flex h-[52px] w-full flex-col items-center justify-center gap-0.5 rounded-[13px] text-[11px] font-semibold transition-colors ${on ? "text-foreground" : "text-muted-foreground"}`}
              >
                {on && (
                  <motion.span
                    layoutId={`${uid}-dock`}
                    className="absolute inset-0 -z-10 rounded-[13px] bg-card shadow-[0_0_0_1px_var(--hd-hair-strong),0_1px_2px_rgb(0_0_0/.06)]"
                    transition={{ duration: 0.55, ease: EASE_IO }}
                  />
                )}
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
      </ul>
    </nav>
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
const POS_PAGE_KEY = "smartstore.pos.page";
const LOOK_KEY = "smartstore.look";
/** Data toko, formatnya sama dengan file simpanan. */
const DATA_KEY = "smartstore.data";
/** Salinan data yang gagal dibaca, supaya tidak tertimpa data contoh. */
const BROKEN_KEY = "smartstore.data.rusak";

function loadData(): { data?: Snapshot; broken?: string } {
  let text: string | null = null;
  try {
    text = localStorage.getItem(DATA_KEY);
  } catch {
    /* penyimpanan diblokir: mulai dari data contoh */
  }
  if (!text) return {};
  try {
    return { data: parseBackup(text).data };
  } catch {
    return { broken: text };
  }
}
const sameData = (a: Snapshot, b: Snapshot) => (Object.keys(a) as (keyof Snapshot)[]).every((k) => a[k] === b[k]);

/** Mode dan warna tema yang terakhir dipilih di perangkat ini. */
function savedLook(): { theme?: ThemePick; accent?: PresetId } {
  try {
    const v = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as { theme?: unknown; accent?: unknown } | null;
    return {
      theme: (["light", "dark", "system"] as const).find((t) => t === v?.theme),
      accent: PRESET_IDS.find((a) => a === v?.accent),
    };
  } catch {
    return {};
  }
}

export default function SmartStore({
  accent = "#12707a",
  workspaceName = "Smart Store",
  monthlyTarget = 30,
  theme: themeProp = "dark",
  className = "",
}: SmartStoreProps) {
  const uid = useId();
  const [boot] = useState(loadData);
  /* Prop hanya menentukan tampilan awal; pilihan di Settings diingat per perangkat.
     Prop yang berubah belakangan tetap menang. */
  const [themePick, setThemePick] = useState<ThemePick>(() => savedLook().theme ?? themeProp);
  const [sysDark, setSysDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [accentId, setAccentId] = useState<AccentId>(() => savedLook().accent ?? accentIdOf(accent));
  const [goalK, setGoalK] = useState(boot.data?.goal ?? monthlyTarget);
  const lastProps = useRef({ themeProp, accent, monthlyTarget });
  useEffect(() => {
    const was = lastProps.current;
    if (was.themeProp !== themeProp) setThemePick(themeProp);
    if (was.accent !== accent) setAccentId(accentIdOf(accent));
    if (was.monthlyTarget !== monthlyTarget) setGoalK(monthlyTarget);
    lastProps.current = { themeProp, accent, monthlyTarget };
  }, [themeProp, accent, monthlyTarget]);
  useEffect(() => {
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify({ theme: themePick, accent: accentId }));
    } catch {
      /* penyimpanan diblokir: tampilan tetap berubah, hanya tidak diingat */
    }
  }, [themePick, accentId]);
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
  const [products, setProducts] = useState<Product[]>(boot.data?.products ?? SEED_PRODUCTS);
  const [alerts, setAlerts] = useState<StockAlerts>(boot.data?.alerts ?? { low: true, out: true, onSale: true, defaultMin: 5 });
  const [prodDialog, setProdDialog] = useState<{ open: boolean; product: Product | null }>({ open: false, product: null });
  const [restockFor, setRestockFor] = useState<Product | null>(null);
  const [sales, setSales] = useState<Sale[]>(() => boot.data?.sales ?? seedSales());
  const [history, setHistory] = useState<DayStat[]>(() => boot.data?.history ?? seedHistory());
  const [expenses, setExpenses] = useState<Expense[]>(() => boot.data?.expenses ?? seedExpenses());
  const [shop, setShop] = useState<ShopInfo>(() => boot.data?.shop ?? shopDefault(workspaceName));
  /* struk: kertas & buka otomatis diingat per perangkat */
  const [receiptPrefs, setReceiptPrefs] = useState<ReceiptPrefs>(savedReceiptPrefs);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [expDialog, setExpDialog] = useState<{ open: boolean; expense: Expense | null }>({ open: false, expense: null });
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ id: number; msg: string } | null>(null);
  /* keranjang kasir: tetap ada saat pindah menu atau masuk/keluar mode kasir */
  const [cart, setCart] = useState<Record<string, number>>({});
  const mainRef = useRef<HTMLElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const newBtnFocus = useRef<HTMLElement | null>(null);

  const goal = Math.max(1, goalK);

  const toast = useCallback((msg: string) => setToastMsg({ id: Date.now(), msg }), []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), toastMsg.msg.length > 70 ? 4200 : 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  /* Data toko tersimpan otomatis di browser setiap kali berubah. Data contoh baru ikut tersimpan setelah perubahan pertama. */
  const snap = useMemo<Snapshot>(() => ({ products, sales, history, expenses, alerts, goal, shop }), [products, sales, history, expenses, alerts, goal, shop]);
  useEffect(() => {
    try {
      localStorage.setItem(RECEIPT_KEY, JSON.stringify(receiptPrefs));
    } catch {
      /* penyimpanan diblokir: pengaturan struk hanya berlaku sampai halaman ditutup */
    }
  }, [receiptPrefs]);
  const stored = useRef(snap);
  const [saveFailed, setSaveFailed] = useState(false);
  const applyData = useCallback((d: Snapshot) => {
    setProducts(d.products);
    setSales(d.sales);
    setHistory(d.history);
    setExpenses(d.expenses);
    setAlerts(d.alerts);
    setGoalK(d.goal);
    setShop(d.shop);
  }, []);
  useEffect(() => {
    if (sameData(stored.current, snap)) return;
    try {
      localStorage.setItem(DATA_KEY, packBackup(snap, new Date()));
      stored.current = snap;
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [snap]);
  useEffect(() => {
    if (saveFailed) toast("Data gagal tersimpan otomatis. Buka Settings lalu Simpan file.");
  }, [saveFailed, toast]);
  useEffect(() => {
    if (!boot.broken) return;
    try {
      localStorage.setItem(BROKEN_KEY, boot.broken);
    } catch {
      /* tidak ada ruang untuk salinan */
    }
    toast("Data tersimpan tidak terbaca, jadi yang tampil data contoh. Import file cadangan lewat Settings.");
  }, [boot, toast]);
  /* Tab lain mengubah data: ikuti, supaya dua tab tidak saling menimpa. */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== DATA_KEY || !e.newValue) return;
      try {
        const { data } = parseBackup(e.newValue);
        stored.current = data;
        applyData(data);
      } catch {
        /* isi dari tab lain tidak terbaca: pertahankan data di tab ini */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applyData]);

  /* Satu transaksi: catat penjualan dan kurangi stok sekaligus. */
  const checkout = (lines: SaleLine[], method: PayMethod, debt?: Debt, cash?: number): { sale: Sale; warn: string | null } => {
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
      ...(method === "tunai" && cash !== undefined ? { cash } : {}),
      ...(method === "hutang" && debt ? { debt } : {}),
    };
    setSales((s) => [...s, sale]);
    if (receiptPrefs.auto) setReceiptId(sale.id);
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
  /* Hutang: tandai sudah bayar (lunas sekarang) atau kembalikan ke belum bayar. */
  const [debtOpen, setDebtOpen] = useState(false);
  const closeDebts = useCallback(() => setDebtOpen(false), []);
  const updateDebt = (id: string, fn: (d: Debt, s: Sale) => Debt) => setSales((ss) => ss.map((x) => (x.id === id && x.debt ? { ...x, debt: fn(x.debt, x) } : x)));
  const setDebtPaid = (id: string, paid: boolean) => {
    const s = sales.find((x) => x.id === id);
    if (!s?.debt) return;
    const at = new Date();
    if (paid) {
      /* sudah pernah dicicil: pelunasannya dicatat sebagai cicilan terakhir */
      updateDebt(id, (d, x) => settleDebt({ ...d, paidAt: at }, x.total, at));
      toast(`Hutang ${s.debt.name} ${rp(debtLeft(s))} lunas`);
      return;
    }
    /* kembali ke belum lunas: pembayaran terakhir (yang melunasi) dihapus, cicilan sebelumnya tetap */
    updateDebt(id, ({ paidAt: _paidAt, payments, ...d }) => (payments && payments.length > 1 ? { ...d, payments: payments.slice(0, -1) } : d));
    toast(`Hutang ${s.debt.name} dikembalikan ke belum lunas`);
  };
  /** Terima cicilan. Yang melebihi sisa ditolak; sisa 0 langsung lunas. */
  const addInstallment = (id: string, amount: number) => {
    const s = sales.find((x) => x.id === id);
    if (!s?.debt || !isUnpaid(s) || !Number.isInteger(amount) || amount <= 0) return;
    const left = debtLeft(s) - amount;
    if (left < 0) {
      toast(`Cicilan melebihi sisa hutang (${rp(debtLeft(s))})`);
      return;
    }
    const at = new Date();
    updateDebt(id, (d, x) => settleDebt({ ...d, payments: [...(d.payments ?? []), { at, amount }] }, x.total, at));
    toast(`Cicilan ${s.debt.name} ${rp(amount)} dicatat · ${left ? `sisa ${rp(left)}` : "lunas"}`);
  };
  const undoInstallment = (id: string) => {
    const s = sales.find((x) => x.id === id);
    const last = s?.debt?.payments?.at(-1);
    if (!s?.debt || !last || !isUnpaid(s)) return;
    updateDebt(id, ({ payments, ...d }) => (payments && payments.length > 1 ? { ...d, payments: payments.slice(0, -1) } : d));
    toast(`Cicilan ${s.debt.name} ${rp(last.amount)} dihapus`);
  };
  /* Batal & retur transaksi. Stok dikembalikan (kalau dipilih), omzet & laba ikut berkurang karena dihitung dari isi transaksi. */
  const [fixId, setFixId] = useState<string | null>(null);
  const fixSale = sales.find((s) => s.id === fixId) ?? null;
  const closeFix = useCallback(() => setFixId(null), []);
  const receiptSale = sales.find((s) => s.id === receiptId) ?? null;
  const closeReceipt = useCallback(() => setReceiptId(null), []);
  const giveBack = (lines: SaleLine[]) =>
    setProducts((ps) =>
      ps.map((p) => {
        const q = lines.filter((l) => l.pid === p.id).reduce((a, l) => a + l.qty, 0);
        return q ? { ...p, stock: p.stock + q } : p;
      }),
    );
  /** Kalimat soal stok setelah retur/batal. Barang yang sudah dihapus dari Stok tidak punya stok untuk ditambah. */
  const stockNote = (lines: SaleLine[]) => {
    const gone = lines.filter((l) => !products.some((p) => p.id === l.pid)).map((l) => l.name);
    if (!gone.length) return " · stok dikembalikan";
    return ` · ${gone.length < lines.length ? "stok dikembalikan, kecuali" : "stok tidak bertambah:"} ${gone.join(", ")} sudah dihapus dari Stok`;
  };
  /** Kalimat soal uangnya: tunai/QRIS/transfer dikembalikan, hutang yang belum dibayar cukup dikurangi. */
  const refundNote = (s: Sale, amount: number) => {
    const { debt, cash } = splitCut(s, amount);
    return [debt ? `hutang ${s.debt!.name} berkurang ${rp(debt)}` : "", cash || !debt ? `kembalikan ${rp(cash)} ke pembeli` : ""].filter(Boolean).join(" · ");
  };
  const voidSale = (id: string, restock: boolean, reason: string) => {
    const s = sales.find((x) => x.id === id);
    if (!s || s.voidedAt) return;
    setSales((ss) => ss.map((x) => (x.id === id ? { ...x, voidedAt: new Date(), ...(reason ? { voidReason: reason } : {}) } : x)));
    if (restock) giveBack(s.lines);
    setFixId(null);
    toast(`Transaksi ${s.code} dibatalkan · ${refundNote(s, s.total)}${restock ? stockNote(s.lines) : ""}`);
  };
  /** Kalimat soal selisih tukar barang. */
  const diffNote = (s: Sale, diff: number) =>
    diff === 0
      ? "tanpa selisih"
      : diff < 0
        ? refundNote(s, -diff)
        : isUnpaid(s)
          ? `hutang ${s.debt!.name} bertambah ${rp(diff)}`
          : `pembeli bayar tambahan ${rp(diff)}`;
  /**
   * Retur dan tukar/tambah barang. `back` = jumlah yang dikembalikan per barang, `add` = barang pengganti/tambahan.
   * Barang baru yang sudah ada di transaksi memakai harga di transaksi itu; barang lain memakai harga sekarang.
   */
  const returnSale = (id: string, qty: Record<string, number>, restock: boolean, reason: string, add: Record<string, number> = {}) => {
    const s = sales.find((x) => x.id === id);
    if (!s || s.voidedAt) return;
    const back = s.lines.map((l) => ({ ...l, qty: Math.min(l.qty, Math.max(0, Math.floor(qty[l.pid] ?? 0))) })).filter((l) => l.qty > 0);
    const backOf = (pid: string) => back.find((b) => b.pid === pid)?.qty ?? 0;
    const added: SaleLine[] = [];
    for (const [pid, raw] of Object.entries(add)) {
      const n = Math.max(0, Math.floor(raw));
      const p = products.find((x) => x.id === pid);
      if (!n || !p) continue;
      /* stok yang bisa diambil: stok sekarang + barang sama yang baru dikembalikan ke stok */
      if (n > p.stock + (restock ? backOf(pid) : 0)) {
        toast(`Stok ${p.name} tidak cukup (sisa ${p.stock})`);
        return;
      }
      const old = s.lines.find((l) => l.pid === pid);
      added.push(old ? { ...old, qty: n } : lineOf(p, n));
    }
    if (!back.length && !added.length) return;
    const left = s.lines.map((l) => ({ ...l, qty: l.qty - backOf(l.pid) }));
    for (const a of added) {
      const l = left.find((x) => x.pid === a.pid);
      if (l) l.qty += a.qty;
      else left.push({ ...a });
    }
    const lines = left.filter((l) => l.qty > 0);
    const ret: SaleReturn = { at: new Date(), lines: back, amount: totalOf(back), ...(added.length ? { added } : {}), restock: restock && back.some((l) => products.some((p) => p.id === l.pid)), ...(reason ? { reason } : {}) };
    const swap = isSwap(ret);
    const note = swap ? diffNote(s, swapDiff(ret)) : refundNote(s, ret.amount);
    setSales((ss) =>
      ss.map((x) =>
        x.id === id
          ? {
              ...x,
              lines,
              total: totalOf(lines),
              ...(x.debt && lines.length ? { debt: settleDebt(x.debt, totalOf(lines), ret.at) } : {}),
              returns: [...(x.returns ?? []), ret],
              /* semua barang dikembalikan: transaksinya dianggap batal */
              ...(lines.length ? {} : { voidedAt: ret.at, voidReason: reason || "Semua barang diretur" }),
            }
          : x,
      ),
    );
    if (restock && back.length) giveBack(back);
    if (added.length)
      setProducts((ps) =>
        ps.map((p) => {
          const q = added.filter((l) => l.pid === p.id).reduce((a, l) => a + l.qty, 0);
          return q ? { ...p, stock: Math.max(0, p.stock - q) } : p;
        }),
      );
    setFixId(null);
    toast(
      swap
        ? `${back.length ? "Tukar" : "Tambah barang"} ${s.code}: ${back.length ? `${itemsText(back)} → ` : ""}${itemsText(added)} · ${note}${restock && back.length ? stockNote(back) : ""}`
        : `Retur ${s.code}: ${itemsText(back)} · ${note}${restock ? stockNote(back) : ""}`,
    );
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
  /* halaman mode kasir (katalog / cari cepat), juga diingat per perangkat */
  const [posPage, setPosPage] = useState<PosPage>(() => {
    try {
      return localStorage.getItem(POS_PAGE_KEY) === "cepat" ? "cepat" : "katalog";
    } catch {
      return "katalog";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(POS_PAGE_KEY, posPage);
    } catch {
      /* penyimpanan diblokir */
    }
  }, [posPage]);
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

  const ctx: Ctx = { go, query, toast };
  const searchLabel = view === "kasir" ? "Cari nama atau kode" : view === "stok" ? "Cari barang atau kode" : "Cari produk (buka kasir)";
  /* Di luar kasir & stok, Enter di kolom cari membuka kasir dengan kata kunci itu. */
  const searchJumps = view !== "kasir" && view !== "stok";
  const store: StoreData = { products, sales, history, expenses, target: goal * 1_000_000 };
  /* satu daftar saran restock untuk Stok, Dashboard, dan dialog Stok masuk */
  const days = useDays(store);
  const restockAll = useMemo(() => restockList(products, days), [products, days]);
  const restockSuggest = restockFor ? restockOf(restockFor, soldRecent(days)).order : 0;
  const saveFile = () => toast(`Disimpan ke ${downloadBackup(snap)}`);
  const importFile = (d: Snapshot) => {
    applyData(d);
    setCart({});
    toast(`Data diganti · ${d.products.length} barang, ${d.sales.length} transaksi`);
  };
  /* barang dari file TSV/CSV/Excel; keranjang dibuang untuk barang yang sudah tidak ada */
  const importProducts = (next: Product[], msg: string) => {
    setProducts(next);
    const ids = new Set(next.map((p) => p.id));
    setCart((c) => Object.fromEntries(Object.entries(c).filter(([id]) => ids.has(id))));
    toast(msg);
  };
  /* Target dan pengaturan peringatan stok tetap dipertahankan. Hutang yang belum dibayar bisa ikut disimpan. */
  const clearData = (withProducts: boolean, keepDebts: boolean) => {
    const kept = keepDebts ? sales.filter(isUnpaid) : [];
    setSales(kept);
    setHistory([]);
    setExpenses([]);
    if (withProducts) {
      setProducts([]);
      setCart({});
    }
    toast(`${withProducts ? "Data dikosongkan. Tambah barang pertamamu di Stok." : "Data dikosongkan. Barang di Stok tetap ada."}${kept.length ? ` ${kept.length} hutang belum dibayar tetap disimpan.` : ""}`);
  };
  const openExpense = (expense: Expense | null) => {
    newBtnFocus.current = document.activeElement as HTMLElement | null;
    setExpDialog({ open: true, expense });
  };
  const closeExpense = useCallback(() => {
    /* isinya dibiarkan sampai animasi tutup selesai */
    setExpDialog((d) => ({ ...d, open: false }));
    newBtnFocus.current?.focus();
  }, []);
  const saveExpense = (x: { label: string; amount: number; cat: ExpCat }) => {
    const editing = expDialog.expense;
    if (editing) setExpenses((es) => es.map((e) => (e.id === editing.id ? { ...e, ...x } : e)));
    else setExpenses((es) => [...es, { id: `e${Date.now()}`, ...x, at: new Date() }]);
    closeExpense();
    toast(`Pengeluaran ${editing ? "diperbarui" : "dicatat"} · ${x.label}, ${rp(x.amount)}`);
  };
  const deleteExpense = () => {
    const target = expDialog.expense;
    if (!target) return;
    setExpenses((es) => es.filter((e) => e.id !== target.id));
    closeExpense();
    toast(`Pengeluaran dihapus · ${target.label}, ${rp(target.amount)}`);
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
                <span className="hidden rounded-md bg-[var(--hd-soft)] px-2 py-1 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--hd-ink-accent)] xl:inline">Mode kasir</span>
              </span>
              {/* pindah halaman mode kasir; keranjang tetap sama */}
              <div role="group" aria-label="Halaman kasir" className="relative isolate inline-flex shrink-0 gap-0.5 rounded-[11px] bg-muted p-[3px] shadow-[inset_0_0_0_1px_var(--border)] lg:ml-2">
                {([
                  { v: "katalog", label: "Katalog", icon: LayoutGrid },
                  { v: "cepat", label: "Cari cepat", icon: ScanSearch },
                ] as const).map((o) => {
                  const on = posPage === o.v;
                  return (
                    <button
                      key={o.v}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPosPage(o.v)}
                      title={o.label}
                      className={`relative flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13.5px] font-bold transition-colors sm:px-3 ${on ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {on && (
                        <motion.span
                          layoutId={`${uid}-pospage`}
                          className="absolute inset-0 -z-10 rounded-lg bg-card shadow-[0_0_0_1px_var(--hd-hair-strong),0_1px_3px_rgb(0_0_0/.08)]"
                          transition={{ duration: 0.45, ease: EASE_IO }}
                        />
                      )}
                      <o.icon className={`h-[18px] w-[18px] ${on ? "text-[var(--hd-ink-accent)]" : ""}`} strokeWidth={1.9} aria-hidden="true" />
                      <span className="sr-only sm:not-sr-only">{o.label}</span>
                    </button>
                  );
                })}
              </div>
              {posPage === "katalog" ? <div className="min-w-0 flex-1 sm:max-w-md lg:ml-2">{searchField}</div> : <div className="flex-1" />}
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
                <span className="mr-2 hidden lg:block">
                  <LiveClock />
                </span>
                <span className="mr-1.5 hidden rounded-[10px] bg-muted px-3 py-1.5 text-right leading-tight xl:block">
                  <span className="block text-[15px] font-extrabold">{sales.filter((s) => isLive(s) && isToday(s)).length}</span>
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
                        <span className="sr-only min-[1400px]:not-sr-only">{nv.label}</span>
                        {nv.id === "stok" && stockWarn.length > 0 && (
                          <span
                            className={`min-w-5 rounded-md px-1.5 py-px text-center text-[11px] font-bold text-white ${stockOut ? "bg-[var(--hd-rose)]" : "bg-[var(--hd-amber)]"}`}
                            aria-label={`${stockWarn.length} barang perlu restock`}
                          >
                            {stockWarn.length}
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
                  aria-label={`Notifikasi${stockWarn.length ? `, ${stockWarn.length} peringatan stok` : ""}`}
                  aria-expanded={trayOpen}
                  onClick={() => setTrayOpen((o) => !o)}
                >
                  <Bell className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                  {stockWarn.length > 0 && <span className="absolute right-[9px] top-2 h-[7px] w-[7px] rounded-full bg-[var(--hd-rose)] shadow-[0_0_0_2px_var(--background)]" aria-hidden="true" />}
                </button>
                <AnimatePresence>
                  {trayOpen && (
                    <motion.div
                      ref={trayRef}
                      role="dialog"
                      aria-label="Notifikasi"
                      className="absolute -right-[52px] top-[calc(100%+12px)] z-[45] w-[min(360px,calc(100vw-24px))] origin-top-right rounded-[20px] bg-card p-4 shadow-[var(--hd-pop)] sm:-right-2"
                      initial={{ opacity: 0, scale: 0.92, y: -8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                      transition={{ type: "spring", stiffness: 480, damping: 32 }}
                    >
                      <p className="mb-2.5 font-bold">Notifikasi</p>
                      {stockWarn.length > 0 && (
                        <div className="rounded-[14px] bg-muted p-1.5">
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
                      {stockWarn.length === 0 && <p className="text-sm text-muted-foreground">Belum ada peringatan stok.</p>}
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
            <KasirView ctx={ctx} products={products} sales={sales} cart={cart} setCart={setCart} onCheckout={checkout} onReceipt={setReceiptId} pos page={posPage} />
          </main>
        )}

        {/* ---- the page: scrolls inside the window on large screens ---- */}
        {!pos && (
        <main ref={mainRef} data-hd-main className="hd-scroll min-w-0 flex-1 lg:overflow-y-auto" style={{ scrollbarGutter: "stable" }}>
          <div className="mx-auto w-full max-w-[100rem] px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-5 lg:px-6 lg:pb-8 lg:pt-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 1 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, y: 10, transition: { duration: 0.16, ease: "easeIn" } }}
              >
                {view === "kasir" && <KasirView ctx={ctx} products={products} sales={sales} cart={cart} setCart={setCart} onCheckout={checkout} onFix={setFixId} onReceipt={setReceiptId} onPos={enterPos} />}
                {view === "stok" && (
                  <StokView
                    ctx={ctx}
                    products={products}
                    alerts={alerts}
                    onAlerts={setAlerts}
                    onAdd={() => setProdDialog({ open: true, product: null })}
                    onEdit={(p) => setProdDialog({ open: true, product: p })}
                    onRestock={setRestockFor}
                    restock={restockAll}
                  />
                )}
                {view === "home" && <DashboardView ctx={ctx} store={store} restockAll={restockAll} onAddExpense={() => openExpense(null)} onEditExpense={openExpense} onDebts={() => setDebtOpen(true)} />}
                {view === "reports" && <ReportsView ctx={ctx} store={store} onFix={setFixId} onReceipt={setReceiptId} />}
                {view === "settings" && (
                  <SettingsView
                    uid={uid}
                    store={store}
                    themePick={themePick}
                    onTheme={setThemePick}
                    accentId={accentId}
                    customAccent={accent}
                    onAccent={setAccentId}
                    goal={goal}
                    onGoal={setGoalK}
                    saveFailed={saveFailed}
                    onSave={saveFile}
                    onImport={importFile}
                    onClear={clearData}
                    defaultMin={alerts.defaultMin}
                    onImportProducts={importProducts}
                    shop={shop}
                    onShop={(x) => setShop((v) => ({ ...v, ...x }))}
                    receiptPrefs={receiptPrefs}
                    onReceiptPrefs={(x) => setReceiptPrefs((v) => ({ ...v, ...x }))}
                    onPreviewReceipt={sales.length ? () => setReceiptId(sales[sales.length - 1].id) : undefined}
                    toast={toast}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
        )}

        {/* ---- ponsel & tablet: semua halaman di tab bar melayang ---- */}
        {!pos && <TabBar view={view} onGo={go} uid={uid} stokBadge={stockWarn.length} stokOut={stockOut} />}

        <ExpenseDialog open={expDialog.open} expense={expDialog.expense} onClose={closeExpense} onSave={saveExpense} onDelete={deleteExpense} />
        <ProductDialog open={prodDialog.open} product={prodDialog.product} products={products} defaultMin={alerts.defaultMin} onClose={closeProdDialog} onSave={saveProduct} onDelete={deleteProduct} />
        <RestockDialog product={restockFor} suggest={restockSuggest} onClose={closeRestock} onSave={restock} />
        <DebtDialog open={debtOpen} sales={sales} onClose={closeDebts} onPaid={setDebtPaid} onInstall={addInstallment} onUndoInstall={undoInstallment} />
        <FixDialog
          sale={fixSale}
          products={products}
          onClose={closeFix}
          onVoid={voidSale}
          onReturn={returnSale}
          onReceipt={(id) => {
            setFixId(null);
            setReceiptId(id);
          }}
        />
        <ReceiptDialog
          sale={receiptSale}
          shop={shop}
          prefs={receiptPrefs}
          onClose={closeReceipt}
          onSettings={
            pos
              ? undefined
              : () => {
                  setReceiptId(null);
                  go("settings");
                }
          }
          toast={toast}
        />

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
      </div>
    </MotionConfig>
  );
}
