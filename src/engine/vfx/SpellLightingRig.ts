import * as THREE from 'three/webgpu';
import type { BiomeConfig, ElementType } from '../../types/arena';

const ELEMENT_LIGHT_HEX: Record<ElementType, string> = {
  Fire: '#ff7a18',
  Thunder: '#38bdf8',
  Dark: '#c084fc',
};

/**
 * Dynamic Real-Time Spell Lighting Rig + Biome Sky IBL (PMREMGenerator) + Sleek 4-Corner Lock-On Reticle.
 * Casts real-time warm orange/cyan light onto castle stonework & meadow grass from fireballs & blasts,
 * and bakes authentic sky reflections into `scene.environment` for rich PBR depth.
 */
export class SpellLightingRig {
  public readonly root = new THREE.Group();

  private readonly projectileLight: THREE.PointLight;
  private readonly impactLight: THREE.PointLight;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRenderTarget: THREE.RenderTarget | null = null;
  private impactAge = 99;
  private impactPeak = 0;

  constructor() {
    this.root.name = 'SpellLightingRig';
    this.projectileLight = new THREE.PointLight('#ff7a18', 0, 38, 1.5);
    this.impactLight = new THREE.PointLight('#ff9a2e', 0, 56, 1.4);
    this.root.add(this.projectileLight, this.impactLight);
  }

  /** Bakes a fast procedural Sky-Hemisphere + Sun IBL cubemap into `scene.environment`. */
  public applyBiomeIbl(renderer: THREE.WebGPURenderer, scene: THREE.Scene, biome: BiomeConfig): void {
    try {
      if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
      const iblScene = new THREE.Scene();
      iblScene.background = new THREE.Color(biome.skyMid);

      const hemi = new THREE.HemisphereLight(biome.skyHorizon, biome.hemiGround, 2.2);
      const sun = new THREE.DirectionalLight(biome.sunColor, 3.4);
      sun.position.set(...biome.sunPosition);
      iblScene.add(hemi, sun);

      // Sky & warm sun bounce cards so PBR stone/metal reflects crisp horizon highlights
      const skySphere = new THREE.Mesh(
        new THREE.SphereGeometry(20, 16, 12),
        new THREE.MeshBasicMaterial({ color: biome.skyHorizon, side: THREE.BackSide }),
      );
      const sunOrb = new THREE.Mesh(
        new THREE.SphereGeometry(3.2, 12, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(biome.sunColor).multiplyScalar(3.0) }),
      );
      sunOrb.position.set(...biome.sunPosition).normalize().multiplyScalar(15);
      const groundDisc = new THREE.Mesh(
        new THREE.SphereGeometry(19, 12, 8, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
        new THREE.MeshBasicMaterial({ color: biome.groundBaseColor, side: THREE.BackSide }),
      );
      iblScene.add(skySphere, sunOrb, groundDisc);

      const prev = this.envRenderTarget;
      this.envRenderTarget = this.pmrem.fromScene(iblScene, 0.04);
      scene.environment = this.envRenderTarget.texture;
      scene.environmentIntensity = biome.id === 'SEC_01' ? 0.65 : 0.72;
      prev?.dispose();

      skySphere.geometry.dispose();
      (skySphere.material as THREE.Material).dispose();
      sunOrb.geometry.dispose();
      (sunOrb.material as THREE.Material).dispose();
      groundDisc.geometry.dispose();
      (groundDisc.material as THREE.Material).dispose();
    } catch {
      // Safe no-op if PMREM encounters an unsupported driver state
    }
  }

  public flashImpact(origin: THREE.Vector3, element: ElementType, intensity = 58): void {
    this.impactLight.position.copy(origin);
    this.impactLight.color.set(ELEMENT_LIGHT_HEX[element]);
    this.impactPeak = intensity;
    this.impactAge = 0;
    this.impactLight.intensity = intensity;
  }

  public trackProjectile(pos: THREE.Vector3 | null, element: ElementType = 'Fire'): void {
    if (!pos) {
      this.projectileLight.intensity = 0;
      return;
    }
    this.projectileLight.position.copy(pos);
    this.projectileLight.color.set(ELEMENT_LIGHT_HEX[element]);
    this.projectileLight.intensity = 30;
  }

  public update(dt: number): void {
    if (this.impactAge < 0.75) {
      this.impactAge += dt;
      const t = Math.min(1, this.impactAge / 0.75);
      this.impactLight.intensity = this.impactPeak * Math.pow(1 - t, 2.1);
    } else if (this.impactLight.intensity > 0) {
      this.impactLight.intensity = 0;
    }
  }

  public dispose(): void {
    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    this.root.clear();
  }
}

/** Builds a sleek AAA 4-corner glowing Lock-On diamond reticle (replaces thick pink torus). */
export function createLockOnReticle(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#38bdf8').multiplyScalar(1.65),
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const barGeo = new THREE.PlaneGeometry(1.15, 0.13);
  for (let i = 0; i < 4; i++) {
    const corner = new THREE.Group();
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const hBar = new THREE.Mesh(barGeo, mat);
    const vBar = new THREE.Mesh(barGeo, mat);
    hBar.position.set(0.48, 0, 0);
    vBar.rotation.z = Math.PI / 2;
    vBar.position.set(0, 0.48, 0);
    corner.add(hBar, vBar);
    corner.position.set(Math.cos(ang) * 3.1, Math.sin(ang) * 3.1, 0);
    corner.rotation.z = ang + Math.PI * 0.75;
    group.add(corner);
  }
  return group;
}
