
import { validateDateRange } from "./src/utils/validation.js";

const tests = [
  ["P1 - Kedua tanggal kosong", null, null],
  ["P2 - Tanggal mulai kosong", null, "2026-12-10"],
  ["P3 - Tanggal selesai kosong", "2026-12-10", null],
  ["P4 - Tanggal mulai lebih besar", "2026-12-15", "2026-12-10"],
  ["P5 - Rentang tanggal valid", "2026-12-10", "2026-12-15"],
];

tests.forEach(([name, start, end]) => {
  console.log(name);
  console.log("Input:", start, end);
  console.log("Output:", validateDateRange(start, end));
  console.log("-------------------------");
});
