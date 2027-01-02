// A small depth buffer lets a curled finger pass behind a knuckle, even
// with the hand edge-on. Only the projected bounds of one hand are shaded.
// The canvas is reused across hands, live frames and the video player.
const SIZE = 384;
let surface;

function makeSurface() {
  if (typeof OffscreenCanvas === 'undefined' || typeof ImageData === 'undefined') return null;
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx, image: new ImageData(SIZE, SIZE),
    depth: new Float32Array(SIZE * SIZE), nails: new Uint8Array(SIZE * SIZE) };
}

// Sweep a sphere with a linearly varying radius along a bone. For each
// covered pixel, the front surface belongs to an end cap or the tangent
// cone between them. Working in projected pixels keeps the test cheap.
function sweep({ depth, nails }, a, b, blend, nail) {
  const [x, y, z, r] = a, [bx, by, bz, br] = b;
  const u = bx - x, v = by - y, w = bz - z;
  const dr = br - r, k = u*u + v*v - dr*dr, length = k + w*w;
  const x0 = Math.ceil(Math.min(x-r, bx-br)), x1 = Math.max(x+r, bx+br);
  const y0 = Math.ceil(Math.min(y-r, by-br)), y1 = Math.max(y+r, by+br);
  for (let j = y0; j <= y1; ++j) {
    const dy = j - y;
    const start = r*r - dy*dy, end = br*br - (dy-v)*(dy-v);
    for (let i = x0; i <= x1; ++i) {
      const dx = i - x;
      const c = start - dx*dx, d = end - (dx-u)*(dx-u);
      let h = c >= 0 ? z + Math.sqrt(c) : -Infinity;
      if (d >= 0) h = Math.max(h, bz + Math.sqrt(d));
      const cross = u*dx + v*dy + r*dr;
      const discriminant = length * (cross*cross + k*c);
      if (length > 0 && discriminant > 0 && Math.abs(k) > 1e-7) {
        const hit = (w*cross + Math.sqrt(discriminant)) / k;
        const t = cross + w*hit;
        if (t > 0 && t < length) h = Math.max(h, z + hit);
      }
      const index = j * SIZE + i;
      const old = depth[index];
      if (h === -Infinity || h < old - blend) continue;
      // Round the seams between neighbours without inflating the silhouette.
      const seam = Math.max(0, blend - Math.abs(old - h));
      depth[index] = Math.max(old, h) + seam*seam / (4*blend);
      if (h >= old) nails[index] = nail;
    }
  }
}

// Shape parameters are in millimeters, tracker positions in meters.
const radii = [11.4, 9.6, 9.9, 9.1, 8.0];
const knuckleHeights = [24, 25, 29, 26, 25, 19, 16];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

function geometry({ center, chains, across, up, back }, project) {
  const local = (x, y, z, r) => project(center.map((c,i) =>
    c + (across[i]*x + up[i]*y + back[i]*z) / 1000), r);
  const shapes = [
    [local(-16,-66,0,16), local(16,-66,0,16), 6],
    [local(-15,-56,0,16), local(15,-56,0,16), 6],
  ];
  // Follow the metacarpals from the narrow wrist to the knuckles.
  // Intermediate sections fill the web between fingers.
  for (let i = 0; i < knuckleHeights.length; i++) {
    const x = i - 3;
    const y = knuckleHeights[i];
    shapes.push([local(x*5.8,-46,0,14), local(x*10,y,0,11.5), 8]);
  }
  // Thenar pad, outer heel of the palm, and the arch below the fingers.
  shapes.push([local(-13,-36,-5,15), local(-22,-10,-6,14), 7],
    [local(15,-34,-4,12), local(25,-5,-4,10), 6],
    [local(-30,20,-2,11), local(29,14,-2,10), 6]);
  chains.forEach((chain, finger) => {
    const r = radii[finger];
    const [a,b,c,d] = chain;
    if (!finger) {
      // The base of the thumb moves with opposition, including in a fist.
      shapes.push([project(a,14), project(b,13), 7], [local(-20,8,0,12), project(b,10), 6]);
    }
    const tip = d.map((v,i) => v + (c[i]-v) * 0.24);
    const points = [project(a,r*1.14), project(b,r*0.97), project(c,r*0.85), project(tip,r*0.79)];
    for (let i = finger ? 0 : 1; i < 3; i++) {
      const p = points[i], q = points[i+1];
      // Small hollows before each joint break up a cylindrical silhouette.
      const waist = p.map((v,j) => v + 0.67*(q[j] - v));
      waist[3] *= i === 2 ? 1 : 0.92;
      shapes.push([p,waist,2], [waist,q,2]);
    }
    // Nail plates follow the distal phalanx as it rolls into a fist.
    // Opposition turns the thumb nail toward the palm side of the hand.
    const axis = d.map((v,i) => v - c[i]);
    const along = dot(axis,up), bend = dot(axis,back), side = dot(axis,across);
    const normal = finger ? back.map((v,i) => along*v - bend*up[i])
      : across.map((v,i) => side*up[i] - along*v - Math.max(0,side)*back[i]);
    const lift = r*0.00028 / Math.max(1e-6,Math.hypot(...normal));
    const plate = t => project(c.map((v,i) => v + t*axis[i] + lift*normal[i]), r*0.60);
    shapes.push([plate(0.45),plate(0.71),0.6,1]);
  });
  return shapes;
}

// Recover smooth surface normals from depth. Creases and overlapping
// fingers shade one another, with a soft key at the upper left and a
// cool edge light. The band around the cuff uses the exact marker color.
function shade({ depth, image, nails }, width, height, wrist, mm, color) {
  const rgb = Number.parseInt(color.slice(1), 16);
  const r = rgb >> 16, g = rgb >> 8 & 255, b = rgb & 255;
  const data = image.data;
  const [ux,uy,uz,offset] = wrist;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = y * SIZE + x, i = 4*k, z = depth[k];
      if (z === -Infinity) {
        data[i+3] = 0;
        continue;
      }
      const along = (ux*x + uy*y + uz*z - offset) / mm;
      data[i+3] = 255;
      if (along < -60 && along > -66) {
        data[i] = r; data[i+1] = g; data[i+2] = b;
        continue;
      }
      const l = depth[k-1], t = depth[k-SIZE], right = depth[k+1], bottom = depth[k+SIZE];
      const nx = Math.min(3,z-right) - Math.min(3,z-l);
      const ny = Math.min(3,z-bottom) - Math.min(3,z-t);
      const norm = 1 / Math.sqrt(nx*nx + ny*ny + 4);
      const diffuse = Math.max(0, (1.43 - 0.41*nx - 0.57*ny)*norm);
      const shine = Math.max(0, (1.85 - 0.22*nx - 0.31*ny)*norm);
      const occlusion = Math.min(0.46, Math.max(0, Math.max(l,t,right,bottom) - z - 1.5) * 0.11);
      const light = Math.max(0.10, 0.33 + 0.67*diffuse - occlusion);
      const nail = nails[k];
      // Repeated squaring avoids a per-pixel call to pow for the specular term.
      const s2 = shine * shine, s4 = s2 * s2, s8 = s4 * s4;
      const gloss = ((22 + 30*nail) * s8*s8 + 28 * (1 - 2*norm)**2) * (1-occlusion);
      if (along < -55) {
        // Keep the rounded end opaque when looking straight down the wrist.
        data[i] = (21 + 0.22*r)*light + gloss + 8;
        data[i+1] = (28 + 0.22*g)*light + gloss + 13;
        data[i+2] = (34 + 0.22*b)*light + gloss + 20;
      } else {
        data[i] = (222 + 12*nail)*light + gloss + 21;
        data[i+1] = (153 + 34*nail)*light + gloss + 12;
        data[i+2] = (115 + 51*nail)*light + gloss + 14;
      }
    }
  }
}

export function drawHandModel(ctx, bones, color, camera, base) {
  surface ??= makeSurface();
  if (!surface) return false;
  const { center, up } = bones;
  const origin = [center[0], center[1]-base, center[2]];
  const [cx,cy] = camera.project(origin);
  const d = camera.depth(origin);
  const dx = camera.unproject([cx+1,cy],d).map((v,i) => v-origin[i]);
  const dy = camera.unproject([cx,cy+1],d).map((v,i) => v-origin[i]);
  const scale = 1 / Math.hypot(...dx);
  const zoom = Math.min(1.5, 1350 / scale);
  const mm = zoom * scale / 1000;
  const project = ([x,y,z],radius) => {
    const p = [x,y-base,z], [u,v] = camera.project(p);
    return [u*zoom,v*zoom,(camera.depth(p)-d)*scale*zoom,radius*mm];
  };
  const shapes = geometry(bones,project);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [a,b] of shapes) {
    for (const [x,y,,r] of [a,b]) {
      x0 = Math.min(x0,x-r); x1 = Math.max(x1,x+r);
      y0 = Math.min(y0,y-r); y1 = Math.max(y1,y+r);
    }
  }
  x0 = Math.floor(x0)-2; y0 = Math.floor(y0)-2;
  const w = Math.ceil(x1)-x0+3, h = Math.ceil(y1)-y0+3;
  if (!(w > 0 && h > 0 && w <= SIZE && h <= SIZE)) return false;
  // Filtering a fractional drawImage crop also samples the next texel.
  // Overwrite that border so a previous, larger hand cannot bleed through.
  const uploadW = Math.min(w + 1, SIZE), uploadH = Math.min(h + 1, SIZE);
  surface.depth.fill(-Infinity, 0, SIZE*uploadH);
  const relative = ([x,y,z,r]) => [x-x0,y-y0,z,r];
  for (const [a,b,blend,nail = 0] of shapes) sweep(surface,relative(a),relative(b),blend*mm,nail);
  const ux = dot(dx,up)*scale, uy = dot(dy,up)*scale;
  const dz = camera.unproject([cx,cy],d+1).map((v,i) => v-origin[i]);
  const uz = dot(dz,up);
  const wrist = [ux,uy,uz,ux*(cx*zoom-x0)+uy*(cy*zoom-y0)];
  shade(surface, uploadW, uploadH, wrist, mm, color);
  surface.ctx.putImageData(surface.image, 0, 0, 0, 0, uploadW, uploadH);
  ctx.drawImage(surface.canvas, 0, 0, w, h, x0/zoom, y0/zoom, w/zoom, h/zoom);
  return true;
}
