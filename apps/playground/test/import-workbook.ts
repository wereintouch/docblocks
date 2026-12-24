import { File } from "node:buffer";
import { crc32, deflateRawSync } from "node:zlib";

interface WorkbookFixture {
  sheets: Record<string, { cells: Record<string, unknown>; mergedRanges?: string[] }>;
  date1904?: boolean;
  formats?: number[];
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

function workbookFile(workbook: WorkbookFixture, expandedBytes?: number, fileBytes?: number): globalThis.File {
  const files = new Map<string, string>();
  const sheets = Object.entries(workbook.sheets);
  files.set(
    "[Content_Types].xml",
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`
  );
  files.set(
    "_rels/.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  );
  files.set(
    "xl/workbook.xml",
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="${workbook.date1904 ? 1 : 0}"/><sheets>${sheets.map(([name], i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`
  );
  files.set(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`
  );
  if (workbook.formats) {
    files.set(
      "xl/styles.xml",
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs>${workbook.formats.map((id) => `<xf numFmtId="${id}"/>`).join("")}</cellXfs></styleSheet>`
    );
  }
  sheets.forEach(([, sheet], i) => {
    const rows = new Map<number, string[]>();
    Object.entries(sheet.cells).forEach(([ref, input]) => {
      const row = Number(/\d+$/.exec(ref)?.[0]);
      if (!Number.isSafeInteger(row) || row < 1) throw new Error("Invalid fixture cell reference.");
      const cell = (() => {
        const formula = typeof input === "object" && input !== null && "formula" in input ? input : null;
        const value =
          formula && "cachedValue" in formula
            ? formula.cachedValue
            : formula && "value" in formula
              ? formula.value
              : formula
                ? undefined
                : input;
        const f = formula ? `<f>${xml(String(formula.formula).replace(/^=/, ""))}</f>` : "";
        const style = typeof input === "object" && input !== null && "style" in input ? ` s="${input.style}"` : "";
        if (!formula && typeof input === "object" && input !== null && "value" in input) {
          return `<c r="${ref}"${style}><v>${xml(String(input.value))}</v></c>`;
        }
        if (value === null && formula) return `<c r="${ref}">${f}<v/></c>`;
        if (value === undefined || value === null) return `<c r="${ref}">${f}</c>`;
        if (typeof value === "boolean") return `<c r="${ref}" t="b">${f}<v>${value ? 1 : 0}</v></c>`;
        if (typeof value === "number") return `<c r="${ref}"${style}>${f}<v>${value}</v></c>`;
        return `<c r="${ref}" t="inlineStr">${f}<is><t xml:space="preserve">${xml(String(value))}</t></is></c>`;
      })();
      const cells = rows.get(row) ?? [];
      cells.push(cell);
      rows.set(row, cells);
    });
    const rowXml = [...rows]
      .sort(([a], [b]) => a - b)
      .map(([row, cells]) => `<row r="${row}">${cells.join("")}</row>`)
      .join("");
    const merges = (sheet.mergedRanges ?? []).map((range) => `<mergeCell ref="${xml(range)}"/>`).join("");
    files.set(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData><mergeCells>${merges}</mergeCells></worksheet>`
    );
  });
  if (expandedBytes !== undefined) {
    const current = [...files.values()].reduce((sum, content) => sum + Buffer.byteLength(content), 0);
    const remaining = expandedBytes - current;
    if (remaining < 2) throw new Error("Expanded fixture size is too small.");
    const first = Math.floor(remaining / 2);
    files.set("unused/first.bin", "x".repeat(first));
    files.set("unused/second.bin", "y".repeat(remaining - first));
  }
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const path = Buffer.from(name);
    const raw = Buffer.from(content);
    const compressed = deflateRawSync(raw);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc32(raw), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(path.length, 26);
    local.push(header, path, compressed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(compressed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(path.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, path);
    offset += header.length + path.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  const padding = fileBytes === undefined ? 0 : fileBytes - offset - directory.length - end.length;
  end.writeUInt16LE(padding, 20);
  return new File([new Uint8Array(Buffer.concat([...local, directory, end, Buffer.alloc(padding)]))], "fixture.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }) as globalThis.File;
}

export { workbookFile };
