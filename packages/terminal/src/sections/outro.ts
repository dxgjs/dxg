import pc from "picocolors";
import type { OutroData } from "../types";

export class OutroRenderer {
  static format(data: OutroData): string {
    // Error case first: failure always surfaces, even with a custom message.
    if (!data.success) {
      return pc.red(data.customMessage ?? "Setup failed");
    }

    // Dry-run case - simple message, detailed config is in Operation Summary
    if (data.dryRun) {
      return pc.green("✓ Dry run complete!");
    }

    // Use customMessage when provided (contains detailed summary from generators)
    if (data.customMessage) {
      return data.customMessage;
    }

    // Success case - simple message, detailed config is in Operation Summary
    if (data.generatorType === "database") {
      return pc.green("✓ Database setup complete!");
    } else if (data.generatorType === "auth") {
      return pc.green("✓ Auth setup complete!");
    }

    // Fallback (should not happen)
    return pc.green("✓ Setup complete!");
  }
}
