const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');
exports.source = (name) =>
  ts.transpileModule(readFileSync(join(__dirname, '..', 'src', name + '.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
