import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cross,
  float,
  instanceIndex,
  mix,
  mx_noise_float,
  normalGeometry,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  storage,
  texture,
  time,
  transformNormalToView,
  uv,
  varying,
} from 'three/tsl';
import { B_POS, B_ROT, B_SIZE, BODY_FLOATS } from 'three-avbd/advanced';
import { getPbrMasonryTextures } from './pbrMasonryTextures';

const VEC4_PER_BODY = BODY_FLOATS / 4;

function quatRotate(q: THREE.Node<'vec4'>, v: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  const t = cross(q.xyz, v).mul(2.0);
  return v.add(t.mul(q.w)).add(cross(q.xyz, t));
}

export interface VoxelBlockMeshBundle {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardNodeMaterial>;
  geometry: THREE.InstancedBufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  metaAttr: THREE.StorageInstancedBufferAttribute;
  stressAttr: THREE.StorageInstancedBufferAttribute;
}

/**
 * Zero-copy GPU instanced PBR Architectural Masonry Renderer driven straight from three-avbd's
 * `bodyAttribute`. Combines procedural 256x256 PBR Albedo + Tangent-Space Normal Map + Roughness Map,
 * scale-aware chiselled stone joints, mossy foundation weathering, warm window/lantern glow,
 * and glowing elemental Stress-Crack fracture veins (`stress > 75%`).
 */
export function createVoxelBlockMesh(
  bodyAttribute: THREE.StorageInstancedBufferAttribute,
  maxBodies: number,
  blockCount: number,
  metaData: Float32Array,
  stressAttr: THREE.StorageInstancedBufferAttribute,
): VoxelBlockMeshBundle {
  const sourceBox = new THREE.BoxGeometry(1, 1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = sourceBox.index;
  geometry.setAttribute('position', sourceBox.getAttribute('position'));
  geometry.setAttribute('normal', sourceBox.getAttribute('normal'));
  geometry.setAttribute('uv', sourceBox.getAttribute('uv'));
  geometry.instanceCount = blockCount;
  sourceBox.dispose();

  const metaAttr = new THREE.StorageInstancedBufferAttribute(metaData, 4);
  const pbr = getPbrMasonryTextures();

  const material = new THREE.MeshStandardNodeMaterial({
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: pbr.roughnessMap,
    roughness: 0.92,
    metalness: 0.06,
  });

  // Slot 0 is the static ground collider; architectural masonry pieces occupy slots 1..blockCount
  const bodies = storage(bodyAttribute, 'vec4', maxBodies * VEC4_PER_BODY).toReadOnly();
  const bodyIdx = instanceIndex.add(1);
  const base = bodyIdx.mul(VEC4_PER_BODY);

  const pos = bodies.element(base.add(B_POS / 4));
  const rot = bodies.element(base.add(B_ROT / 4));
  const size = bodies.element(base.add(B_SIZE / 4)).xyz;

  const scaledLocal = positionGeometry.mul(size);
  const worldNormal = normalize(varying(quatRotate(rot, normalGeometry)));
  material.positionNode = quatRotate(rot, scaledLocal).add(pos.xyz);
  material.normalNode = transformNormalToView(worldNormal);

  const meta = storage(metaAttr, 'vec4', maxBodies).toReadOnly().element(bodyIdx);
  const blockKind = meta.w;

  const stressVec = storage(stressAttr, 'vec4', maxBodies).toReadOnly().element(bodyIdx);
  const stress = clamp(stressVec.x, 0.0, 1.0);

  // Scale-aware chiseled mortar seams + crisp outer bevel catch-light + subtle shingle ribbing
  const localMeters = varying(scaledLocal);
  const halfSize = varying(size).mul(0.5);
  const dxEdge = halfSize.x.sub(abs(localMeters.x));
  const dyEdge = halfSize.y.sub(abs(localMeters.y));
  const dzEdge = halfSize.z.sub(abs(localMeters.z));
  const nearX = smoothstep(0.065, 0.005, dxEdge);
  const nearY = smoothstep(0.065, 0.005, dyEdge);
  const nearZ = smoothstep(0.065, 0.005, dzEdge);
  const edgeSeam = clamp(nearX.mul(nearY).add(nearY.mul(nearZ)).add(nearX.mul(nearZ)), 0.0, 1.0);
  // Subtle sunlit chamfer catch-light right inside the recessed mortar lip
  const bevelBand = clamp(
    smoothstep(0.11, 0.04, dxEdge).mul(smoothstep(0.008, 0.04, dxEdge))
      .add(smoothstep(0.11, 0.04, dyEdge).mul(smoothstep(0.008, 0.04, dyEdge))),
    0.0,
    1.0,
  ).mul(smoothstep(0.1, 0.85, worldNormal.y).mul(0.65).add(0.35));

  const stoneTex = texture(pbr.albedoMap, uv()).rgb;
  const roofTex = texture(pbr.roofAlbedoMap, uv()).rgb;
  const rockVar = mx_noise_float(localMeters.mul(2.1).add(float(instanceIndex).mul(0.37)))
    .mul(0.12)
    .add(0.94);

  // Swap seamlessly between hand-painted Stone Brick Masonry & Curved Terracotta Shingles (kind == 1)
  const isRoof = smoothstep(0.5, 0.9, blockKind).mul(smoothstep(1.5, 1.1, blockKind));
  const pbrTex = mix(stoneTex, roofTex, isRoof);
  const shingleRib = sin(localMeters.x.mul(14.0).add(localMeters.z.mul(14.0))).mul(0.05).mul(isRoof);

  const topWarmth = smoothstep(0.45, 0.92, worldNormal.y).mul(0.1);
  const bottomAo = smoothstep(-0.85, 0.15, worldNormal.y).mul(0.16).add(0.84);
  const groundMoss = smoothstep(2.6, 0.3, pos.y).mul(0.26).mul(float(1.0).sub(isRoof));
  const weathered = mix(meta.rgb.mul(pbrTex).mul(rockVar), color('#3d5f34'), groundMoss);

  // Clean natural impact scorching/darkening when heavily struck (ZERO squiggly white crack veins!)
  const scorchMask = smoothstep(0.42, 0.96, stress);
  const scorchDust = mx_noise_float(localMeters.mul(1.65).add(float(instanceIndex).mul(0.19)))
    .mul(0.25)
    .add(0.75);
  const scorched = mix(weathered, weathered.mul(color('#4b4744')), scorchMask.mul(scorchDust).mul(0.42));

  material.colorNode = scorched
    .mul(float(1.0).sub(edgeSeam.mul(0.3)).add(bevelBand.mul(0.11)).add(topWarmth).add(shingleRib))
    .mul(bottomAo);

  // Warm recessed hearth window / brazier lantern glow (kind == 2 only)
  const isLantern = smoothstep(1.5, 1.9, blockKind);
  const lanternPulse = sin(time.mul(3.6).add(float(instanceIndex).mul(0.41))).mul(0.14).add(0.95);
  const lanternGlow = meta.rgb.mul(isLantern).mul(lanternPulse).mul(1.55);

  material.emissiveNode = lanternGlow;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return { mesh, geometry, material, metaAttr, stressAttr };
}
