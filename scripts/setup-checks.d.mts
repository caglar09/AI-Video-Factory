export interface SetupOptions {
  nodeVersion?: string;
  platform?: string;
  cwd?: string;
  exists?: (path: string) => boolean;
  copy?: (from: string, to: string) => void;
  run?: (command: string, args: string[], options: { cwd: string; encoding: string; stdio: string; shell: boolean }) => { status: number | null; error?: Error };
  print?: (message: string) => void;
}

export function runSetup(options?: SetupOptions): number;
