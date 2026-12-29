import { join } from "node:path";
import { addPackageScripts, open, pathExists, readFile } from "@dxgjs/fs";
import type { GeneratorContext } from "../types";

/**
 * Déclarations de mutations à appliquer à un fichier `.env`. Chaque
 * generator construit la mutation à partir de son propre plan (quelles
 * variables, quels rafraîchissements de placeholder, quels remplacements,
 * quel en-tête) ; ce module possède toute la logique d'écriture :
 * additive, idempotente, mode 0o600, jamais d'écrasement d'une valeur
 * existante.
 */
export interface EnvMutation {
  /** Lignes d'en-tête écrites en haut d'un `.env` tout neuf (sans saut de
   * ligne — le writer les ajoute). */
  header: string[];
  /** `clé=valeur` ajouté seulement quand la clé est absente du fichier. */
  addIfMissing: Record<string, string>;
  /** `clé=valeur` ajouté inconditionnellement, même quand la clé existe
   * déjà (utilisé par auth pour réémettre les placeholders de secrets). */
  appendAlways: Record<string, string>;
  /**
   * Ligne existante `clé=...` remplacée sur place par `clé=valeur` ;
   * ajoutée comme nouvelle ligne quand la clé est absente.
   */
  replace: Record<string, string>;
}

export interface EnvWriteResult {
  action: "created" | "updated" | "skipped";
  changed: boolean;
  /** Clés ajoutées (absentes, ou `replace` en fallback d'absence). */
  added: string[];
  /** Clés dont la ligne existante a été remplacée sur place. */
  replaced: string[];
  /** Clés ajoutées inconditionnellement (`appendAlways`). */
  appended: string[];
}

function lineEndingOf(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function endsWithLineEnding(text: string): boolean {
  return text.endsWith("\n") || text.endsWith("\r\n");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function keyLineRegex(key: string): RegExp {
  return new RegExp(`^\\s*(?:export\\s+)?${escapeRegExp(key)}\\s*=`, "m");
}

function keyValueLineRegex(key: string): RegExp {
  return new RegExp(
    `^\\s*(?:export\\s+)?${escapeRegExp(key)}\\s*=.*$`,
    "m",
  );
}

/**
 * Écrit (ou met à jour) un `.env` de façon additive et idempotente.
 *
 * - Fichier absent → créé avec l'en-tête puis les lignes déclarées.
 * - Valeur existante → jamais écrasée : `addIfMissing` ajoute la clé
 *   uniquement si absente ; `replace` substitue la ligne existante sur
 *   place (ou ajoute la clé quand elle est absente) ; `appendAlways`
 *   ajoute la ligne inconditionnellement.
 * - Écriture 0o600 via le seam `open` de @dxgjs/fs seulement quand le
 *   contenu change réellement ; sinon le fichier n'est pas touché.
 *
 * Les générateurs ne déclarent que leurs variables d'environnement et
 * leurs scripts ; ce module possède l'écriture (identique au seam
 * `writeSecureFile` de generators/database/helpers.ts).
 */
export async function writeEnvFile(
  envPath: string,
  mutation: EnvMutation,
): Promise<EnvWriteResult> {
  const { header, addIfMissing, appendAlways, replace } = mutation;

  const exists = await pathExists(envPath);
  let content = "";
  let lineEnding: "\r\n" | "\n" = "\n";

  if (exists) {
    const raw = await readFile(envPath);
    content = typeof raw === "string" ? raw : Buffer.from(raw).toString();
    lineEnding = lineEndingOf(content);
  }

  const added: string[] = [];
  const replaced: string[] = [];
  const appended: string[] = [];
  const toAppend: string[] = [];
  let changed = false;

  // 1. Remplacer les lignes existantes sur place. Quand la clé est absente,
  //    la ligne est mise en file d'attente pour ajout.
  for (const [key, value] of Object.entries(replace)) {
    const regex = keyValueLineRegex(key);
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
      replaced.push(key);
      changed = true;
    } else {
      toAppend.push(`${key}=${value}`);
      added.push(key);
      changed = true;
    }
  }

  // 2. Ajouter les clés encore absentes (vérifié sur le contenu après les
  //    remplacements, pour ne pas dupliquer une clé qui vient d'être
  //    remplacée).
  for (const [key, value] of Object.entries(addIfMissing)) {
    if (!keyLineRegex(key).test(content)) {
      toAppend.push(`${key}=${value}`);
      added.push(key);
      changed = true;
    }
  }

  // 3. Ajouter inconditionnellement (placeholders de secrets, ex. auth).
  for (const [key, value] of Object.entries(appendAlways)) {
    toAppend.push(`${key}=${value}`);
    appended.push(key);
    changed = true;
  }

  if (toAppend.length > 0) {
    const separator =
      content.length > 0 && !endsWithLineEnding(content)
        ? lineEnding
        : "";
    content = `${content}${separator}${toAppend.join(lineEnding)}${lineEnding}`;
  }

  if (!exists) {
    // Fichier neuf : l'en-tête précède les lignes déclarées.
    content = header.map((h) => `${h}${lineEnding}`).join("") + content;
  }

  if (!exists || changed) {
    // Écriture 0o600 via le seam `open` de @dxgjs/fs (même seam que
    // generators/database/helpers.ts : le mode est appliqué au moment de
    // la création du descripteur, pas par umask).
    const fd = await open(envPath, "w", 0o600);
    try {
      await fd.writeFile(content, "utf8");
    } finally {
      await fd.close();
    }
    return {
      action: exists ? "updated" : "created",
      changed: true,
      added,
      replaced,
      appended,
    };
  }

  return { action: "skipped", changed: false, added: [], replaced: [], appended: [] };
}

/**
 * Ajoute des scripts au package.json du projet. Le manifeste est lu
 * fraîchement depuis le disque pour ne pas réécrire un snapshot d'
 * Awareness périmé qui effacerait les dépendances installées par le
 * package manager. Délègue le dry-run, le conflit et le `force` à
 * `addPackageScripts` de `@dxgjs/fs` (déjà partagé entre les generators).
 */
export async function addProjectScripts(
  ctx: GeneratorContext,
  scriptsToAdd: Record<string, string>,
): Promise<{
  added: string[];
  skipped: string[];
  conflicted: { script: string; existingCommand: string }[];
}> {
  const packageJsonPath = join(ctx.awareness.projectRoot, "package.json");
  let currentPackageJson: Record<string, unknown>;
  try {
    currentPackageJson = (await ctx.fs.readJson(
      packageJsonPath,
    )) as Record<string, unknown>;
  } catch {
    // package.json absent (ex. répertoire vide) - objet vide.
    currentPackageJson = { scripts: {} };
  }

  return addPackageScripts(
    currentPackageJson,
    ctx.awareness.projectRoot,
    ctx.dryRun ?? false,
    ctx.force ?? false,
    {
      readJson: ctx.fs.readJson.bind(ctx.fs),
      writeJson: ctx.fs.writeJson.bind(ctx.fs),
    },
    scriptsToAdd,
  );
}
