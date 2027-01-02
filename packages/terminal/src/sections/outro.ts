import pc from 'picocolors';
import type { OutroData } from '../types';

export class OutroRenderer {
  static format(data: OutroData): string {
    // Error case first: failure always surfaces, even with a custom message.
    if (!data.success) {
      return pc.red(data.customMessage ?? 'Setup failed');
    }

    // Use customMessage when provided (contains detailed summary from generators)
    if (data.customMessage) {
      return data.customMessage;
    }

    // Dry-run: nothing to surface here, everything is in the Operation Summary
    if (data.dryRun) {
      return '';
    }

    // Fallback success - detailed config is in Operation Summary
    return pc.green('Setup complete!');
  }
}
