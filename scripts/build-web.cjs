const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Arch, Platform, build } = require('electron-builder');
const { name, version, productName } = require('../package.json');

// The stock template only checks archives found beside the installer. Apply the
// embedded x64 hash before extraction for downloaded and explicit files too.
function verificationInclude(dir) {
  const source = require.resolve('app-builder-lib/templates/nsis/include/installer.nsh');
  const template = fs.readFileSync(source, 'utf8');
  const extract = '!insertmacro extractUsing7za "$packageFile"';
  if (!template.includes(extract)) throw new Error('Review the updated NSIS extraction template');
  const check = [
    '!appendfile "embedded.sha512" "${APP_64_HASH}"',
    '${StdUtils.HashFile} $3 "SHA2-512" "$packageFile"',
    '${If} $3 != "${APP_64_HASH}"',
    '  MessageBox MB_OK|MB_ICONSTOP "VeyloHand package checksum mismatch." /SD IDOK',
    '  Abort',
    '${EndIf}',
    extract,
  ].join('\n');
  // NSIS resolves includes from its working directory first. Switch only after
  // loading the standard header, and keep the project's language selection.
  fs.writeFileSync(path.join(dir, 'installer.nsh'), template.replace(extract, check));
  const include = path.join(dir, 'web.nsh');
  fs.writeFileSync(include, [
    '!include "${BUILD_RESOURCES_DIR}\\installer.nsh"',
    '!ifndef BUILD_UNINSTALLER',
    '!macro customHeader',
    '  !addincludedir "' + path.dirname(path.dirname(source)) + '"',
    '  !cd "' + dir + '"',
    '!macroend',
    '!endif',
  ].join('\n'));
  return include;
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY || '';
  if (!/^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}\/(?!\.{1,2}$)[a-z0-9._-]{1,100}$/i.test(repository)) {
    throw new Error('Set GITHUB_REPOSITORY to owner/repository before building the web installer.');
  }
  const installer = `${productName}-${version}-WebSetup-x64.exe`;
  const archive = `${name}-${version}-x64.nsis.7z`;
  const appPackageUrl = `https://github.com/${repository}/releases/download/v${version}/${archive}`;
  const output = path.join(__dirname, '..', 'dist', 'nsis-web');
  fs.mkdirSync(output, { recursive: true });
  const dir = fs.mkdtempSync(path.join(output, '.build-'));
  try {
    await build({
      targets: Platform.WINDOWS.createTarget('nsis-web', Arch.x64),
      publish: 'never',
      config: {
        directories: { output: dir },
        nsisWeb: { artifactName: installer, appPackageUrl, include: verificationInclude(dir) },
      },
    });
    // The NSIS compiler emits this value only when it compiles the check.
    const expected = fs.readFileSync(path.join(dir, 'embedded.sha512'), 'ascii');
    const payload = createHash('sha512');
    let manifest = '';
    for (const file of [installer, archive]) {
      const hash = createHash('sha256');
      for await (const chunk of fs.createReadStream(path.join(dir, 'nsis-web', file))) {
        hash.update(chunk);
        if (file === archive) payload.update(chunk);
      }
      manifest += hash.digest('hex') + '  ' + file + '\n';
    }
    if (payload.digest('hex').toUpperCase() !== expected) throw new Error('Web package checksum mismatch');
    for (const file of [installer, archive]) {
      fs.renameSync(path.join(dir, 'nsis-web', file), path.join(output, file));
    }
    fs.writeFileSync(path.join(output, 'Web-SHA256SUMS.txt'), manifest);
    console.log(appPackageUrl);
    process.stdout.write(manifest);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exit(1); });
