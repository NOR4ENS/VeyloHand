const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { version, build } = require('../package.json');

async function main() {
  const output = path.join(__dirname, '..', 'dist');
  const entries = [];
  for (const target of [build.portable, build.nsis]) {
    const name = target.artifactName.replace('${version}', version);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(path.join(output, name))) hash.update(chunk);
    entries.push(hash.digest('hex') + '  ' + name);
  }
  const manifest = entries.join('\n') + '\n';
  fs.writeFileSync(path.join(output, 'SHA256SUMS.txt'), manifest);
  process.stdout.write(manifest);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
