import { readFileSync } from "node:fs";

const LOCKFILE_URL = new URL("../package-lock.json", import.meta.url);
const ALLOWED_PROD_LICENSES = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|CC0-1\.0|Unlicense|BlueOak-1\.0\.0|Python-2\.0|MIT-0|\(MIT OR .+\)|\(Apache-2\.0 OR .+\)|\(BSD-.+ OR .+\))$/;
const FORBIDDEN_LICENSES = /(GPL|AGPL|SSPL|BUSL|UNKNOWN)/i;

/** 从已解析的 lockfile 或本地 node_modules 读取单个依赖包的许可证标识。 */
function resolveLicense(packagePath, entry) {
  if (typeof entry.license === "string" && entry.license.trim()) {
    return entry.license.trim();
  }
  try {
    const packageJsonUrl = new URL(`../${packagePath}/package.json`, import.meta.url);
    const meta = JSON.parse(readFileSync(packageJsonUrl, "utf8"));
    if (typeof meta.license === "string") return meta.license.trim();
    if (meta.license && typeof meta.license.type === "string") return meta.license.type.trim();
  } catch {
    return "UNKNOWN";
  }
  return "UNKNOWN";
}

/** 扫描 package-lock.json 全部生产与开发依赖的开源许可协议并阻断不合规依赖。 */
function checkDependencyLicenses() {
  const lockfile = JSON.parse(readFileSync(LOCKFILE_URL, "utf8"));
  const packages = lockfile.packages ?? {};
  const prodViolations = [];
  const forbiddenPackages = [];
  let prodCount = 0;
  let devCount = 0;

  for (const [packagePath, entry] of Object.entries(packages)) {
    if (!packagePath || !entry) continue;
    const name = entry.name || packagePath.split("node_modules/").pop() || packagePath;
    const license = resolveLicense(packagePath, entry);

    if (FORBIDDEN_LICENSES.test(license)) {
      forbiddenPackages.push(`${name}@${entry.version ?? "?"} (${license})`);
    }
    if (entry.dev) {
      devCount += 1;
    } else {
      prodCount += 1;
      if (!ALLOWED_PROD_LICENSES.test(license)) {
        prodViolations.push(`${name}@${entry.version ?? "?"} (${license})`);
      }
    }
  }

  console.log(`Scanned ${prodCount + devCount} packages (${prodCount} prod, ${devCount} dev).`);
  if (forbiddenPackages.length || prodViolations.length) {
    if (forbiddenPackages.length) {
      console.error("Forbidden or unknown licenses found:", forbiddenPackages.join(", "));
    }
    if (prodViolations.length) {
      console.error("Non-permissive production licenses found:", prodViolations.join(", "));
    }
    process.exitCode = 1;
    return;
  }
  console.log("PASS  All production and dev dependency licenses comply with policy.");
}

checkDependencyLicenses();
