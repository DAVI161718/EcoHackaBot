import { existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const backendDir = path.join(rootDir, "backend");
const frontendDir = path.join(rootDir, "frontend");
const distIndex = path.join(frontendDir, "dist", "index.html");

const isWin = process.platform === "win32";
const venvPython = isWin
  ? path.join(rootDir, ".venv", "Scripts", "python.exe")
  : path.join(rootDir, ".venv", "bin", "python");

if (!existsSync(venvPython)) {
  console.error(`No se encontró Python en ${venvPython}. Crea el entorno virtual .venv primero.`);
  process.exit(1);
}

const args = process.argv.slice(2);
const useLan = args.includes("--lan");
const portArg = args.find((a) => a.startsWith("--port="));
const port = portArg ? portArg.split("=")[1] : process.env.PORT || "8000";
const host = useLan ? "0.0.0.0" : "127.0.0.1";

if (!existsSync(distIndex)) {
  console.log("Compilando frontend (frontend/dist no encontrado)...");
  const npmCmd = isWin ? "npm.cmd" : "npm";
  const build = spawnSync(npmCmd, ["run", "build"], {
    cwd: frontendDir,
    stdio: "inherit",
    shell: isWin,
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

console.log(`Iniciando Repuestos a Tiempo (KRONOS MRO) en http://${host}:${port} ...`);
console.log("Credenciales demo -> admin / 12345678 (Ecopetrol) | usuario / 12345678 (Red Econova)");

const child = spawn(
  venvPython,
  ["-m", "uvicorn", "app.main:app", "--host", host, "--port", String(port)],
  {
    cwd: backendDir,
    stdio: "inherit",
  }
);

const forwardSignal = (sig) => {
  if (!child.killed) {
    child.kill(sig);
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
