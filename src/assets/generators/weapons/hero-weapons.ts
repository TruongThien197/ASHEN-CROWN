import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { HERO_MATERIAL_SLOT, type HeroMaterialSet } from '../../materials/procedural-pbr';

export type WeaponLodLevel = 0 | 1 | 2;

export interface GeneratedWeaponAsset {
  readonly id: 'AC-WPN-SWORD' | 'AC-WPN-SHIELD';
  readonly root: TransformNode;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly triangleCounts: readonly [number, number, number];
  setLod(level: WeaponLodLevel): void;
  setWireframe(enabled: boolean): void;
  dispose(): void;
}

interface SubMeshGroup {
  readonly materialIndex: number;
  readonly indices: number[];
}

class WeaponGeometryBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  private readonly groups = new Map<number, SubMeshGroup>();

  private getGroup(materialIndex: number): SubMeshGroup {
    let g = this.groups.get(materialIndex);
    if (!g) {
      g = { materialIndex, indices: [] };
      this.groups.set(materialIndex, g);
    }
    return g;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    return idx;
  }

  /**
   * Adds a triangle verified against `outwardHint` using Babylon's left-handed
   * `VertexData.ComputeNormals` sign convention (`(p1 - p0) x (p2 - p0)` negated).
   */
  addTriangleOutward(
    materialIndex: number,
    a: number,
    b: number,
    c: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    const ax = this.positions[a * 3] ?? 0;
    const ay = this.positions[a * 3 + 1] ?? 0;
    const az = this.positions[a * 3 + 2] ?? 0;
    const bx = this.positions[b * 3] ?? 0;
    const by = this.positions[b * 3 + 1] ?? 0;
    const bz = this.positions[b * 3 + 2] ?? 0;
    const cx = this.positions[c * 3] ?? 0;
    const cy = this.positions[c * 3 + 1] ?? 0;
    const cz = this.positions[c * 3 + 2] ?? 0;

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;

    // Babylon left-handed ComputeNormals computes -(e1 x e2) = e2 x e1
    const nx = e2y * e1z - e2z * e1y;
    const ny = e2z * e1x - e2x * e1z;
    const nz = e2x * e1y - e2y * e1x;

    const dot = nx * hx + ny * hy + nz * hz;
    const group = this.getGroup(materialIndex);
    if (dot >= 0) {
      group.indices.push(a, b, c);
    } else {
      group.indices.push(a, c, b);
    }
  }

  addQuadOutward(
    materialIndex: number,
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    hx: number,
    hy: number,
    hz: number,
  ): void {
    this.addTriangleOutward(materialIndex, v00, v10, v11, hx, hy, hz);
    this.addTriangleOutward(materialIndex, v00, v11, v01, hx, hy, hz);
  }

  addLoftTube(
    materialIndex: number,
    rings: readonly (readonly { x: number; y: number; z: number; u: number; v: number }[])[],
    closedEnds = true,
  ): void {
    if (rings.length < 2) return;
    const ringIndices: number[][] = [];
    const ringCenters: { x: number; y: number; z: number }[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v));
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = ring.length > 0 ? 1 / ring.length : 1;
      ringIndices.push(idxs);
      ringCenters.push({ x: cx * inv, y: cy * inv, z: cz * inv });
    }

    for (let r = 0; r < ringIndices.length - 1; r += 1) {
      const r0 = ringIndices[r];
      const r1 = ringIndices[r + 1];
      const c0 = ringCenters[r];
      const c1 = ringCenters[r + 1];
      if (!r0 || !r1 || !c0 || !c1 || r0.length !== r1.length) continue;

      const midX = (c0.x + c1.x) * 0.5;
      const midY = (c0.y + c1.y) * 0.5;
      const midZ = (c0.z + c1.z) * 0.5;
      const count = r0.length;

      for (let i = 0; i < count; i += 1) {
        const next = (i + 1) % count;
        const a = r0[i] ?? 0;
        const b = r0[next] ?? 0;
        const c = r1[next] ?? 0;
        const d = r1[i] ?? 0;
        const qx =
          ((this.positions[a * 3] ?? 0) +
            (this.positions[b * 3] ?? 0) +
            (this.positions[c * 3] ?? 0) +
            (this.positions[d * 3] ?? 0)) *
          0.25;
        const qy =
          ((this.positions[a * 3 + 1] ?? 0) +
            (this.positions[b * 3 + 1] ?? 0) +
            (this.positions[c * 3 + 1] ?? 0) +
            (this.positions[d * 3 + 1] ?? 0)) *
          0.25;
        const qz =
          ((this.positions[a * 3 + 2] ?? 0) +
            (this.positions[b * 3 + 2] ?? 0) +
            (this.positions[c * 3 + 2] ?? 0) +
            (this.positions[d * 3 + 2] ?? 0)) *
          0.25;

        this.addQuadOutward(materialIndex, a, b, c, d, qx - midX, qy - midY, qz - midZ);
      }
    }

    if (closedEnds) {
      const firstRing = ringIndices[0];
      const secondRing = ringIndices[1];
      const c0 = ringCenters[0];
      const c1 = ringCenters[1];
      if (firstRing && secondRing && c0 && c1) {
        const cap0 = this.addVertex(c0.x, c0.y, c0.z, 0.5, 0.5);
        const hx = c0.x - c1.x;
        const hy = c0.y - c1.y;
        const hz = c0.z - c1.z;
        for (let i = 0; i < firstRing.length; i += 1) {
          const next = (i + 1) % firstRing.length;
          this.addTriangleOutward(
            materialIndex,
            cap0,
            firstRing[i] ?? 0,
            firstRing[next] ?? 0,
            hx,
            hy,
            hz,
          );
        }
      }

      const lastIdx = ringIndices.length - 1;
      const lastRing = ringIndices[lastIdx];
      const prevRing = ringIndices[lastIdx - 1];
      const cLast = ringCenters[lastIdx];
      const cPrev = ringCenters[lastIdx - 1];
      if (lastRing && prevRing && cLast && cPrev) {
        const cap1 = this.addVertex(cLast.x, cLast.y, cLast.z, 0.5, 0.5);
        const hx = cLast.x - cPrev.x;
        const hy = cLast.y - cPrev.y;
        const hz = cLast.z - cPrev.z;
        for (let i = 0; i < lastRing.length; i += 1) {
          const next = (i + 1) % lastRing.length;
          this.addTriangleOutward(
            materialIndex,
            cap1,
            lastRing[i] ?? 0,
            lastRing[next] ?? 0,
            hx,
            hy,
            hz,
          );
        }
      }
    }
  }

  buildMesh(scene: Scene, name: string, materials: HeroMaterialSet): { mesh: Mesh; tris: number } {
    const mergedIndices: number[] = [];
    const subMeshSpecs: { materialIndex: number; indexStart: number; indexCount: number }[] = [];

    const sortedGroups = [...this.groups.values()].sort(
      (a, b) => a.materialIndex - b.materialIndex,
    );
    for (const g of sortedGroups) {
      if (g.indices.length === 0) continue;
      subMeshSpecs.push({
        materialIndex: g.materialIndex,
        indexStart: mergedIndices.length,
        indexCount: g.indices.length,
      });
      for (const idx of g.indices) {
        mergedIndices.push(idx);
      }
    }

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, mergedIndices, normals);

    const vertexData = new VertexData();
    vertexData.positions = this.positions;
    vertexData.normals = normals;
    vertexData.uvs = this.uvs;
    vertexData.indices = mergedIndices;

    const mesh = new Mesh(name, scene);
    vertexData.applyToMesh(mesh, false);
    mesh.material = materials.multiMaterial;
    mesh.subMeshes = [];
    const totalVerts = this.positions.length / 3;
    for (const spec of subMeshSpecs) {
      new SubMesh(spec.materialIndex, 0, totalVerts, spec.indexStart, spec.indexCount, mesh);
    }

    return { mesh, tris: mergedIndices.length / 3 };
  }
}

function buildSwordLodMesh(
  scene: Scene,
  materials: HeroMaterialSet,
  name: string,
  lod: WeaponLodLevel,
): { mesh: Mesh; tris: number } {
  const b = new WeaponGeometryBuilder();
  const bladeSegments = lod === 0 ? 18 : lod === 1 ? 10 : 5;
  const radialSegs = lod === 0 ? 12 : lod === 1 ? 8 : 6;

  // 1. Beveled diamond-fuller blade (y = 0.12 to 0.91 -> total sword -0.14..0.91 = 1.05m)
  const bladeRings: { x: number; y: number; z: number; u: number; v: number }[][] = [];
  for (let i = 0; i <= bladeSegments; i += 1) {
    const t = i / bladeSegments;
    const y = 0.12 + t * 0.77;
    // Ricasso near guard, then graceful taper into spear tip
    const ricassoFlare = t < 0.08 ? 1.0 + (0.08 - t) * 1.4 : 1.0;
    const widthTaper =
      t < 0.8 ? 1.0 - t * 0.32 : (1.0 - 0.8 * 0.32) * (1.0 - ((t - 0.8) / 0.2) * 0.88);
    const halfW = 0.028 * ricassoFlare * widthTaper;
    const spineZ = 0.0068 * (1.0 - t * 0.55);
    const fullerRidgeX = halfW * 0.36;
    const fullerValleyZ = t < 0.72 ? spineZ * 0.45 : spineZ * 0.88;

    const ring = [
      { x: halfW, y, z: 0, u: 0.0, v: t },
      { x: fullerRidgeX, y, z: spineZ, u: 0.25, v: t },
      { x: 0, y, z: fullerValleyZ, u: 0.5, v: t },
      { x: -fullerRidgeX, y, z: spineZ, u: 0.75, v: t },
      { x: -halfW, y, z: 0, u: 1.0, v: t },
      { x: -fullerRidgeX, y, z: -spineZ, u: 0.75, v: t },
      { x: 0, y, z: -fullerValleyZ, u: 0.5, v: t },
      { x: fullerRidgeX, y, z: -spineZ, u: 0.25, v: t },
    ];
    bladeRings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, bladeRings, false);

  // Forged sharp tip pyramid (y = 0.89 -> 0.91)
  const lastBladeRing = bladeRings[bladeRings.length - 1];
  if (lastBladeRing) {
    const baseIdxs = lastBladeRing.map((p) => b.addVertex(p.x, p.y, p.z, p.u, p.v));
    const tipIdx = b.addVertex(0, 0.91, 0, 0.5, 1);
    for (let i = 0; i < baseIdxs.length; i += 1) {
      const next = (i + 1) % baseIdxs.length;
      const p0 = lastBladeRing[i];
      const p1 = lastBladeRing[next];
      if (!p0 || !p1) continue;
      b.addTriangleOutward(
        HERO_MATERIAL_SLOT.STEEL,
        baseIdxs[i] ?? 0,
        baseIdxs[next] ?? 0,
        tipIdx,
        (p0.x + p1.x) * 0.5,
        0.02,
        (p0.z + p1.z) * 0.5,
      );
    }
  }

  // 2. Arched Crown-Tine Crossguard (y = 0.085..0.125, span X = -0.11..+0.11)
  const guardSegs = lod === 0 ? 12 : lod === 1 ? 8 : 4;
  const guardRings: { x: number; y: number; z: number; u: number; v: number }[][] = [];
  for (let i = 0; i <= guardSegs; i += 1) {
    const u = i / guardSegs;
    const s = u * 2 - 1; // [-1, 1]
    const x = s * 0.11;
    const archY = 0.098 + Math.pow(Math.abs(s), 1.7) * 0.032;
    const halfH = 0.013 * (1 - Math.abs(s) * 0.35);
    const halfZ = 0.016 * (1 - Math.abs(s) * 0.3);
    guardRings.push([
      { x, y: archY + halfH, z: 0, u, v: 0 },
      { x, y: archY, z: halfZ, u, v: 0.25 },
      { x, y: archY - halfH, z: 0, u, v: 0.5 },
      { x, y: archY, z: -halfZ, u, v: 0.75 },
    ]);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, guardRings, true);

  // 3 split crown-tine accents on crossguard (left flare, central gothic collar tine, right flare)
  const tines: readonly { x0: number; y0: number; x1: number; y1: number; w: number }[] = [
    { x0: 0, y0: 0.108, x1: 0, y1: 0.155, w: 0.012 },
    { x0: -0.092, y0: 0.122, x1: -0.118, y1: 0.158, w: 0.008 },
    { x0: 0.092, y0: 0.122, x1: 0.118, y1: 0.158, w: 0.008 },
  ];
  for (const tine of tines) {
    const tRings = [0, 0.5, 1.0].map((t) => {
      const x = tine.x0 + (tine.x1 - tine.x0) * t;
      const y = tine.y0 + (tine.y1 - tine.y0) * t;
      const rx = tine.w * (1 - t * 0.75);
      const rz = 0.014 * (1 - t * 0.65);
      return [
        { x: x + rx, y, z: 0, u: 0, v: t },
        { x, y, z: rz, u: 0.25, v: t },
        { x: x - rx, y, z: 0, u: 0.5, v: t },
        { x, y, z: -rz, u: 0.75, v: t },
      ];
    });
    b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, tRings, true);
  }

  // 3. Fluted Leather-Wrapped Grip (y = -0.072..+0.088)
  const gripSegs = lod === 0 ? 8 : lod === 1 ? 5 : 3;
  const gripRings: { x: number; y: number; z: number; u: number; v: number }[][] = [];
  for (let i = 0; i <= gripSegs; i += 1) {
    const t = i / gripSegs;
    const y = -0.072 + t * 0.16;
    const swell = 1.0 + 0.18 * Math.sin(Math.PI * t) + (i % 2 === 1 && lod === 0 ? 0.08 : 0);
    const rx = 0.0135 * swell;
    const rz = 0.0165 * swell;
    const ring = [];
    for (let k = 0; k < radialSegs; k += 1) {
      const ang = (k / radialSegs) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * rx,
        y,
        z: Math.sin(ang) * rz,
        u: k / radialSegs,
        v: t,
      });
    }
    gripRings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.LEATHER, gripRings, true);

  // 4. Faceted Teardrop/Crown Pommel (y = -0.14.. -0.072)
  const pommelSegs = lod === 0 ? 5 : 3;
  const pommelProfiles = [
    { y: -0.14, rx: 0.005, rz: 0.005 },
    { y: -0.125, rx: 0.022, rz: 0.019 },
    { y: -0.104, rx: 0.026, rz: 0.021 },
    { y: -0.085, rx: 0.018, rz: 0.017 },
    { y: -0.072, rx: 0.014, rz: 0.016 },
  ];
  const pommelRings = [];
  const pStep = lod === 2 ? 2 : 1;
  for (let i = 0; i < pommelProfiles.length; i += pStep) {
    const prof = pommelProfiles[i];
    if (!prof) continue;
    const ring = [];
    const sides = Math.max(6, Math.min(8, radialSegs));
    for (let k = 0; k < sides; k += 1) {
      const ang = (k / sides) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * prof.rx,
        y: prof.y,
        z: Math.sin(ang) * prof.rz,
        u: k / sides,
        v: i / pommelSegs,
      });
    }
    pommelRings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, pommelRings, true);

  return b.buildMesh(scene, name, materials);
}

function buildShieldLodMesh(
  scene: Scene,
  materials: HeroMaterialSet,
  name: string,
  lod: WeaponLodLevel,
): { mesh: Mesh; tris: number } {
  const b = new WeaponGeometryBuilder();
  const cols = lod === 0 ? 12 : lod === 1 ? 8 : 4;
  const rows = lod === 0 ? 14 : lod === 1 ? 8 : 5;

  // Curved beveled heater shield (height 0.65m: y = -0.325 .. +0.325, width 0.48m)
  const heaterHalfWidth = (v: number): number => {
    if (v < 0.58) {
      return 0.018 + 0.222 * Math.pow(v / 0.58, 0.72);
    }
    return 0.24 - (v - 0.58) * 0.04;
  };
  const curveZ = (nx: number): number => 0.042 * (1 - nx * nx) - 0.012;

  const frontVerts: number[][] = [];
  const backVerts: number[][] = [];

  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const hw = heaterHalfWidth(v);
    const fRow: number[] = [];
    const bRow: number[] = [];
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const nx = u * 2 - 1;
      const x = nx * hw;
      const topArch = v > 0.85 ? (1 - nx * nx) * 0.02 * ((v - 0.85) / 0.15) : 0;
      const y = -0.325 + v * 0.63 + topArch;
      const zFront = curveZ(nx) + 0.012;
      const zBack = curveZ(nx) - 0.012;
      fRow.push(b.addVertex(x, y, zFront, u, v));
      bRow.push(b.addVertex(x, y, zBack, u, v));
    }
    frontVerts.push(fRow);
    backVerts.push(bRow);
  }

  // Front steel plate & back leather lining
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const f00 = frontVerts[r]?.[c] ?? 0;
      const f10 = frontVerts[r]?.[c + 1] ?? 0;
      const f11 = frontVerts[r + 1]?.[c + 1] ?? 0;
      const f01 = frontVerts[r + 1]?.[c] ?? 0;
      const isBorder = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
      b.addQuadOutward(
        isBorder ? HERO_MATERIAL_SLOT.TRIM : HERO_MATERIAL_SLOT.STEEL,
        f00,
        f10,
        f11,
        f01,
        0,
        0,
        1,
      );

      const b00 = backVerts[r]?.[c] ?? 0;
      const b10 = backVerts[r]?.[c + 1] ?? 0;
      const b11 = backVerts[r + 1]?.[c + 1] ?? 0;
      const b01 = backVerts[r + 1]?.[c] ?? 0;
      b.addQuadOutward(HERO_MATERIAL_SLOT.LEATHER, b00, b10, b11, b01, 0, 0, -1);
    }
  }

  // Beveled outer iron rim stitching front & back perimeters
  for (let c = 0; c < cols; c += 1) {
    // Bottom edge
    b.addQuadOutward(
      HERO_MATERIAL_SLOT.TRIM,
      frontVerts[0]?.[c] ?? 0,
      frontVerts[0]?.[c + 1] ?? 0,
      backVerts[0]?.[c + 1] ?? 0,
      backVerts[0]?.[c] ?? 0,
      0,
      -1,
      0,
    );
    // Top edge
    b.addQuadOutward(
      HERO_MATERIAL_SLOT.TRIM,
      frontVerts[rows]?.[c] ?? 0,
      frontVerts[rows]?.[c + 1] ?? 0,
      backVerts[rows]?.[c + 1] ?? 0,
      backVerts[rows]?.[c] ?? 0,
      0,
      1,
      0,
    );
  }
  for (let r = 0; r < rows; r += 1) {
    // Left edge (-X)
    b.addQuadOutward(
      HERO_MATERIAL_SLOT.TRIM,
      frontVerts[r]?.[0] ?? 0,
      frontVerts[r + 1]?.[0] ?? 0,
      backVerts[r + 1]?.[0] ?? 0,
      backVerts[r]?.[0] ?? 0,
      -1,
      0,
      0,
    );
    // Right edge (+X)
    b.addQuadOutward(
      HERO_MATERIAL_SLOT.TRIM,
      frontVerts[r]?.[cols] ?? 0,
      frontVerts[r + 1]?.[cols] ?? 0,
      backVerts[r + 1]?.[cols] ?? 0,
      backVerts[r]?.[cols] ?? 0,
      1,
      0,
      0,
    );
  }

  // Raised perimeter rim band on front face
  const rimSegs = lod === 0 ? 22 : lod === 1 ? 14 : 8;
  const perimeterPts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= Math.floor(rimSegs / 2); i += 1) {
    const v = i / Math.floor(rimSegs / 2);
    const x = heaterHalfWidth(v);
    perimeterPts.push({ x, y: -0.325 + v * 0.63, z: curveZ(1) + 0.015 });
  }
  for (let i = Math.floor(rimSegs / 2); i >= 0; i -= 1) {
    const v = i / Math.floor(rimSegs / 2);
    const x = -heaterHalfWidth(v);
    perimeterPts.push({ x, y: -0.325 + v * 0.63, z: curveZ(-1) + 0.015 });
  }
  const rimRings = perimeterPts.map((pt, idx) => {
    const len = Math.hypot(pt.x, pt.y) || 1;
    const inX = (-pt.x / len) * 0.018;
    const inY = (-pt.y / len) * 0.018;
    const u = idx / Math.max(1, perimeterPts.length - 1);
    return [
      { x: pt.x, y: pt.y, z: pt.z - 0.01, u, v: 0 },
      { x: pt.x + inX, y: pt.y + inY, z: pt.z + 0.014, u, v: 0.35 },
      { x: pt.x + inX * 1.4, y: pt.y + inY * 1.4, z: pt.z - 0.008, u, v: 0.7 },
    ];
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, rimRings, true);

  // Central octagonal Ember Boss at (0, 0.04, 0.042) + 3 crown-tine relief ribs
  const bossSides = lod === 0 ? 12 : lod === 1 ? 8 : 6;
  const bossCenterY = 0.04;
  const bossProfiles = [
    { z: 0.036, r: 0.095 },
    { z: 0.056, r: 0.072 },
    { z: 0.068, r: 0.045 },
  ];
  const bossRings = bossProfiles.map((prof, pi) => {
    const ring = [];
    for (let k = 0; k < bossSides; k += 1) {
      const ang = (k / bossSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * prof.r,
        y: bossCenterY + Math.sin(ang) * prof.r,
        z: prof.z,
        u: 0.5 + Math.cos(ang) * (0.45 - pi * 0.12),
        v: 0.5 + Math.sin(ang) * (0.45 - pi * 0.12),
      });
    }
    return ring;
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.EMBER_SIGIL, bossRings, true);

  if (lod !== 2) {
    const ribDirs: readonly [number, number][] = [
      [0, 1],
      [-0.86, -0.5],
      [0.86, -0.5],
    ];
    for (const [dx, dy] of ribDirs) {
      const px = -dy * 0.011;
      const py = dx * 0.011;
      const ribRings = [0.065, 0.175].map((dist, idx) => {
        const cx = dx * dist;
        const cy = bossCenterY + dy * dist;
        const cz = curveZ(cx / 0.24) + 0.018;
        return [
          { x: cx + px, y: cy + py, z: cz, u: idx, v: 0 },
          { x: cx, y: cy, z: cz + 0.012, u: idx, v: 0.35 },
          { x: cx - px, y: cy - py, z: cz, u: idx, v: 0.7 },
          { x: cx, y: cy, z: cz - 0.008, u: idx, v: 1.0 },
        ];
      });
      b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, ribRings, true);
    }
  }

  // Forearm leather strap brackets on back
  for (const strapY of [-0.06, 0.12]) {
    const strapRings = [-0.07, 0.07].map((sx, idx) => [
      { x: sx, y: strapY - 0.016, z: 0.016, u: idx, v: 0 },
      { x: sx, y: strapY + 0.016, z: 0.016, u: idx, v: 0.25 },
      { x: sx, y: strapY + 0.016, z: -0.025, u: idx, v: 0.5 },
      { x: sx, y: strapY - 0.016, z: -0.025, u: idx, v: 0.75 },
    ]);
    b.addLoftTube(HERO_MATERIAL_SLOT.LEATHER, strapRings, true);
  }

  return b.buildMesh(scene, name, materials);
}

function createWeaponAsset(
  scene: Scene,
  id: 'AC-WPN-SWORD' | 'AC-WPN-SHIELD',
  materials: HeroMaterialSet,
  builder: (lod: WeaponLodLevel, name: string) => { mesh: Mesh; tris: number },
  namePrefix: string,
): GeneratedWeaponAsset {
  const root = new TransformNode(`${namePrefix}-root`, scene);
  const lod0Res = builder(0, `${namePrefix}-lod0`);
  const lod1Res = builder(1, `${namePrefix}-lod1`);
  const lod2Res = builder(2, `${namePrefix}-lod2`);

  const lods: readonly [Mesh, Mesh, Mesh] = [lod0Res.mesh, lod1Res.mesh, lod2Res.mesh];
  for (let i = 0; i < lods.length; i += 1) {
    const m = lods[i];
    if (!m) continue;
    m.parent = root;
    m.position = Vector3.Zero();
    m.setPivotMatrix(Matrix.Identity());
    m.setEnabled(i === 0);
  }

  return {
    id,
    root,
    lods,
    triangleCounts: [lod0Res.tris, lod1Res.tris, lod2Res.tris],
    setLod(level: WeaponLodLevel): void {
      for (let i = 0; i < lods.length; i += 1) {
        lods[i]?.setEnabled(i === level);
      }
    },
    setWireframe(enabled: boolean): void {
      for (const mat of materials.multiMaterial.subMaterials) {
        if (mat) {
          mat.wireframe = enabled;
        }
      }
    },
    dispose(): void {
      for (const m of lods) {
        m.dispose(false, false);
      }
      root.dispose();
    },
  };
}

export function createAshenLongsword(
  scene: Scene,
  materials: HeroMaterialSet,
  options: { readonly namePrefix?: string } = {},
): GeneratedWeaponAsset {
  const prefix = options.namePrefix ?? 'ac-wpn-sword';
  return createWeaponAsset(
    scene,
    'AC-WPN-SWORD',
    materials,
    (lod, name) => buildSwordLodMesh(scene, materials, name, lod),
    prefix,
  );
}

export function createIronHeaterShield(
  scene: Scene,
  materials: HeroMaterialSet,
  options: { readonly namePrefix?: string } = {},
): GeneratedWeaponAsset {
  const prefix = options.namePrefix ?? 'ac-wpn-shield';
  return createWeaponAsset(
    scene,
    'AC-WPN-SHIELD',
    materials,
    (lod, name) => buildShieldLodMesh(scene, materials, name, lod),
    prefix,
  );
}
