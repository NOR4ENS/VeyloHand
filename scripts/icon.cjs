// Generate a multi-resolution ICO from the same vector used in the app header.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const source = fs.readFileSync(path.join(root, 'src/renderer/veylohand.svg'), 'utf8');
  const svg = Buffer.from(source).toString('base64');
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  await win.loadURL('data:text/html,<html></html>');
  // The app header and native window share these assets. The EXE stays monochrome.
  const iconDir = path.join(root, 'src/renderer/icons');
  fs.mkdirSync(iconDir, { recursive: true });
  const palettes = {
    dark:   ['#102431', '#5fe2ce', '#408a86'],
    light:  ['#ebfffb', '#006f65', '#3a9187'],
    forest: ['#143425', '#b5e883', '#638c59'],
    gray:   ['#303030', '#dfdfdf', '#888888'],
  };
  for (const [theme, [tile, palm, edge]] of Object.entries(palettes)) {
    const variant = source.replace('stroke="#fff"', 'stroke="' + edge + '"')
      .replaceAll('"#fff"', '"' + palm + '"').replaceAll('"#000"', '"' + tile + '"');
    const data = Buffer.from(variant).toString('base64');
    const [image] = await win.webContents.executeJavaScript('(' + rasterize.toString() + ')(' + JSON.stringify(data) + ',[128])');
    fs.writeFileSync(path.join(iconDir, theme + '.png'), Buffer.from(image.split(',')[1], 'base64'));
  }
  const pngs = await win.webContents.executeJavaScript('(' + rasterize.toString() + ')(' + JSON.stringify(svg) + ',' + JSON.stringify(sizes) + ')');
  const { sidebar, headerArt } = await win.webContents.executeJavaScript('(' + render.toString() + ')(' + JSON.stringify(svg) + ')');
  writeBitmap('installerHeader.bmp', headerArt);
  writeBitmap('installerSidebar.bmp', sidebar);
  const buffers = pngs.map(data => Buffer.from(data.split(',')[1], 'base64'));
  fs.writeFileSync(path.join(iconDir, 'mono.png'), buffers[sizes.indexOf(128)]);
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, index) => {
    const pos = 6 + index * 16;
    header[pos] = header[pos + 1] = size % 256;
    header.writeUInt16LE(1, pos + 4);
    header.writeUInt16LE(32, pos + 6);
    header.writeUInt32LE(buffers[index].length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += buffers[index].length;
  });
  fs.writeFileSync(path.join(root, 'build/icon.ico'), Buffer.concat([header, ...buffers]));
  fs.writeFileSync(path.join(root, 'docs/icon.png'), buffers.at(-1));
  app.exit(0);
}).catch(err => { console.error(err); app.exit(1); });

async function rasterize(svg, sizes) {
  const image = new Image();
  image.src = 'data:image/svg+xml;base64,' + svg;
  await image.decode();
  return sizes.map(size => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    return canvas.toDataURL();
  });
}

async function render(svg) {
  const image = new Image();
  image.src = 'data:image/svg+xml;base64,' + svg;
  await image.decode();
  const art = document.createElement('canvas');
  art.width = 164;
  art.height = 314;
  const ctx = art.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 140, 314);
  gradient.addColorStop(0, '#080808');
  gradient.addColorStop(1, '#272727');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 164, 314);
  for (const radius of [74, 95, 116, 137, 158]) {
    ctx.strokeStyle = '#ffffff29';
    ctx.beginPath();
    ctx.arc(82, 142, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.drawImage(image, 32, 92, 100, 100);
  const sidebar = art.toDataURL();
  art.width = 150;
  art.height = 57;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 150, 57);
  ctx.drawImage(image, 94, 6, 45, 45);
  return { sidebar, headerArt: art.toDataURL() };
}

// NSIS uses 24-bit, bottom-up Windows bitmaps with 4-byte row padding.
function writeBitmap(name, url) {
  const image = nativeImage.createFromDataURL(url);
  const { width, height } = image.getSize();
  const src = image.toBitmap();
  const stride = (3 * width + 3) & ~3;
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt32LE(width, 18);
  bmp.writeUInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (width * y + x);
      src.copy(bmp, 54 + stride * (height - y - 1) + 3 * x, i, i + 3);
    }
  }
  fs.writeFileSync(path.join(root, 'build', name), bmp);
}
