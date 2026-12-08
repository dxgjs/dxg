\# Spécification d'amélioration DX \& Correctifs — `dxg add db` et `dxg add auth`



\## Contexte \& Architecture



Dans l'écosystème `dxg`, l'initialisation suit un ordre strict :

1\. \*\*`dxg add db`\*\* : initialise la couche base de données, Prisma v7, le client et les scripts associés.

2\. \*\*`dxg add auth`\*\* : vient se greffer sur une base de données déjà configurée par `dxg add db` pour ajouter les modèles Better Auth au schéma existant.



\### Contraintes strictes (NE PAS TOUCHER)

\- \*\*Ne pas renommer `prisma7.config.ts`\*\* : ce nommage est un choix d'architecture intentionnel.

\- \*\*Ne pas modifier les URLs de documentation\*\* dans les messages d'erreur ou les sections `Next Steps` (elles sont temporaires en attendant le déploiement du site officiel).



\---



\## 1. Découpler `--dry-run` et `--non-interactive` dans `dxg add db`



\### Problème actuel

Exécuter `dxg add db --dry-run` bascule automatiquement en mode non-interactif et échoue immédiatement avec :

```text

Error \[DXG\_ERR\_VALIDATION]: Missing required values in non-interactive mode: provider

```

À l'inverse, `dxg add auth --dry-run` conserve les prompts interactifs puis affiche la simulation.



\### Comportement attendu

\- `--dry-run` doit \*\*uniquement\*\* empêcher l'écriture sur le disque et l'exécution des commandes shell.

\- Si `--non-interactive` n'est pas explicitement passé, `dxg add db --dry-run` doit poser les questions interactives (sélection du provider, options, etc.) exactement comme `dxg add auth --dry-run`.

\- L'erreur `DXG\_ERR\_VALIDATION` sur les options manquantes (`--provider`) ne doit être levée \*\*que\*\* si `--non-interactive` est explicitement actif (ou si le terminal n'est pas un TTY sans `--non-interactive`).



\---



\## 2. Corriger l'ordre d'exécution et les doublons dans `dxg add db`



\### Problème actuel

Dans le plan généré par `dxg add db`, la liste des opérations contient des incohérences :

\- `prisma db push` apparaît \*\*deux fois\*\*, dont une première fois \*avant\* `prisma init` (ce qui échoue sur un projet neuf).

\- La création de `prisma/schema.prisma`, `prisma7.config.ts` et `.env` est affichée tout en bas après les commandes Prisma.



\### Séquence attendue (exécution et affichage)

Ordonner strictement les étapes dans leur ordre logique d'exécution :

1\. \*\*Dépendances\*\* : installation des `dependencies` et `devDependencies` + pré-approbation des build scripts (`prisma`, `@prisma/engines`, `better-sqlite3`, etc.).

2\. \*\*Initialisation \& Fichiers\*\* : exécution de `prisma init` et création des fichiers (`prisma/schema.prisma`, `prisma7.config.ts`, `lib/prisma.ts`, `.env`).

3\. \*\*Configuration Environnement\*\* : ajout de `DATABASE\_URL` dans `.env`.

4\. \*\*Synchronisation Schéma\*\* : `prisma db push` (une seule fois).

5\. \*\*Génération Client\*\* : `prisma generate --no-hints`.

6\. \*\*Scripts NPM\*\* : ajout des scripts (`db:generate`, `db:push`, `db:studio`, `db:pull`) dans `package.json`.



\---



\## 3. Harmoniser la DX de `dxg add db` avec `dxg add auth`



`dxg add auth` dispose d'un rendu terminal très propre et structuré. `dxg add db` doit adopter exactement la même structure visuelle et UX.



\### A. Bannière et statut Dry Run

\- Afficher en tête de l'`Operation Summary` lorsque `--dry-run` est actif :

&#x20; ```text

&#x20; DRY RUN — No changes were made

&#x20; ```

\- Adapter le message final de la commande :

&#x20; - En exécution réelle : `✓ Database setup complete! Provider: SQLite | Adapter: better-sqlite3 | Client: lib/prisma.ts`

&#x20; - En dry-run : `✓ Dry run complete! No changes were made. Provider: SQLite | Adapter: better-sqlite3`



\### B. Découpage de l'`Operation Summary`

Remplacer le bloc unique `Would run:` par des sections dédiées et lisibles, identiques à `dxg add auth` :



```text

◇ Operation Summary ──────────────────────────────────────────────────╮

│                                                                     │

│ DRY RUN — No changes were made                                      │

│                                                                     │

│ Detected:                                                           │

│   Package manager: pnpm                                             │

│   Existing Prisma setup: none                                       │

│                                                                     │

│ Created:                                                            │

│   + lib/prisma.ts                                                   │

│   + prisma/schema.prisma                                            │

│   + prisma7.config.ts                                               │

│                                                                     │

│ Environment:                                                        │

│   Action: appended                                                  │

│   Added: DATABASE\_URL                                               │

│                                                                     │

│ Scripts Added:                                                      │

│   + db:generate                                                     │

│   + db:push                                                         │

│   + db:studio                                                       │

│   + db:pull                                                         │

│                                                                     │

│ Commands Run: (ou "Commands Planned:" en dry-run)                   │

│   $ pnpm add @prisma/client @prisma/adapter-better-sqlite3 ...      │

│   $ pnpm add -D prisma @types/better-sqlite3                        │

│   $ prisma init --datasource-provider sqlite ...                    │

│   $ prisma db push                                                  │

│   $ prisma generate --no-hints                                      │

│                                                                     │

├─────────────────────────────────────────────────────────────────────╯

```



\### C. Nettoyage de `Next Steps`

\- Adapter les commandes au gestionnaire de paquets détecté (`pnpm`, `npm`, `yarn`, `bun`) sans commentaires superflus (`# or: pnpm dlx ...`).

\- Exemple attendu :

&#x20; ```text

&#x20; ◇ Next Steps ──────────────────────────────────╮

&#x20; │                                              │

&#x20; │ 1. Push schema to database:                  │

&#x20; │    pnpm db:push                              │

&#x20; │                                              │

&#x20; │ 2. Generate Prisma Client:                   │

&#x20; │    pnpm db:generate                          │

&#x20; │                                              │

&#x20; │ 3. Inspect your database in Prisma Studio:   │

&#x20; │    pnpm db:studio                            │

&#x20; │                                              │

&#x20; ├──────────────────────────────────────────────╯

&#x20; ```



\---



\## 4. Vérification du prérequis `db` dans `dxg add auth`



\### Problème actuel

`dxg add auth` peut être lancé sur un projet où `dxg add db` n'a pas encore été exécuté, et affiche `+ prisma/schema.prisma` dans `Created:`.



\### Comportement attendu

1\. \*\*Garde-fou au démarrage de `dxg add auth`\*\* :

&#x20;  - Lors de la phase `Inspection`, vérifier la présence de la configuration base de données générée par `dxg add db` (ex: `prisma/schema.prisma`, `prisma7.config.ts` et `lib/prisma.ts`).

&#x20;  - Si aucun setup DB n'est trouvé, interrompre proprement la commande avec un message d'erreur explicite indiquant le prérequis :

&#x20;    ```text

&#x20;    Error \[DXG\_ERR\_PREREQUISITE]: No database configuration found.

&#x20;    Please run `dxg add db` first before adding authentication.

&#x20;    ```

2\. \*\*Affichage dans l'`Operation Summary` de `dxg add auth`\*\* :

&#x20;  - Retirer `+ prisma/schema.prisma` de la section `Created:`.

&#x20;  - L'afficher dans une section `Modified:` (ex: `\~ prisma/schema.prisma`) et conserver la section `Schema:` (`Action: appended` / `Added: User, Session, Account, Verification, TwoFactor, VerificationContext`).



\---



\## Critères d'acceptation (Checklist de vérification)



\- \[ ] `dxg add db --dry-run` lance les prompts interactifs sans erreur de validation.

\- \[ ] `dxg add db --non-interactive` sans `--provider` retourne toujours `DXG\_ERR\_VALIDATION`.

\- \[ ] `dxg add db --non-interactive --provider sqlite --dry-run` affiche un résumé structuré sans doublon `prisma db push` et avec l'ordre logique respecté.

\- \[ ] `dxg add auth` sans `dxg add db` préalable bloque avec un message clair demandant d'exécuter `dxg add db` en premier.

\- \[ ] `dxg add auth` après `dxg add db` affiche `prisma/schema.prisma` comme modifié (`\~`) et non créé (`+`).

\- \[ ] `prisma7.config.ts` et les URLs de documentation existantes sont strictement inchangés.



