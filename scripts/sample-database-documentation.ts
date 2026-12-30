import ExcelJS from "exceljs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../docs/HighRev_Database_Documentation.xlsx",
);
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(file);

const fields = workbook.getWorksheet("Field Documentation")!;
const byModel = new Map<string, string[]>();
fields.eachRow((row, n) => {
  if (n === 1) return;
  const model = String(row.getCell(3).value);
  const field = String(row.getCell(4).value);
  const type = String(row.getCell(5).value);
  const list = byModel.get(model) ?? [];
  list.push(`${field} (${type})`);
  byModel.set(model, list);
});

const sampleModels = ["User", "Workspace", "Project", "SalesforceConnection", "ProjectGeneratedArtifact"];
const sample = Object.fromEntries(
  sampleModels.map((name) => [name, byModel.get(name) ?? []]),
);

console.log(
  JSON.stringify(
    {
      modelsWithSchema: byModel.size,
      userFields: sample.User,
      workspaceFields: sample.Workspace,
      projectFields: sample.Project,
      salesforceConnectionFields: sample.SalesforceConnection,
      generatedArtifactFieldCount: sample.ProjectGeneratedArtifact.length,
      generatedArtifactFirst15: sample.ProjectGeneratedArtifact.slice(0, 15),
    },
    null,
    2,
  ),
);
