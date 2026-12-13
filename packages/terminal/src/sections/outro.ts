import pc from "picocolors";
import type { OutroData } from "../types";

export class OutroRenderer {
  static format(data: OutroData): string {
    // Error case
    if (!data.success && data.customMessage) {
      return pc.red(data.customMessage);
    }

    // Helper to format a list or return "none"
    const formatList = (items?: string[]): string => {
      if (!items || items.length === 0) return pc.dim("none");
      return pc.cyan(items.join(", "));
    };

    const formatBool = (value: boolean): string =>
      value ? pc.green("yes") : pc.dim("no");

    // Dry-run case
    if (data.dryRun) {
      let message = pc.green("✓ Dry run complete!");
      message += "\n";

      if (data.generatorType === "database") {
        message += `Database provider: ${pc.cyan(data.databaseProvider ?? "unknown")}`;
        if (data.schemaStatus) {
          message += ` | Schema: ${data.schemaStatus === "created" ? pc.green("created") : pc.yellow("preserved")}`;
        }
        if (data.clientPath) {
          message += ` | Client: ${pc.cyan(data.clientPath)}`;
        }
      } else if (data.generatorType === "auth") {
        message += `Social providers: ${formatList(data.socialProviders)}`;
        message += ` | Plugins: ${formatList(data.plugins)}`;
        message += ` | Email: ${pc.cyan(data.emailProvider ?? "none")}`;
        message += ` | Middleware: ${formatBool(data.hasMiddleware ?? false)}`;
        message += ` | Email/Password: ${formatBool(data.hasEmailPassword ?? false)}`;
        if (data.hasEmailVerification !== undefined) {
          message += ` | Email verification: ${formatBool(data.hasEmailVerification)}`;
        }
      }
      return message;
    }

    // Success case
    if (data.generatorType === "database") {
      let message = pc.green("✓ Database setup complete!");
      message += "\n";
      message += `Provider: ${pc.cyan(data.databaseProvider ?? "unknown")}`;
      if (data.schemaStatus) {
        message += ` | Schema: ${data.schemaStatus === "created" ? pc.green("created") : pc.yellow("preserved")}`;
      }
      if (data.clientPath) {
        message += ` | Client: ${pc.cyan(data.clientPath)}`;
      }
      return message;
    } else if (data.generatorType === "auth") {
      let message = pc.green("✓ Auth setup complete!");
      message += "\n";
      message += `Social providers: ${formatList(data.socialProviders)}`;
      message += ` | Plugins: ${formatList(data.plugins)}`;
      message += ` | Email: ${pc.cyan(data.emailProvider ?? "none")}`;
      message += ` | Middleware: ${formatBool(data.hasMiddleware ?? false)}`;
      message += ` | Email/Password: ${formatBool(data.hasEmailPassword ?? false)}`;
      if (data.hasEmailVerification !== undefined) {
        message += ` | Email verification: ${formatBool(data.hasEmailVerification)}`;
      }
      return message;
    }

    // Fallback (should not happen)
    let message = pc.green("✓ Setup complete!");
    message += "\n";
    return message;
  }
}