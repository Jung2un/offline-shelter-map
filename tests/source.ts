import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
export const source = (name: string): string =>
  ts.transpileModule(readFileSync(join(process.cwd(), 'src', name + '.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
