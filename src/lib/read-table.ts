/**
 * Membaca file tabel (TSV, CSV, atau Excel .xlsx) menjadi baris-baris teks.
 * Tanpa library: .xlsx itu ZIP berisi XML, dibuka dengan DecompressionStream bawaan browser.
 */

export interface Table {
  rows: string[][];
  /** Nama sheet yang dibaca (Excel), atau jenis pemisah (TSV/CSV). */
  source: string;
}

export async function readTable(file: File): Promise<Table> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length === 0) throw new Error("File kosong.");
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (ext === "xls" || (buf[0] === 0xd0 && buf[1] === 0xcf)) {
    throw new Error("Format .xls (Excel lama) belum didukung. Di Excel pilih Save As → Excel Workbook (.xlsx) atau Text (Tab delimited).");
  }
  if (ext === "xlsx" || ext === "xlsm" || isZip) {
    if (!isZip) throw new Error("File Excel ini rusak atau bukan .xlsx.");
    return readXlsx(buf);
  }
  return readDelimited(decodeText(buf));
}

/* ---------------------------------------------------------------- teks */

/** Excel menyimpan "Unicode Text" sebagai UTF-16 dan "Tab delimited" sebagai ANSI, jadi cek BOM dulu. */
function decodeText(buf: Uint8Array): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** Pemisah ditebak dari baris pertama: tab, titik koma (CSV Excel Indonesia), atau koma. */
function readDelimited(text: string): Table {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = count("\t") > 0 ? "\t" : count(";") > count(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return { rows: rows.map((r) => r.map((c) => c.trim())), source: sep === "\t" ? "TSV" : "CSV" };
}

/* ---------------------------------------------------------------- xlsx */

interface ZipEntry {
  method: number;
  size: number;
  offset: number;
}

function zipEntries(buf: Uint8Array): Map<string, ZipEntry> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("File Excel ini rusak atau bukan .xlsx.");
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, ZipEntry>();
  const dec = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    const lName = dv.getUint16(local + 26, true);
    const lExtra = dv.getUint16(local + 28, true);
    out.set(name, { method, size, offset: local + 30 + lName + lExtra });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function unzipText(buf: Uint8Array, e: ZipEntry): Promise<string> {
  const raw = buf.slice(e.offset, e.offset + e.size);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method !== 8) throw new Error("Isi file Excel memakai kompresi yang tidak dikenal.");
  if (typeof DecompressionStream === "undefined") throw new Error("Browser ini belum bisa membuka .xlsx. Simpan dari Excel sebagai Text (Tab delimited) lalu impor lagi.");
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const tags = (n: Document | Element, name: string) => Array.from(n.getElementsByTagNameNS("*", name));

/** Teks satu sel/string: gabungan semua <t>, tanpa teks bacaan fonetik (<rPh>). */
const textOf = (el: Element) =>
  tags(el, "t")
    .filter((t) => t.parentElement?.localName !== "rPh")
    .map((t) => t.textContent ?? "")
    .join("");

/** "BC12" → 54 (kolom ke-55, dihitung dari 0). */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

async function readXlsx(buf: Uint8Array): Promise<Table> {
  const files = zipEntries(buf);
  const get = async (name: string) => {
    const e = files.get(name);
    return e ? unzipText(buf, e) : null;
  };

  /* sheet pertama menurut urutan di workbook */
  let sheetPath = "xl/worksheets/sheet1.xml";
  let sheetName = "Sheet1";
  const wb = await get("xl/workbook.xml");
  const rels = await get("xl/_rels/workbook.xml.rels");
  if (wb) {
    const first = tags(xml(wb), "sheet")[0];
    if (first) {
      sheetName = first.getAttribute("name") ?? sheetName;
      const rid = first.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? first.getAttribute("r:id");
      const rel = rels ? tags(xml(rels), "Relationship").find((r) => r.getAttribute("Id") === rid) : undefined;
      const target = rel?.getAttribute("Target");
      if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    }
  }
  const sheet = await get(sheetPath);
  if (!sheet) throw new Error("Sheet di file Excel ini tidak ditemukan.");

  const sst = await get("xl/sharedStrings.xml");
  const strings = sst ? tags(xml(sst), "si").map(textOf) : [];

  const rows: string[][] = [];
  for (const r of tags(xml(sheet), "row")) {
    /* baris kosong tidak ditulis di file: isi supaya nomor baris sama dengan di Excel */
    const at = Number(r.getAttribute("r")) - 1;
    while (at > rows.length && rows.length < 100_000) rows.push([]);
    const row: string[] = [];
    let next = 0;
    for (const c of tags(r, "c")) {
      const ref = c.getAttribute("r");
      const i = ref ? colIndex(ref) : next;
      next = i + 1;
      const t = c.getAttribute("t");
      const v = tags(c, "v")[0]?.textContent ?? "";
      let val: string;
      if (t === "s") val = strings[Number(v)] ?? "";
      else if (t === "inlineStr") val = textOf(c);
      else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
      else if (t === "str" || t === "e" || v === "" || !Number.isFinite(Number(v))) val = v;
      /* angka mentah Excel ("3499.9999999999995"): rapikan jadi paling banyak 2 desimal, supaya tidak terbaca sebagai pemisah ribuan */
      else val = String(Math.round(Number(v) * 100) / 100);
      while (row.length < i) row.push("");
      row[i] = val.trim();
    }
    rows.push(row);
  }
  return { rows, source: `sheet “${sheetName}”` };
}
