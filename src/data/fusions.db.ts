import type { FusionRecipe } from '../types/progression';

/**
 * DNA Jogress Fusion Recipes (Blueprint Section 4.E & 7.B):
 * Requires 2x Ultimate Lv.35+ + 1,500 Bits.
 * Inherits 25% of both parents' trained stats + 1 Signature Skill + 2 chosen skills.
 */
export const FUSION_RECIPES: readonly FusionRecipe[] = [
  {
    id: 'RCP_FUS_001',
    resultSpeciesId: 'FUS_001',
    parentASpeciesId: 'MON_004',
    parentBSpeciesId: 'MON_014',
    minLevel: 35,
    costBits: 1500,
    signatureSkillId: 'SIG_001',
    maxInheritedSkills: 2,
    statInheritRatio: 0.25,
    lore: 'Menyatukan jiwa ksatria api Ignisaur dan samurai petir Thundergarm menjadi penguasa badai plasma ganda.',
  },
  {
    id: 'RCP_FUS_002',
    resultSpeciesId: 'FUS_002',
    parentASpeciesId: 'MON_014',
    parentBSpeciesId: 'MON_024',
    minLevel: 35,
    costBits: 1500,
    signatureSkillId: 'SIG_002',
    maxInheritedSkills: 2,
    statInheritRatio: 0.25,
    lore: 'Pedang halilintar Thundergarm berpadu dengan singularitas dimensi Omegawraith melahirkan tebasan teleportasi kilat.',
  },
  {
    id: 'RCP_FUS_003',
    resultSpeciesId: 'FUS_003',
    parentASpeciesId: 'MON_004',
    parentBSpeciesId: 'MON_024',
    minLevel: 35,
    costBits: 1500,
    signatureSkillId: 'SIG_003',
    maxInheritedSkills: 2,
    statInheritRatio: 0.25,
    lore: 'Fusi surya dan ruang hampa yang membengkokkan waktu arena dengan kubah distorsi Eternal Singularity.',
  },
];

export const FUSION_RECIPES_BY_ID: Readonly<Record<string, FusionRecipe>> = Object.fromEntries(
  FUSION_RECIPES.map((r) => [r.id, r]),
);

export function getFusionRecipe(id: string): FusionRecipe | undefined {
  return FUSION_RECIPES_BY_ID[id];
}
