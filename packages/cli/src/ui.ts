import chalk from 'chalk';
import figlet from 'figlet';
import boxen from 'boxen';

export const theme = {
  primary: chalk.hex('#00D8FF'), // Cyan-ish
  secondary: chalk.hex('#BF40BF'), // Purple
  success: chalk.green,
  warning: chalk.yellow,
  error: chalk.red,
  info: chalk.blue,
  dim: chalk.gray,
  bold: chalk.bold,
};

export function printBanner() {
  const title = figlet.textSync('RUNE', {
    font: 'ANSI Shadow',
    horizontalLayout: 'full',
  });

  const tagline = theme.dim('Deterministic Policy Specification Language');
  const version = theme.secondary('v0.1.0');

  console.log(
    boxen(`${theme.primary(title)}\n\n${tagline}\n${version}`, {
      padding: 1,
      margin: 1,
      borderStyle: 'round',
      borderColor: 'cyan',
      float: 'center',
    })
  );
}

export function printSection(title: string) {
  console.log(`\n${theme.bold.underline(title)}\n`);
}

export function printSuccess(message: string) {
  console.log(`${theme.success('✔')} ${message}`);
}

export function printError(message: string, error?: any) {
  console.error(`${theme.error('✖')} ${message}`);
  if (error) {
    if (error instanceof Error) {
      console.error(theme.dim(error.stack || error.message));
    } else {
      console.error(theme.dim(String(error)));
    }
  }
}

export function printInfo(message: string) {
  console.log(`${theme.info('ℹ')} ${message}`);
}

export function printWarning(message: string) {
  console.log(`${theme.warning('⚠')} ${message}`);
}

export function printkv(key: string, value: string | number | boolean) {
  console.log(`${theme.dim(key.padEnd(20))} ${theme.primary(String(value))}`);
}

export function formatExplanation(text: string): string {
  // Common keywords
  const keywords = [
    "when", "then", "otherwise", "and", "or", // English
    "quando", "então", "caso contrário", "e", "ou" // Portuguese
  ];
  
  // Headers
  const headers = [
    "Policy for", "Version", "Inputs", "Initial state", "Logic", "Terminals", "Execution Trace", // English
    "Política", "Versão", "Entradas", "Estado inicial", "Lógica", "Terminais", "Rastro de Execução" // Portuguese
  ];

  // Transition verbs
  const transitions = [
    "transition to", "ir para"
  ];

  let formatted = text;

  // Highlight Headers
  headers.forEach(h => {
    const regex = new RegExp(`^${h}:`, 'gm');
    formatted = formatted.replace(regex, match => theme.bold.cyan(match));
    // Also handle "State " header in logic
    formatted = formatted.replace(/^State "(.+)"/gm, (_, p1) => `${theme.bold.blue("State")} "${theme.warning(p1)}"`);
    formatted = formatted.replace(/^Estado "(.+)"/gm, (_, p1) => `${theme.bold.blue("Estado")} "${theme.warning(p1)}"`);
  });

  // Highlight Keywords
  keywords.forEach(k => {
    const regex = new RegExp(`\\b${k}\\b`, 'g');
    formatted = formatted.replace(regex, match => theme.secondary(match));
  });

  // Highlight Transitions
  transitions.forEach(t => {
    const regex = new RegExp(`\\b${t}\\b`, 'g');
    formatted = formatted.replace(regex, match => `${theme.bold(match)} ${theme.bold("➜")}`);
  });

  // Highlight Values/Types in parenthesis e.g. (number) or (60)
  formatted = formatted.replace(/\(([^)]+)\)/g, (_, p1) => `(${theme.info(p1)})`);

  // Highlight Terminals
  formatted = formatted.replace(/\b(pass|fail|passou|falhou)\b/g, (match) => {
    if (match.startsWith("pass")) return theme.success(match);
    if (match.startsWith("fail") || match.startsWith("falh")) return theme.error(match);
    return match;
  });

  // Highlight Bullets
  formatted = formatted.replace(/^\s*-\s/gm, match => theme.dim(match));

  return formatted;
}

export function printBoxed(title: string, content: string) {
  console.log(boxen(content, {
    title: title,
    titleAlignment: 'center',
    padding: 1,
    margin: 1,
    borderStyle: 'round',
    borderColor: 'cyan',
  }));
}
