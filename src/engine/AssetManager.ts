import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { MonsterSpecies } from '../types/monster';
import {
  createMonsterOutlineMaterial,
  createMonsterStudioPbrMaterial,
  createMonsterToonMaterial,
  type MonsterDissolveUniforms,
} from './shaders/monsterShaders';
import { buildStrictWingWeights } from './wingMaskBuilder';

export type MonsterShadingMode = 'hybrid-pbr' | 'studio-pbr' | 'toon';

export interface LoadedMonsterAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  disposables: Array<{ dispose: () => void }>;
}

export interface LoadedEnvMeshPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial | null;
  localMatrix: THREE.Matrix4;
}

export interface LoadedEnvPropTemplate {
  parts: LoadedEnvMeshPart[];
  size: THREE.Vector3;
  minY: number;
  centerX: number;
  centerZ: number;
}

interface CachedGltfEntry {
  gltf: GLTF;
  modelPath: string;
}

interface ModelManifest {
  available: string[];
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      if (!seenMats.has(mat)) {
        seenMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        for (const tex of [std.map, std.emissiveMap, std.normalMap, std.roughnessMap, std.metalnessMap]) {
          if (tex && !seenTex.has(tex)) {
            seenTex.add(tex);
            tex.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export class AssetManager {
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, CachedGltfEntry>();
  private readonly inflight = new Map<string, Promise<GLTF | null>>();
  private availableFiles: Set<string> | null = null;
  private manifestPromise: Promise<Set<string>> | null = null;
  private envAvailableFiles: Set<string> | null = null;
  private envManifestPromise: Promise<Set<string>> | null = null;
  private disposed = false;

  constructor() {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('/draco/');
    this.dracoLoader.preload();

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  public async preloadSpecies(speciesList: readonly MonsterSpecies[]): Promise<void> {
    await this.ensureManifest();
    await Promise.all(
      speciesList.map((s) => (s.modelPath ? this.fetchTemplate(s.id, s.modelPath) : Promise.resolve(null))),
    );
  }

  /**
   * Loads a compressed Draco `.glb` for `species`, clones it with SkeletonUtils,
   * normalizes height/origin, and applies the TSL 3-Step Cel-Shader + Outline Override.
   * Returns `null` cleanly (zero crash) if `.glb` is not yet uploaded so procedural fallback runs.
   */
  public async loadMonsterInstance(
    species: MonsterSpecies,
    dissolveUniforms: MonsterDissolveUniforms,
    shadingMode: MonsterShadingMode = 'hybrid-pbr',
  ): Promise<LoadedMonsterAsset | null> {
    if (this.disposed || !species.modelPath) return null;

    const available = await this.ensureManifest();
    const basename = species.modelPath.split('/').pop() ?? '';
    if (!available.has(basename)) {
      return null;
    }

    const gltf = await this.fetchTemplate(species.id, species.modelPath);
    if (!gltf || this.disposed) return null;

    const cloned = cloneSkinned(gltf.scene) as THREE.Group;
    const wrapper = new THREE.Group();
    wrapper.name = `GLB_${species.id}`;
    const orientPivot = new THREE.Group();
    orientPivot.name = `OrientPivot_${species.id}`;
    orientPivot.rotation.y = species.modelYawOffset ?? 0;
    wrapper.add(orientPivot);
    orientPivot.add(cloned);

    // Normalize bounding box to Blueprint targetHeight and center origin at body core
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.y, 0.001);
    const scaleFactor = species.targetHeight / maxDim;
    cloned.scale.multiplyScalar(scaleFactor);
    cloned.position.set(-center.x * scaleFactor, -center.y * scaleFactor, -center.z * scaleFactor);

    const wingDisposables: Array<{ dispose: () => void }> = [];
    buildStrictWingWeights(cloned, species, wingDisposables);

    const matDisposables =
      shadingMode === 'toon'
        ? this.applyTslCelShaderOverride(
            cloned,
            species,
            dissolveUniforms,
            0.0085 / Math.max(0.01, scaleFactor),
          )
        : this.applyStudioPbrOverride(cloned, species, dissolveUniforms, shadingMode === 'hybrid-pbr');

    return {
      scene: wrapper,
      animations: gltf.animations.map((clip) => clip.clone()),
      disposables: [...wingDisposables, ...matDisposables],
    };
  }

  /**
   * Preserves authentic sculpted PBR textures (albedo, normal, roughness, metalness) for crisp
   * high-definition 3D Showcase studio inspection with GPU wing-flap and zero outline glitches.
   */
  public applyStudioPbrOverride(
    root: THREE.Object3D,
    species: MonsterSpecies,
    dissolveUniforms: MonsterDissolveUniforms,
    arenaEffects = false,
  ): Array<{ dispose: () => void }> {
    const disposables: Array<{ dispose: () => void }> = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const origMat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as
        | THREE.MeshStandardMaterial
        | undefined;
      const pbrMat = createMonsterStudioPbrMaterial(
        origMat,
        species.palette.primary,
        species.palette.rim,
        dissolveUniforms,
        Boolean(species.hasGlbWings),
        arenaEffects,
      );
      obj.material = pbrMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
      disposables.push(pbrMat);
    });
    return disposables;
  }

  /**
   * Blueprint Section 1.1 & 4.D:
   * Replaces PBR materials on Tripo3D/Meshy `.glb` meshes with Custom TSL Anime Toon Material
   * (preserving original `map`, adding 3-step lighting, Fresnel Rim Glow, Digital Dissolve,
   * and an Inverted-Hull Outline mesh at thickness 0.022).
   */
  public applyTslCelShaderOverride(
    root: THREE.Object3D,
    species: MonsterSpecies,
    dissolveUniforms: MonsterDissolveUniforms,
    outlineThickness = 0.022,
  ): Array<{ dispose: () => void }> {
    const disposables: Array<{ dispose: () => void }> = [];
    const outlineMat = createMonsterOutlineMaterial(
      dissolveUniforms,
      outlineThickness,
      '#090d18',
      Boolean(species.hasGlbWings),
    );
    disposables.push(outlineMat);

    const outlineTasks: Array<{ parent: THREE.Object3D; mesh: THREE.Mesh }> = [];

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const origMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const std = origMat as THREE.MeshStandardMaterial | undefined;
      const albedoMap = std?.map ?? null;

      const toonMat = createMonsterToonMaterial({
        colorHex: albedoMap ? '#ffffff' : `#${std?.color?.getHexString() ?? species.palette.primary.slice(1)}`,
        map: albedoMap,
        normalMap: std?.normalMap ?? null,
        rimHex: species.palette.rim,
        rimStrength: 0.14,
        sharedUniforms: dissolveUniforms,
        enableWingFlap: Boolean(species.hasGlbWings),
      });

      obj.material = toonMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
      disposables.push(toonMat);

      if (obj.parent && !std?.transparent) {
        outlineTasks.push({ parent: obj.parent, mesh: obj });
      }
    });

    // Add inverted-hull outline meshes cleanly without mutating during traverse
    for (const { parent, mesh } of outlineTasks) {
      let outline: THREE.Mesh;
      if (mesh instanceof THREE.SkinnedMesh) {
        const skinnedOutline = new THREE.SkinnedMesh(mesh.geometry, outlineMat);
        skinnedOutline.bind(mesh.skeleton, mesh.bindMatrix);
        outline = skinnedOutline;
      } else {
        outline = new THREE.Mesh(mesh.geometry, outlineMat);
      }
      outline.name = `${mesh.name}_outline`;
      outline.position.copy(mesh.position);
      outline.rotation.copy(mesh.rotation);
      outline.scale.copy(mesh.scale);
      outline.castShadow = false;
      outline.receiveShadow = false;
      parent.add(outline);
    }

    return disposables;
  }

  /**
   * Loads a sculpted 3D environment prop `.glb` listed in `/models/env/manifest.json`
   * and extracts its normalized mesh parts + bounding box for single-draw-call GPU instancing.
   */
  public async loadEnvironmentProp(filename: string): Promise<LoadedEnvPropTemplate | null> {
    if (this.disposed) return null;
    const available = await this.ensureEnvManifest();
    if (!available.has(filename)) return null;

    const gltf = await this.fetchTemplate(`env:${filename}`, `/models/env/${filename}`);
    if (!gltf || this.disposed) return null;

    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const parts: LoadedEnvMeshPart[] = [];
    gltf.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      parts.push({
        geometry: obj.geometry,
        material: mat instanceof THREE.MeshStandardMaterial ? mat : null,
        localMatrix: obj.matrixWorld.clone(),
      });
    });

    if (parts.length === 0) return null;
    return { parts, size, minY: box.min.y, centerX: center.x, centerZ: center.z };
  }

  /**
   * Blueprint Section 0 Rule 7: release cached GLTF templates not in `keepSpeciesIds` to keep VRAM < 350MB.
   */
  public releaseUnused(keepSpeciesIds: ReadonlySet<string>): void {
    for (const [id, entry] of this.cache) {
      if (!id.startsWith('env:') && !keepSpeciesIds.has(id)) {
        disposeObjectSubtree(entry.gltf.scene);
        this.cache.delete(id);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const entry of this.cache.values()) {
      disposeObjectSubtree(entry.gltf.scene);
    }
    this.cache.clear();
    this.inflight.clear();
    this.dracoLoader.dispose();
  }

  private async ensureEnvManifest(): Promise<Set<string>> {
    if (this.envAvailableFiles) return this.envAvailableFiles;
    if (this.envManifestPromise) return this.envManifestPromise;

    this.envManifestPromise = fetch('/models/env/manifest.json')
      .then(async (res) => {
        if (!res.ok) return new Set<string>();
        const json = (await res.json()) as Partial<ModelManifest>;
        return new Set(Array.isArray(json.available) ? json.available : []);
      })
      .catch(() => new Set<string>())
      .then((set) => {
        this.envAvailableFiles = set;
        return set;
      });

    return this.envManifestPromise;
  }

  private async ensureManifest(): Promise<Set<string>> {
    if (this.availableFiles) return this.availableFiles;
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = fetch('/models/monsters/manifest.json')
      .then(async (res) => {
        if (!res.ok) return new Set<string>();
        const json = (await res.json()) as Partial<ModelManifest>;
        return new Set(Array.isArray(json.available) ? json.available : []);
      })
      .catch(() => new Set<string>())
      .then((set) => {
        this.availableFiles = set;
        return set;
      });

    return this.manifestPromise;
  }

  private async fetchTemplate(speciesId: string, modelPath: string): Promise<GLTF | null> {
    const cached = this.cache.get(speciesId);
    if (cached) return cached.gltf;

    const existing = this.inflight.get(speciesId);
    if (existing) return existing;

    const promise = this.gltfLoader
      .loadAsync(modelPath)
      .then((gltf) => {
        if (this.disposed) {
          disposeObjectSubtree(gltf.scene);
          return null;
        }
        this.cache.set(speciesId, { gltf, modelPath });
        return gltf;
      })
      .catch(() => null)
      .finally(() => {
        this.inflight.delete(speciesId);
      });

    this.inflight.set(speciesId, promise);
    return promise;
  }
}
