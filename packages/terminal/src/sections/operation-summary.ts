import pc from "picocolors";
import type { OperationSummaryData } from "../types";

export class OperationSummaryRenderer {
  static format(data: OperationSummaryData): string[] {
    const lines: string[] = [];

    // Detected section - show package manager first, then conditional detections based on generator type
    lines.push(pc.bold("Detected:"));
    lines.push(
      `  Package manager: ${pc.cyan(data.packageManager || "unknown")}`,
    );

    const generatorType = data.generatorType ?? "database";

    if (generatorType === "database") {
      // For dxg add db: show Prisma setup, only show auth setup if actually detected (not "none")
      const prismaSetup = data.prismaSetup ?? "none";
      lines.push(`  Existing Prisma setup: ${pc.cyan(prismaSetup)}`);
      if (data.detected && data.detected !== "none") {
        lines.push(`  Existing auth setup: ${pc.cyan(data.detected)}`);
      }
    } else if (generatorType === "auth") {
      // For dxg add auth: show both auth setup and Prisma setup
      lines.push(`  Existing auth setup: ${pc.cyan(data.detected || "none")}`);
      const prismaSetup = data.prismaSetup ?? "none";
      lines.push(`  Existing Prisma setup: ${pc.cyan(prismaSetup)}`);
    }

    lines.push("");

    // Requested section - show detailed auth options for auth generator
    if (generatorType === "auth") {
      lines.push(pc.bold("Requested:"));

      // Social providers
      const socialProviders = data.socialProviders ?? [];
      if (socialProviders.length > 0) {
        lines.push(
          `  Social providers: ${pc.cyan(socialProviders.join(", "))}`,
        );
      } else {
        lines.push(`  Social providers: ${pc.dim("none")}`);
      }

      // Plugins
      const plugins = data.plugins ?? [];
      if (plugins.length > 0) {
        lines.push(`  Plugins: ${pc.cyan(plugins.join(", "))}`);
      } else {
        lines.push(`  Plugins: ${pc.dim("none")}`);
      }

      // Email provider
      const emailProvider = data.emailProvider ?? "none";
      lines.push(`  Email provider: ${pc.cyan(emailProvider)}`);

      // Middleware
      const hasMiddleware = data.hasMiddleware ?? false;
      lines.push(
        `  Middleware: ${hasMiddleware ? pc.green("yes") : pc.dim("no")}`,
      );

      // Email/Password
      const hasEmailPassword = data.hasEmailPassword ?? false;
      lines.push(
        `  Email/Password: ${hasEmailPassword ? pc.green("yes") : pc.dim("no")}`,
      );

      // Email verification
      if (data.hasEmailVerification !== undefined) {
        lines.push(
          `  Email verification: ${data.hasEmailVerification ? pc.green("yes") : pc.dim("no")}`,
        );
      }

      lines.push("");
    } else {
      // Requested section - show detailed db options for db generator
      lines.push(pc.bold("Requested:"));

      // Database generator - detailed requested section
      const requested = Array.isArray(data.requested)
        ? data.requested.join(", ")
        : data.requested;
      lines.push(`  Database provider: ${pc.cyan(requested)}`);

      // Prisma skills
      const installSkills = data.installPrismaSkills ?? false;
      lines.push(
        `  Prisma agent skills: ${installSkills ? pc.green("yes") : pc.dim("no")}`,
      );

      // Database scripts mode
      const dbScripts = data.databaseScripts ?? "recommended";
      lines.push(`  Database scripts: ${pc.cyan(dbScripts)}`);

      // Database URL configured
      const hasDbUrl = data.hasDatabaseUrl ?? false;
      lines.push(
        `  Database URL: ${hasDbUrl ? pc.green("configured") : pc.dim("not configured")}`,
      );

      // Helper path
      if (data.helperPath) {
        lines.push(`  Client helper: ${pc.cyan(data.helperPath)}`);
      }

      lines.push("");
    }

    // Created files with + icon
    if (data.created.length > 0) {
      lines.push(pc.bold("Created:"));
      for (const file of data.created) {
        lines.push(`  ${pc.green("+")} ${pc.cyan(file)}`);
      }
      lines.push("");
    }

    // Updated files
    if (data.updated.length > 0) {
      lines.push(pc.bold("Updated:"));
      for (const file of data.updated) {
        lines.push(`  ${pc.yellow("~")} ${pc.cyan(file)}`);
      }
      lines.push("");
    }

    // Schema - show Action and models
    if (data.schemaAction !== "skipped") {
      lines.push(pc.bold("Schema:"));
      const actionLabel =
        data.schemaAction === "created" ? "created" : data.schemaAction;
      lines.push(`  Action: ${pc.cyan(actionLabel)}`);
      if (data.addedModels && data.addedModels.length > 0) {
        lines.push(`  Added: ${pc.green(data.addedModels.join(", "))}`);
      }
      if (data.updatedModels && data.updatedModels.length > 0) {
        lines.push(`  Modified: ${pc.yellow(data.updatedModels.join(", "))}`);
      }
      if (data.preservedModels && data.preservedModels.length > 0) {
        lines.push(`  Preserved: ${pc.dim(data.preservedModels.join(", "))}`);
      }
      lines.push("");
    }

    // Environment - show Action
    if (data.envAction !== "skipped") {
      lines.push(pc.bold("Environment:"));
      lines.push(`  Action: ${pc.cyan(data.envAction)}`);
      lines.push("");
    }

    // Scripts Added
    if (data.scriptsAdded.length > 0) {
      lines.push(pc.bold("Scripts Added:"));
      for (const script of data.scriptsAdded) {
        lines.push(`  ${pc.green("+")} ${pc.cyan(script)}`);
      }
      lines.push("");
    }

    // Commands Run with $ prefix (avoid double $)
    if (data.commandsRun.length > 0) {
      lines.push(pc.bold("Commands Run:"));
      for (const cmd of data.commandsRun) {
        // Strip any leading $ or $ $ from the command
        const cleanCmd = cmd.replace(/^\$+\s*/, "");
        lines.push(`  ${pc.cyan("$")} ${pc.cyan(cleanCmd)}`);
      }
      lines.push("");
    }

    // Skipped
    if (data.skipped.length > 0) {
      lines.push(pc.bold("Skipped:"));
      for (const file of data.skipped) {
        lines.push(`  ${pc.dim("-")} ${pc.dim(file)}`);
      }
      lines.push("");
    }

    // Conflicts
    if (data.conflicts.length > 0) {
      lines.push(pc.bold("Conflicts:"));
      for (const file of data.conflicts) {
        lines.push(`  ${pc.red("!")} ${pc.red(file)}`);
      }
      lines.push("");
    }

    // Errors
    if (data.errors.length > 0) {
      lines.push(pc.bold("Errors:"));
      for (const error of data.errors) {
        lines.push(`  ${pc.red("✗")} ${pc.red(error)}`);
      }
      lines.push("");
    }

    // Warnings
    if (data.warnings.length > 0) {
      lines.push(pc.bold("Warnings:"));
      for (const warning of data.warnings) {
        lines.push(`  ${pc.yellow("⚠")} ${pc.yellow(warning)}`);
      }
      lines.push("");
    }

    return lines;
  }
}
