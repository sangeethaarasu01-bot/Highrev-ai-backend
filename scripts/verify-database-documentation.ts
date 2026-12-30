import ExcelJS from "exceljs";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../docs/HighRev_Database_Documentation.xlsx",
);
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(file);

const names = workbook.worksheets.map((sheet) => sheet.name);
const dataRows = Object.fromEntries(
  workbook.worksheets.map((sheet) => [sheet.name, Math.max(0, sheet.rowCount - 1)]),
);
const fields = workbook.getWorksheet("Field Documentation");
if (!fields) throw new Error("Field Documentation sheet missing");
const keys = new Set<string>();
const dups: string[] = [];
const models = new Set<string>();
fields.eachRow((row, rowNumber) => {
  if (rowNumber === 1) return;
  const key = `${row.getCell(2).value}|${row.getCell(4).value}`;
  if (keys.has(key)) dups.push(key);
  keys.add(key);
  models.add(String(row.getCell(3).value));
});

console.log(
  JSON.stringify(
    {
      file,
      bytes: statSync(file).size,
      sheets: names,
      dataRows,
      uniqueFieldKeys: keys.size,
      duplicateFields: dups,
      modelsInFields: models.size,
      headerFrozen: Boolean(fields.views?.[0] && "ySplit" in (fields.views[0] ?? {})),
    },
    null,
    2,
  ),
);
