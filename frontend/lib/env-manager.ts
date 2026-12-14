import fs from "node:fs/promises";
import path from "node:path";

export const editableEnvKeys = [
  "TELEGRAM_BOT_TOKEN",
  "GEMINI_API_KEY_1",
  "GEMINI_API_KEY_2",
  "GEMINI_API_KEY_3",
  "GEMINI_API_KEY_4",
  "GEMINI_API_KEY_5",
  "GEMINI_MODEL",
  "ALLOWED_USER_IDS",
  "DB_HOST",
  "DB_PORT",
  "DB_USER",
  "DB_PASSWORD",
  "DB_NAME",
] as const;

export type EditableEnvKey = (typeof editableEnvKeys)[number];

export const envLabels: Record<EditableEnvKey, string> = {
  TELEGRAM_BOT_TOKEN: "Kunci akses bot Telegram",
  GEMINI_API_KEY_1: "Kunci asisten Gemini 1",
  GEMINI_API_KEY_2: "Kunci asisten Gemini 2",
  GEMINI_API_KEY_3: "Kunci asisten Gemini 3",
  GEMINI_API_KEY_4: "Kunci asisten Gemini 4",
  GEMINI_API_KEY_5: "Kunci asisten Gemini 5",
  GEMINI_MODEL: "Model asisten Gemini",
  ALLOWED_USER_IDS: "Daftar pengguna Telegram",
  DB_HOST: "Lokasi penyimpanan data",
  DB_PORT: "Nomor layanan penyimpanan",
  DB_USER: "Nama akun penyimpanan",
  DB_PASSWORD: "Kata sandi penyimpanan",
  DB_NAME: "Nama penyimpanan",
};

function envPath() {
  return process.env.TELE_DB_ENV_PATH
    || (process.cwd() === "/app" ? "/app/.env" : path.resolve(process.cwd(), "../.env"));
}

async function readEnvFile() {
  try {
    return await fs.readFile(envPath(), "utf8");
  } catch {
    return "";
  }
}

function parseEnv(content: string) {
  const values: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

export async function updateEnvValue(key: EditableEnvKey, value: string) {
  const content = await readEnvFile();
  const lines = content.split(/\r?\n/);
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let found = false;
  const updated = lines.map((line) => {
    if (!new RegExp(`^${escapedKey}=`).test(line)) return line;
    found = true;
    return `${key}=${value}`;
  });
  if (!found) updated.push(`${key}=${value}`);
  await fs.writeFile(envPath(), updated.join("\n").trimEnd() + "\n", "utf8");
  process.env[key] = value;
  return { key, value };
}

export async function listEditableEnv(maskSecrets = true) {
  const values = parseEnv(await readEnvFile());
  return editableEnvKeys.map((key) => {
    const value = values[key] || process.env[key] || "";
    const isSecret = /TOKEN|PASSWORD|API_KEY/.test(key);
    return {
      key,
      label: envLabels[key],
      value: maskSecrets && isSecret && value
        ? `${value.slice(0, 4)}${"•".repeat(Math.min(12, value.length - 4))}`
        : value,
    };
  });
}
