import pc from 'picocolors';

export function formatCommand(pm: string, cmd: string): string {
  return `$ ${pm} ${cmd}`;
}

export function formatEnvLine(key: string, value: string): string {
  return pc.cyan(`${key}="${value}"`);
}

export function formatStepNumber(n: number): string {
  return pc.bold(`${n}.`);
}

export function formatTip(text: string): string {
  return pc.dim(text);
}

export function formatDocsLink(url: string): string {
  return pc.dim(`Docs: ${url}`);
}
