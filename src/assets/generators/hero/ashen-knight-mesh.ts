import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { HERO_MATERIAL_SLOT, type HeroMaterialSet } from '../../materials/procedural-pbr';
import {
  HUMANOID_BONE_INDEX,
  HUMANOID_RIG_DEF,
  validateSkinWeights,
  type HumanoidBoneName,
  type SkinWeightValidationResult,
} from '../rigs/humanoid-rig';

export type HeroLodLevel = 0 | 1 | 2;

export interface SkinInfluence {
  readonly bones: readonly [number, number, number, number];
  readonly weights: readonly [number, number, number, number];
}

export interface GeneratedHeroMeshAsset {
  readonly id: 'AC-HERO-01';
  readonly root: TransformNode;
  readonly lods: readonly [Mesh, Mesh, Mesh];
  readonly triangleCounts: readonly [number, number, number];
  readonly heightM: number;
  readonly weightValidations: readonly [
    SkinWeightValidationResult,
    SkinWeightValidationResult,
    SkinWeightValidationResult,
  ];
  setLod(level: HeroLodLevel): void;
  setWireframe(enabled: boolean): void;
  dispose(): void;
}

interface SubMeshGroup {
  readonly materialIndex: number;
  readonly indices: number[];
}

function makeSkin(entries: readonly (readonly [HumanoidBoneName, number])[]): SkinInfluence {
  const b: [number, number, number, number] = [0, 0, 0, 0];
  const w: [number, number, number, number] = [0, 0, 0, 0];
  let sum = 0;
  for (let i = 0; i < Math.min(4, entries.length); i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    b[i] = HUMANOID_BONE_INDEX[entry[0]];
    w[i] = Math.max(0, entry[1]);
    sum += w[i] ?? 0;
  }
  if (sum <= 1e-8) {
    return { bones: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  }
  const inv = 1 / sum;
  return {
    bones: b,
    weights: [w[0] * inv, w[1] * inv, w[2] * inv, w[3] * inv],
  };
}

function blendTorsoSkin(y: number): SkinInfluence {
  if (y < 1.02) {
    const t = Math.max(0, Math.min(1, (y - 0.9) / 0.12));
    return makeSkin([
      ['pelvis', 1 - t * 0.35],
      ['spine_01', t * 0.35],
    ]);
  }
  if (y < 1.18) {
    const t = (y - 1.02) / 0.16;
    return makeSkin([
      ['pelvis', 0.55 * (1 - t)],
      ['spine_01', 0.45 + 0.3 * (1 - Math.abs(t - 0.5))],
      ['spine_02', 0.55 * t],
    ]);
  }
  if (y < 1.35) {
    const t = (y - 1.18) / 0.17;
    return makeSkin([
      ['spine_01', 0.25 * (1 - t)],
      ['spine_02', 0.75 * (1 - t * 0.6)],
      ['spine_03', 0.7 * t],
    ]);
  }
  if (y < 1.52) {
    return makeSkin([
      ['spine_02', 0.15],
      ['spine_03', 0.85],
    ]);
  }
  const neckT = Math.max(0, Math.min(1, (y - 1.52) / 0.1));
  return makeSkin([
    ['spine_03', 1 - neckT],
    ['neck', neckT],
  ]);
}

function blendCapeSkin(y: number): SkinInfluence {
  if (y >= 1.28) {
    return makeSkin([
      ['spine_03', 0.35],
      ['cape_01', 0.65],
    ]);
  }
  if (y >= 0.96) {
    const t = (1.28 - y) / 0.32;
    return makeSkin([
      ['cape_01', 1 - t],
      ['cape_02', t],
    ]);
  }
  const t = Math.max(0, Math.min(1, (0.96 - y) / 0.55));
  return makeSkin([
    ['cape_02', 1 - t],
    ['cape_03', t],
  ]);
}

interface RingPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly skin: SkinInfluence;
}

class SkinnedGeometryBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  readonly matricesIndices: number[] = [];
  readonly matricesWeights: number[] = [];
  private readonly groups = new Map<number, SubMeshGroup>();

  private getGroup(materialIndex: number): SubMeshGroup {
    let g = this.groups.get(materialIndex);
    if (!g) {
      g = { materialIndex, indices: [] };
      this.groups.set(materialIndex, g);
    }
    return g;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, skin: SkinInfluence): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.matricesIndices.push(skin.bones[0], skin.bones[1], skin.bones[2], skin.bones[3]);
    this.matricesWeights.push(skin.weights[0], skin.weights[1], skin.weights[2], skin.weights[3]);
    return idx;
  }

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
    rings: readonly (readonly RingPoint[])[],
    closedEnds = true,
  ): void {
    if (rings.length < 2) return;
    const ringIndices: number[][] = [];
    const ringCenters: { x: number; y: number; z: number; skin: SkinInfluence }[] = [];

    for (const ring of rings) {
      const idxs: number[] = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of ring) {
        idxs.push(this.addVertex(p.x, p.y, p.z, p.u, p.v, p.skin));
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      const inv = ring.length > 0 ? 1 / ring.length : 1;
      ringIndices.push(idxs);
      ringCenters.push({
        x: cx * inv,
        y: cy * inv,
        z: cz * inv,
        skin: ring[0]?.skin ?? makeSkin([['root', 1]]),
      });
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
      const c0 = ringCenters[0];
      const c1 = ringCenters[1];
      if (firstRing && c0 && c1) {
        const cap0 = this.addVertex(c0.x, c0.y, c0.z, 0.5, 0.5, c0.skin);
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
      const cLast = ringCenters[lastIdx];
      const cPrev = ringCenters[lastIdx - 1];
      if (lastRing && cLast && cPrev) {
        const cap1 = this.addVertex(cLast.x, cLast.y, cLast.z, 0.5, 0.5, cLast.skin);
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

  /** Builds a thickened curved armor plate from a grid of `(row, col)` front/back positions. */
  addCurvedPlate(
    materialIndex: number,
    frontGrid: readonly (readonly RingPoint[])[],
    backGrid: readonly (readonly RingPoint[])[],
    rimMaterialIndex?: number,
  ): void {
    const rows = frontGrid.length - 1;
    const cols = (frontGrid[0]?.length ?? 1) - 1;
    if (rows < 1 || cols < 1) return;

    const fIdx: number[][] = [];
    const bIdx: number[][] = [];

    for (let r = 0; r <= rows; r += 1) {
      const fRow: number[] = [];
      const bRow: number[] = [];
      for (let c = 0; c <= cols; c += 1) {
        const fp = frontGrid[r]?.[c];
        const bp = backGrid[r]?.[c];
        if (!fp || !bp) continue;
        fRow.push(this.addVertex(fp.x, fp.y, fp.z, fp.u, fp.v, fp.skin));
        bRow.push(this.addVertex(bp.x, bp.y, bp.z, bp.u, bp.v, bp.skin));
      }
      fIdx.push(fRow);
      bIdx.push(bRow);
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const f00 = fIdx[r]?.[c] ?? 0;
        const f10 = fIdx[r]?.[c + 1] ?? 0;
        const f11 = fIdx[r + 1]?.[c + 1] ?? 0;
        const f01 = fIdx[r + 1]?.[c] ?? 0;

        const b00 = bIdx[r]?.[c] ?? 0;
        const b10 = bIdx[r]?.[c + 1] ?? 0;
        const b11 = bIdx[r + 1]?.[c + 1] ?? 0;
        const b01 = bIdx[r + 1]?.[c] ?? 0;

        const fp = frontGrid[r]?.[c];
        const bp = backGrid[r]?.[c];
        const hx = (fp?.x ?? 0) - (bp?.x ?? 0);
        const hy = (fp?.y ?? 0) - (bp?.y ?? 0);
        const hz = (fp?.z ?? 0) - (bp?.z ?? 0);
        const hLen = Math.hypot(hx, hy, hz) || 1;
        const nx = hx / hLen;
        const ny = hy / hLen;
        const nz = hz / hLen;

        this.addQuadOutward(materialIndex, f00, f10, f11, f01, nx, ny, nz);
        this.addQuadOutward(materialIndex, b00, b10, b11, b01, -nx, -ny, -nz);
      }
    }

    const edgeMat = rimMaterialIndex ?? materialIndex;
    for (let c = 0; c < cols; c += 1) {
      const p0 = frontGrid[0]?.[c];
      const p1 = frontGrid[1]?.[c];
      this.addQuadOutward(
        edgeMat,
        fIdx[0]?.[c] ?? 0,
        fIdx[0]?.[c + 1] ?? 0,
        bIdx[0]?.[c + 1] ?? 0,
        bIdx[0]?.[c] ?? 0,
        (p0?.x ?? 0) - (p1?.x ?? 0),
        (p0?.y ?? 0) - (p1?.y ?? 0),
        (p0?.z ?? 0) - (p1?.z ?? 0),
      );
      const q0 = frontGrid[rows]?.[c];
      const q1 = frontGrid[rows - 1]?.[c];
      this.addQuadOutward(
        edgeMat,
        fIdx[rows]?.[c] ?? 0,
        fIdx[rows]?.[c + 1] ?? 0,
        bIdx[rows]?.[c + 1] ?? 0,
        bIdx[rows]?.[c] ?? 0,
        (q0?.x ?? 0) - (q1?.x ?? 0),
        (q0?.y ?? 0) - (q1?.y ?? 0),
        (q0?.z ?? 0) - (q1?.z ?? 0),
      );
    }
    for (let r = 0; r < rows; r += 1) {
      const l0 = frontGrid[r]?.[0];
      const l1 = frontGrid[r]?.[1];
      this.addQuadOutward(
        edgeMat,
        fIdx[r]?.[0] ?? 0,
        fIdx[r + 1]?.[0] ?? 0,
        bIdx[r + 1]?.[0] ?? 0,
        bIdx[r]?.[0] ?? 0,
        (l0?.x ?? 0) - (l1?.x ?? 0),
        (l0?.y ?? 0) - (l1?.y ?? 0),
        (l0?.z ?? 0) - (l1?.z ?? 0),
      );
      const r0 = frontGrid[r]?.[cols];
      const r1 = frontGrid[r]?.[cols - 1];
      this.addQuadOutward(
        edgeMat,
        fIdx[r]?.[cols] ?? 0,
        fIdx[r + 1]?.[cols] ?? 0,
        bIdx[r + 1]?.[cols] ?? 0,
        bIdx[r]?.[cols] ?? 0,
        (r0?.x ?? 0) - (r1?.x ?? 0),
        (r0?.y ?? 0) - (r1?.y ?? 0),
        (r0?.z ?? 0) - (r1?.z ?? 0),
      );
    }
  }

  buildMesh(
    scene: Scene,
    name: string,
    materials: HeroMaterialSet,
  ): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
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

    const vertexCount = this.positions.length / 3;
    const validation = validateSkinWeights(
      this.matricesIndices,
      this.matricesWeights,
      HUMANOID_RIG_DEF.joints.length,
      vertexCount,
    );
    if (!validation.valid) {
      throw new Error(`Invalid skin weights for "${name}": ${validation.issues.join(' | ')}`);
    }

    const normals = new Array<number>(this.positions.length).fill(0);
    VertexData.ComputeNormals(this.positions, mergedIndices, normals);

    const vertexData = new VertexData();
    vertexData.positions = this.positions;
    vertexData.normals = normals;
    vertexData.uvs = this.uvs;
    vertexData.indices = mergedIndices;
    vertexData.matricesIndices = this.matricesIndices;
    vertexData.matricesWeights = this.matricesWeights;

    const mesh = new Mesh(name, scene);
    vertexData.applyToMesh(mesh, false);
    mesh.numBoneInfluencers = 4;
    mesh.material = materials.multiMaterial;
    mesh.subMeshes = [];
    for (const spec of subMeshSpecs) {
      new SubMesh(spec.materialIndex, 0, vertexCount, spec.indexStart, spec.indexCount, mesh);
    }

    return { mesh, tris: mergedIndices.length / 3, validation };
  }
}

function addUndersuitCore(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  const segs = lod === 0 ? 16 : lod === 1 ? 10 : 8;
  const rows = [
    { y: 0.9, rx: 0.148, rz: 0.105 },
    { y: 0.98, rx: 0.155, rz: 0.11 },
    { y: 1.08, rx: 0.145, rz: 0.102 },
    { y: 1.24, rx: 0.168, rz: 0.116 },
    { y: 1.4, rx: 0.188, rz: 0.125 },
    { y: 1.5, rx: 0.135, rz: 0.105 },
    { y: 1.58, rx: 0.068, rz: 0.068 },
    { y: 1.66, rx: 0.065, rz: 0.065 },
  ];
  const step = lod === 2 ? 2 : 1;
  const rings: RingPoint[][] = [];
  for (let r = 0; r < rows.length; r += step) {
    const row = rows[r];
    if (!row) continue;
    const skin = blendTorsoSkin(row.y);
    const ring: RingPoint[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const x = Math.cos(ang) * row.rx;
      const z = Math.sin(ang) * row.rz;
      ring.push({ x, y: row.y, z, u: k / segs, v: (row.y - 0.9) / 0.76, skin });
    }
    rings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.LEATHER, rings, true);
}

function addChestCuirassAndSigil(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  const segs = lod === 0 ? 20 : lod === 1 ? 12 : 8;
  const profiles = [
    { y: 1.07, rx: 0.158, rzF: 0.118, rzB: 0.11, keel: 0.012 },
    { y: 1.18, rx: 0.172, rzF: 0.132, rzB: 0.12, keel: 0.022 },
    { y: 1.32, rx: 0.198, rzF: 0.152, rzB: 0.136, keel: 0.032 },
    { y: 1.44, rx: 0.21, rzF: 0.148, rzB: 0.138, keel: 0.024 },
    { y: 1.51, rx: 0.155, rzF: 0.118, rzB: 0.118, keel: 0.01 },
  ];
  const step = lod === 2 ? 2 : 1;
  const rings: RingPoint[][] = [];
  for (let i = 0; i < profiles.length; i += step) {
    const p = profiles[i];
    if (!p) continue;
    const skin = blendTorsoSkin(p.y);
    const ring: RingPoint[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const isFront = sinA >= 0;
      const keelBump = isFront ? Math.pow(sinA, 3) * p.keel : 0;
      const x = cosA * p.rx;
      const z = sinA * (isFront ? p.rzF : p.rzB) + keelBump;
      ring.push({ x, y: p.y, z, u: k / segs, v: (p.y - 1.07) / 0.44, skin });
    }
    rings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, rings, true);

  // Gorget Collar (y = 1.49 .. 1.575)
  const collarSegs = lod === 0 ? 16 : lod === 1 ? 10 : 8;
  const collarRows = [
    { y: 1.49, rx: 0.142, rz: 0.116 },
    { y: 1.54, rx: 0.115, rz: 0.102 },
    { y: 1.575, rx: 0.102, rz: 0.095 },
  ];
  const collarRings = collarRows.map((c, idx) => {
    const skin = makeSkin([
      ['spine_03', 0.75],
      ['neck', 0.25],
    ]);
    const ring: RingPoint[] = [];
    for (let k = 0; k < collarSegs; k += 1) {
      const ang = (k / collarSegs) * Math.PI * 2;
      const frontDip = Math.sin(ang) > 0 ? -Math.sin(ang) * 0.014 : 0;
      ring.push({
        x: Math.cos(ang) * c.rx,
        y: c.y + frontDip,
        z: Math.sin(ang) * c.rz,
        u: k / collarSegs,
        v: idx / 2,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, collarRings, true);

  // Waist Leather Belt + Bronze Buckle (y = 1.03 .. 1.09)
  const beltSegs = lod === 0 ? 16 : 10;
  const beltSkin = makeSkin([
    ['pelvis', 0.65],
    ['spine_01', 0.35],
  ]);
  const beltRings = [1.03, 1.09].map((by, bi) => {
    const ring: RingPoint[] = [];
    for (let k = 0; k < beltSegs; k += 1) {
      const ang = (k / beltSegs) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * 0.165,
        y: by,
        z: Math.sin(ang) * 0.122,
        u: k / beltSegs,
        v: bi,
        skin: beltSkin,
      });
    }
    return ring;
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.LEATHER, beltRings, true);

  // Articulated Hip Faulds (3 overlapping flared skirts y = 0.87 .. 1.06)
  const fauldTiers = lod === 2 ? [0, 2] : [0, 1, 2];
  for (const tier of fauldTiers) {
    const yTop = 1.05 - tier * 0.055;
    const yBot = yTop - 0.072;
    const flare = 1 + tier * 0.085;
    const skin = makeSkin([
      ['pelvis', 0.85],
      ['spine_01', 0.15],
    ]);
    const tierRings = [
      { y: yBot, s: flare * 1.08 },
      { y: yTop, s: flare },
    ].map((row, ri) => {
      const ring: RingPoint[] = [];
      for (let k = 0; k < collarSegs; k += 1) {
        const ang = (k / collarSegs) * Math.PI * 2;
        ring.push({
          x: Math.cos(ang) * 0.168 * row.s,
          y: row.y,
          z: Math.sin(ang) * 0.125 * row.s,
          u: k / collarSegs,
          v: ri,
          skin,
        });
      }
      return ring;
    });
    b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, tierRings, true);
  }

  // Circular Chest Ember Sigil Medallion (y = 1.35, z = +0.165)
  const sigilSides = lod === 0 ? 12 : 8;
  const sigilSkin = makeSkin([
    ['spine_02', 0.3],
    ['spine_03', 0.7],
  ]);
  const sigilRings = [
    { z: 0.156, r: 0.058 },
    { z: 0.172, r: 0.048 },
    { z: 0.178, r: 0.032 },
  ].map((s, si) => {
    const ring: RingPoint[] = [];
    for (let k = 0; k < sigilSides; k += 1) {
      const ang = (k / sigilSides) * Math.PI * 2;
      ring.push({
        x: Math.cos(ang) * s.r,
        y: 1.35 + Math.sin(ang) * s.r,
        z: s.z,
        u: 0.5 + Math.cos(ang) * (0.44 - si * 0.1),
        v: 0.5 + Math.sin(ang) * (0.44 - si * 0.1),
        skin: sigilSkin,
      });
    }
    return ring;
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.EMBER_SIGIL, sigilRings, true);
}

function addLayeredPointedHelm(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  const headSkin = makeSkin([['head', 1.0]]);
  const segs = lod === 0 ? 18 : lod === 1 ? 12 : 8;

  // Pointed gothic sallet / barbute helm (y = 1.57 .. 1.815, plus crown-tine crest to 1.85m)
  const helmRows = [
    { y: 1.575, rx: 0.095, rzF: 0.115, rzB: 0.125, peak: 0 },
    { y: 1.63, rx: 0.102, rzF: 0.128, rzB: 0.118, peak: 0.014 },
    { y: 1.7, rx: 0.104, rzF: 0.122, rzB: 0.116, peak: 0.018 },
    { y: 1.765, rx: 0.088, rzF: 0.102, rzB: 0.104, peak: 0.022 },
    { y: 1.815, rx: 0.036, rzF: 0.055, rzB: 0.065, peak: 0.016 },
  ];
  const step = lod === 2 ? 2 : 1;
  const helmRings: RingPoint[][] = [];
  for (let i = 0; i < helmRows.length; i += step) {
    const row = helmRows[i];
    if (!row) continue;
    const ring: RingPoint[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const isFront = sinA >= 0;
      const keel = isFront ? Math.pow(sinA, 4) * row.peak : 0;
      // Slight rear sallet tail flare at base
      const tail = !isFront && row.y < 1.66 ? Math.pow(-sinA, 2) * 0.026 : 0;
      ring.push({
        x: cosA * row.rx,
        y: row.y,
        z: sinA * (isFront ? row.rzF : row.rzB) + keel - tail,
        u: k / segs,
        v: (row.y - 1.575) / 0.24,
        skin: headSkin,
      });
    }
    helmRings.push(ring);
  }
  b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, helmRings, true);

  // Inset Dark Visor Plate (#0A0C0E) across front face (y = 1.61 .. 1.70, z = +0.128)
  const visorCols = lod === 0 ? 6 : 4;
  const visorRows = lod === 0 ? 4 : 2;
  const frontVisor: RingPoint[][] = [];
  const backVisor: RingPoint[][] = [];
  for (let r = 0; r <= visorRows; r += 1) {
    const v = r / visorRows;
    const fRow: RingPoint[] = [];
    const bRow: RingPoint[] = [];
    const y = 1.615 + v * 0.088;
    const halfSpan = 0.068 * (1 - Math.abs(v - 0.5) * 0.25);
    for (let c = 0; c <= visorCols; c += 1) {
      const u = c / visorCols;
      const nx = u * 2 - 1;
      const x = nx * halfSpan;
      const zCurve = 0.132 * (1 - nx * nx * 0.22);
      fRow.push({ x, y, z: zCurve + 0.008, u, v, skin: headSkin });
      bRow.push({ x, y, z: zCurve - 0.012, u, v, skin: headSkin });
    }
    frontVisor.push(fRow);
    backVisor.push(bRow);
  }
  b.addCurvedPlate(HERO_MATERIAL_SLOT.VISOR, frontVisor, backVisor, HERO_MATERIAL_SLOT.STEEL);

  // Brow & Visor Steel Guard Ridge
  const browRings = [-0.072, 0, 0.072].map((bx, idx) => [
    { x: bx, y: 1.716, z: bx === 0 ? 0.15 : 0.118, u: idx / 2, v: 0, skin: headSkin },
    { x: bx, y: 1.702, z: bx === 0 ? 0.154 : 0.122, u: idx / 2, v: 0.3, skin: headSkin },
    { x: bx, y: 1.696, z: bx === 0 ? 0.13 : 0.1, u: idx / 2, v: 0.6, skin: headSkin },
    { x: bx, y: 1.712, z: bx === 0 ? 0.128 : 0.098, u: idx / 2, v: 0.9, skin: headSkin },
  ]);
  b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, browRings, true);

  // 3 Split Crown-Tine Crest atop Helm reaching exact 1.85m hero height!
  const crestTines = [
    { x: 0, z0: 0.04, z1: -0.02, y0: 1.8, y1: 1.85, rx: 0.012 },
    { x: -0.042, z0: 0.02, z1: -0.04, y0: 1.78, y1: 1.835, rx: 0.009 },
    { x: 0.042, z0: 0.02, z1: -0.04, y0: 1.78, y1: 1.835, rx: 0.009 },
  ];
  for (const tine of crestTines) {
    const rings = [0, 0.55, 1.0].map((t) => {
      const y = tine.y0 + (tine.y1 - tine.y0) * t;
      const z = tine.z0 + (tine.z1 - tine.z0) * t;
      const rx = tine.rx * (1 - t * 0.72);
      const rz = 0.022 * (1 - t * 0.65);
      return [
        { x: tine.x + rx, y, z, u: 0, v: t, skin: headSkin },
        { x: tine.x, y, z: z + rz, u: 0.25, v: t, skin: headSkin },
        { x: tine.x - rx, y, z, u: 0.5, v: t, skin: headSkin },
        { x: tine.x, y, z: z - rz, u: 0.75, v: t, skin: headSkin },
      ];
    });
    b.addLoftTube(HERO_MATERIAL_SLOT.TRIM, rings, true);
  }
}

function addAsymmetricPauldrons(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  // RIGHT PAULDRON (+X): 3 intact overlapping articulated steel lames
  const rightSkin = makeSkin([
    ['clavicle_r', 0.35],
    ['upper_arm_r', 0.65],
  ]);
  const rCols = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  const rRows = lod === 0 ? 5 : 3;
  const lameCount = lod === 2 ? 2 : 3;

  for (let lame = 0; lame < lameCount; lame += 1) {
    const yCenter = 1.515 - lame * 0.042;
    const xBase = 0.21 + lame * 0.022;
    const radius = 0.095 + lame * 0.012;
    const front: RingPoint[][] = [];
    const back: RingPoint[][] = [];

    for (let r = 0; r <= rRows; r += 1) {
      const v = r / rRows;
      const fRow: RingPoint[] = [];
      const bRow: RingPoint[] = [];
      const theta = -0.35 + v * 1.15;
      for (let c = 0; c <= rCols; c += 1) {
        const u = c / rCols;
        const phi = (u - 0.5) * Math.PI * 1.15; // wraps front-to-back around shoulder
        const outR = radius + Math.sin(v * Math.PI) * 0.012;
        const x = xBase + Math.sin(theta) * outR * 0.78;
        const y = yCenter + Math.cos(theta) * outR * 0.72 - v * 0.03;
        const z = Math.sin(phi) * outR * 1.05;
        fRow.push({ x: x + 0.01, y: y + 0.006, z, u, v, skin: rightSkin });
        bRow.push({ x: x - 0.008, y: y - 0.006, z: z * 0.94, u, v, skin: rightSkin });
      }
      front.push(fRow);
      back.push(bRow);
    }
    b.addCurvedPlate(
      lame === 0 ? HERO_MATERIAL_SLOT.TRIM : HERO_MATERIAL_SLOT.STEEL,
      front,
      back,
      HERO_MATERIAL_SLOT.TRIM,
    );
  }

  // LEFT PAULDRON (-X): Asymmetric broken jagged shoulder guard (missing outer lower lames)
  const leftSkin = makeSkin([
    ['clavicle_l', 0.35],
    ['upper_arm_l', 0.65],
  ]);
  const brokenFront: RingPoint[][] = [];
  const brokenBack: RingPoint[][] = [];
  for (let r = 0; r <= rRows; r += 1) {
    const v = r / rRows;
    const fRow: RingPoint[] = [];
    const bRow: RingPoint[] = [];
    for (let c = 0; c <= rCols; c += 1) {
      const u = c / rCols;
      const phi = (u - 0.5) * Math.PI * 1.05;
      // Jagged fracture profile along bottom outer edge
      const jag = ((c % 2 === 0 ? 1 : -1) * 0.016 + (u - 0.35) * 0.025) * v;
      const theta = -0.3 + v * (0.72 + jag * 2.2);
      const outR = 0.092;
      const x = -0.21 - Math.sin(theta) * outR * 0.72;
      const y = 1.505 + Math.cos(theta) * outR * 0.68 - v * 0.024 + jag;
      const z = Math.sin(phi) * outR;
      fRow.push({ x: x - 0.01, y: y + 0.005, z, u, v, skin: leftSkin });
      bRow.push({ x: x + 0.008, y: y - 0.005, z: z * 0.94, u, v, skin: leftSkin });
    }
    brokenFront.push(fRow);
    brokenBack.push(bRow);
  }
  b.addCurvedPlate(HERO_MATERIAL_SLOT.STEEL, brokenFront, brokenBack, HERO_MATERIAL_SLOT.TRIM);
}

function addLimbSegmentLoft(
  b: SkinnedGeometryBuilder,
  materialIndex: number,
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
  rStart: number,
  rEnd: number,
  segs: number,
  ringsCount: number,
  startSkin: SkinInfluence,
  endSkin: SkinInfluence,
  midFlare = 0,
): void {
  const rings: RingPoint[][] = [];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;

  // Orthonormal basis perpendicular to limb axis
  const refX = Math.abs(ux) < 0.8 ? 1 : 0;
  const refZ = Math.abs(ux) < 0.8 ? 0 : 1;
  let tx = uy * refZ - uz * 0;
  let ty = uz * refX - ux * refZ;
  let tz = ux * 0 - uy * refX;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  const bx = uy * tz - uz * ty;
  const by = uz * tx - ux * tz;
  const bz = ux * ty - uy * tx;

  for (let r = 0; r <= ringsCount; r += 1) {
    const t = r / ringsCount;
    const cx = start.x + dx * t;
    const cy = start.y + dy * t;
    const cz = start.z + dz * t;
    const radius = rStart + (rEnd - rStart) * t + Math.sin(Math.PI * t) * midFlare;
    const skin =
      t < 0.25
        ? startSkin
        : t > 0.75
          ? endSkin
          : makeSkin([
              [HUMANOID_RIG_DEF.joints[startSkin.bones[0]]?.name ?? 'root', 1 - t],
              [HUMANOID_RIG_DEF.joints[endSkin.bones[0]]?.name ?? 'root', t],
            ]);
    const ring: RingPoint[] = [];
    for (let k = 0; k < segs; k += 1) {
      const ang = (k / segs) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      ring.push({
        x: cx + (tx * cosA + bx * sinA) * radius,
        y: cy + (ty * cosA + by * sinA) * radius,
        z: cz + (tz * cosA + bz * sinA) * radius,
        u: k / segs,
        v: t,
        skin,
      });
    }
    rings.push(ring);
  }
  b.addLoftTube(materialIndex, rings, true);
}

function addArmsAndGauntlets(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  const segs = lod === 0 ? 12 : lod === 1 ? 8 : 6;
  const ringSteps = lod === 0 ? 4 : lod === 1 ? 3 : 2;

  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const upperBone: HumanoidBoneName = side === 'l' ? 'upper_arm_l' : 'upper_arm_r';
    const lowerBone: HumanoidBoneName = side === 'l' ? 'lower_arm_l' : 'lower_arm_r';
    const handBone: HumanoidBoneName = side === 'l' ? 'hand_l' : 'hand_r';

    const shoulder = { x: sign * 0.23, y: 1.47, z: 0 };
    const elbow = { x: sign * 0.27, y: 1.2, z: 0 };
    const wrist = { x: sign * 0.29, y: 0.95, z: 0.02 };
    const knuckles = { x: sign * 0.295, y: 0.87, z: 0.03 };

    const upperSkin = makeSkin([[upperBone, 1]]);
    const lowerSkin = makeSkin([[lowerBone, 1]]);
    const handSkin = makeSkin([[handBone, 1]]);

    // Undersuit arm sleeve
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.LEATHER,
      shoulder,
      elbow,
      0.056,
      0.048,
      segs,
      ringSteps,
      upperSkin,
      lowerSkin,
    );
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.LEATHER,
      elbow,
      wrist,
      0.048,
      0.04,
      segs,
      ringSteps,
      lowerSkin,
      handSkin,
    );

    // Sculpted Rerebrace (upper arm plate)
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.STEEL,
      { x: sign * 0.238, y: 1.41, z: 0 },
      { x: sign * 0.264, y: 1.24, z: 0 },
      0.064,
      0.056,
      segs,
      2,
      upperSkin,
      upperSkin,
      0.008,
    );

    // Winged Couter (elbow cop)
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.TRIM,
      { x: sign * 0.268, y: 1.23, z: -0.01 },
      { x: sign * 0.274, y: 1.17, z: -0.01 },
      0.06,
      0.058,
      segs,
      2,
      lowerSkin,
      lowerSkin,
      0.014,
    );

    // Fluted Vambrace (forearm guard)
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.STEEL,
      { x: sign * 0.273, y: 1.18, z: 0.003 },
      { x: sign * 0.289, y: 0.96, z: 0.018 },
      0.056,
      0.048,
      segs,
      ringSteps,
      lowerSkin,
      lowerSkin,
      0.008,
    );

    // Armored Gauntlet Cuff + Hand Block
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.STEEL,
      wrist,
      knuckles,
      0.046,
      0.036,
      Math.max(6, segs - 2),
      2,
      handSkin,
      handSkin,
      0.008,
    );
  }
}

function addLegsAndSabatons(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  const segs = lod === 0 ? 14 : lod === 1 ? 8 : 6;
  const ringSteps = lod === 0 ? 4 : lod === 1 ? 3 : 2;

  for (const side of ['l', 'r'] as const) {
    const sign = side === 'l' ? -1 : 1;
    const upperBone: HumanoidBoneName = side === 'l' ? 'upper_leg_l' : 'upper_leg_r';
    const lowerBone: HumanoidBoneName = side === 'l' ? 'lower_leg_l' : 'lower_leg_r';
    const footBone: HumanoidBoneName = side === 'l' ? 'foot_l' : 'foot_r';

    const hip = { x: sign * 0.105, y: 0.92, z: 0 };
    const knee = { x: sign * 0.105, y: 0.49, z: 0 };
    const ankle = { x: sign * 0.105, y: 0.08, z: 0 };

    const upperSkin = makeSkin([[upperBone, 1]]);
    const lowerSkin = makeSkin([[lowerBone, 1]]);
    const footSkin = makeSkin([[footBone, 1]]);

    // Undersuit thigh & shin
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.LEATHER,
      hip,
      knee,
      0.086,
      0.064,
      segs,
      ringSteps,
      upperSkin,
      lowerSkin,
    );
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.LEATHER,
      knee,
      ankle,
      0.064,
      0.048,
      segs,
      ringSteps,
      lowerSkin,
      footSkin,
    );

    // Beveled Cuisse (thigh plate)
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.STEEL,
      { x: sign * 0.108, y: 0.86, z: 0.008 },
      { x: sign * 0.106, y: 0.54, z: 0.008 },
      0.092,
      0.072,
      segs,
      ringSteps,
      upperSkin,
      upperSkin,
      0.01,
    );

    // Winged Knee Poleyn
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.TRIM,
      { x: sign * 0.106, y: 0.535, z: 0.016 },
      { x: sign * 0.106, y: 0.455, z: 0.016 },
      0.074,
      0.068,
      segs,
      2,
      lowerSkin,
      lowerSkin,
      0.016,
    );

    // Contoured Shin Greave
    addLimbSegmentLoft(
      b,
      HERO_MATERIAL_SLOT.STEEL,
      { x: sign * 0.105, y: 0.46, z: 0.006 },
      { x: sign * 0.105, y: 0.1, z: 0.004 },
      0.07,
      0.054,
      segs,
      ringSteps,
      lowerSkin,
      lowerSkin,
      0.01,
    );

    // Laminated Armored Sabaton (sole strictly at y = 0.000m, heel z = -0.065m -> pointed toe z = +0.185m)
    const sabatonRows = [
      { z: -0.068, yBot: 0.0, yTop: 0.115, hw: 0.048 },
      { z: 0.01, yBot: 0.0, yTop: 0.095, hw: 0.056 },
      { z: 0.095, yBot: 0.0, yTop: 0.068, hw: 0.054 },
      { z: 0.165, yBot: 0.0, yTop: 0.04, hw: 0.036 },
      { z: 0.195, yBot: 0.004, yTop: 0.022, hw: 0.012 },
    ];
    const sabatonStep = lod === 2 ? 2 : 1;
    const sabatonRings: RingPoint[][] = [];
    for (let i = 0; i < sabatonRows.length; i += sabatonStep) {
      const s = sabatonRows[i];
      if (!s) continue;
      const cx = sign * 0.105;
      const v = i / (sabatonRows.length - 1);
      sabatonRings.push([
        { x: cx + s.hw, y: s.yBot + 0.01, z: s.z, u: 0, v, skin: footSkin },
        { x: cx + s.hw * 0.8, y: s.yTop, z: s.z, u: 0.25, v, skin: footSkin },
        { x: cx, y: s.yTop + 0.012, z: s.z, u: 0.4, v, skin: footSkin },
        { x: cx - s.hw * 0.8, y: s.yTop, z: s.z, u: 0.55, v, skin: footSkin },
        { x: cx - s.hw, y: s.yBot + 0.01, z: s.z, u: 0.75, v, skin: footSkin },
        { x: cx - s.hw * 0.75, y: s.yBot, z: s.z, u: 0.85, v, skin: footSkin },
        { x: cx, y: s.yBot, z: s.z, u: 0.92, v, skin: footSkin },
        { x: cx + s.hw * 0.75, y: s.yBot, z: s.z, u: 1.0, v, skin: footSkin },
      ]);
    }
    b.addLoftTube(HERO_MATERIAL_SLOT.STEEL, sabatonRings, true);
  }
}

function addHoodAndSplitCape(b: SkinnedGeometryBuilder, lod: HeroLodLevel): void {
  // Draped Shoulder Cowl / Tapered Hood Collar (y = 1.44 .. 1.62)
  const cowlSegs = lod === 0 ? 18 : lod === 1 ? 12 : 8;
  const cowlRows = [
    { y: 1.44, rx: 0.23, rzF: 0.15, rzB: 0.165 },
    { y: 1.52, rx: 0.185, rzF: 0.125, rzB: 0.155 },
    { y: 1.59, rx: 0.12, rzF: 0.11, rzB: 0.142 },
  ];
  const cowlRings = cowlRows.map((c, idx) => {
    const skin = makeSkin([
      ['spine_03', 0.7],
      ['neck', 0.3],
    ]);
    const ring: RingPoint[] = [];
    for (let k = 0; k < cowlSegs; k += 1) {
      const ang = (k / cowlSegs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      const isFront = sinA >= 0;
      const dip = isFront ? -Math.pow(sinA, 2) * 0.06 : 0;
      ring.push({
        x: Math.cos(ang) * c.rx,
        y: c.y + dip,
        z: sinA * (isFront ? c.rzF : c.rzB),
        u: k / cowlSegs,
        v: idx / 2,
        skin,
      });
    }
    return ring;
  });
  b.addLoftTube(HERO_MATERIAL_SLOT.CLOTH, cowlRings, true);

  // Tapered 3-Bone Split Cape (left & right split tails below y = 1.05m, hanging down to 0.34m)
  const capeRows = lod === 0 ? 12 : lod === 1 ? 8 : 5;
  const halfCols = lod === 0 ? 6 : lod === 1 ? 4 : 3;

  for (const side of [-1, 1] as const) {
    const front: RingPoint[][] = [];
    const back: RingPoint[][] = [];

    for (let r = 0; r <= capeRows; r += 1) {
      const v = r / capeRows; // 0 at shoulders (y=1.50), 1 at hem (y=0.34)
      const y = 1.5 - v * 1.16;
      const zBase = -0.145 - v * 0.095;
      const outerX = 0.21 + v * 0.08;
      // Central split gap widens cleanly below y = 1.08m
      const splitGap = v > 0.35 ? ((v - 0.35) / 0.65) * 0.075 : 0;
      const skin = blendCapeSkin(y);

      const fRow: RingPoint[] = [];
      const bRow: RingPoint[] = [];
      for (let c = 0; c <= halfCols; c += 1) {
        const u = c / halfCols;
        const x = side * (splitGap + u * (outerX - splitGap));
        const foldZ = Math.sin(u * Math.PI * 2.5 + v * 1.5) * 0.016 * v;
        const tipTaperY = v > 0.8 ? (1 - u) * 0.09 * ((v - 0.8) / 0.2) : 0;
        const z = zBase + foldZ - u * 0.02;
        fRow.push({ x, y: y + tipTaperY, z: z + 0.008, u, v, skin });
        bRow.push({ x, y: y + tipTaperY, z: z - 0.008, u, v, skin });
      }
      front.push(fRow);
      back.push(bRow);
    }

    b.addCurvedPlate(HERO_MATERIAL_SLOT.CLOTH, front, back, HERO_MATERIAL_SLOT.CLOTH);
  }
}

function buildHeroLodMesh(
  scene: Scene,
  materials: HeroMaterialSet,
  name: string,
  lod: HeroLodLevel,
): { mesh: Mesh; tris: number; validation: SkinWeightValidationResult } {
  const b = new SkinnedGeometryBuilder();
  addUndersuitCore(b, lod);
  addChestCuirassAndSigil(b, lod);
  addLayeredPointedHelm(b, lod);
  addAsymmetricPauldrons(b, lod);
  addArmsAndGauntlets(b, lod);
  addLegsAndSabatons(b, lod);
  addHoodAndSplitCape(b, lod);
  return b.buildMesh(scene, name, materials);
}

export function createAshenKnightMesh(
  scene: Scene,
  materials: HeroMaterialSet,
  options: { readonly namePrefix?: string } = {},
): GeneratedHeroMeshAsset {
  const prefix = options.namePrefix ?? 'ac-hero-01';
  const root = new TransformNode(`${prefix}-root`, scene);

  const lod0 = buildHeroLodMesh(scene, materials, `${prefix}-lod0`, 0);
  const lod1 = buildHeroLodMesh(scene, materials, `${prefix}-lod1`, 1);
  const lod2 = buildHeroLodMesh(scene, materials, `${prefix}-lod2`, 2);

  const lods: readonly [Mesh, Mesh, Mesh] = [lod0.mesh, lod1.mesh, lod2.mesh];
  for (let i = 0; i < lods.length; i += 1) {
    const m = lods[i];
    if (!m) continue;
    m.parent = root;
    m.position = Vector3.Zero();
    m.setPivotMatrix(Matrix.Identity());
    m.receiveShadows = true;
    m.setEnabled(i === 0);
  }

  return {
    id: 'AC-HERO-01',
    root,
    lods,
    triangleCounts: [lod0.tris, lod1.tris, lod2.tris],
    heightM: 1.85,
    weightValidations: [lod0.validation, lod1.validation, lod2.validation],
    setLod(level: HeroLodLevel): void {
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
