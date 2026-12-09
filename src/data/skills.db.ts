import type { ElementType } from '../types/arena';
import type { HotbarSlotEntry, SkillDefinition, SkillDeliveryKind, SkillGrade } from '../types/combat';
import type { MonsterSpecies, MonsterStage } from '../types/monster';
import type { ForceFieldType } from '../types/physics';

const STAGE_ORDER: Record<MonsterStage, number> = { Seed: 0, Rookie: 1, Champion: 2, Ultimate: 3, Sovereign: 4 };
const STAGE_GRADE: Record<MonsterStage, SkillGrade> = { Seed: 1, Rookie: 1, Champion: 2, Ultimate: 3, Sovereign: 4 };
const GRADE_VFX: Record<SkillGrade, number> = { 1: 0.92, 2: 1.32, 3: 1.82, 4: 2.4 };
const GRADE_PWR_MULT: Record<SkillGrade, number> = { 1: 1.0, 2: 1.4, 3: 1.9, 4: 2.55 };
const GRADE_RAD_MULT: Record<SkillGrade, number> = { 1: 1.0, 2: 1.28, 3: 1.58, 4: 1.95 };

interface SlotBlueprint {
  slot: number;
  keyHint: string;
  minStage: MonsterStage;
  delivery: SkillDeliveryKind;
  forceType: ForceFieldType;
  iconPath: string;
  basePower: number;
  cooldownSec: number;
  chargeSec: number;
  projectileSpeed: number;
  knockback: number;
  forceRadius: number;
  forceStrength: number;
  lift?: number;
  spin?: number;
  duration?: number;
  isUltimate?: boolean;
  names: Record<SkillGrade, string>;
}

const ELEMENT_ACCENT: Record<ElementType, string> = {
  Fire: 'from-amber-500/85 to-rose-600/85 border-amber-300/80 text-white',
  Thunder: 'from-sky-500/85 to-indigo-600/85 border-cyan-300/80 text-white',
  Dark: 'from-purple-600/85 to-fuchsia-600/85 border-fuchsia-300/80 text-white',
};

const ELEMENT_STATUS: Record<ElementType, 'Burn' | 'Shock' | 'VoidSlow'> = {
  Fire: 'Burn',
  Thunder: 'Shock',
  Dark: 'VoidSlow',
};

const ELEMENT_SLOTS: Record<ElementType, readonly SlotBlueprint[]> = {
  Fire: [
    {
      slot: 0, keyHint: '1', minStage: 'Rookie', delivery: 'orb', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/fire_1.jpg', basePower: 80, cooldownSec: 1.3, chargeSec: 0.2,
      projectileSpeed: 64, knockback: 22, forceRadius: 11, forceStrength: 34,
      names: { 1: 'Ember Orb', 2: 'Blaze Sphere', 3: 'Inferno Bomb', 4: 'Solar Fireball' },
    },
    {
      slot: 1, keyHint: '2', minStage: 'Rookie', delivery: 'volley', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/fire_volley.jpg', basePower: 42, cooldownSec: 2.2, chargeSec: 0.22,
      projectileSpeed: 66, knockback: 14, forceRadius: 9, forceStrength: 28,
      names: { 1: 'Ember Volley', 2: 'Flame Barrage', 3: 'Crimson Hail', 4: 'Inferno Volley' },
    },
    {
      slot: 2, keyHint: '3', minStage: 'Rookie', delivery: 'laser', forceType: 'DirectionalBeam',
      iconPath: '/icons/skills/fire_laser.jpg', basePower: 112, cooldownSec: 3.0, chargeSec: 0.28,
      projectileSpeed: 0, knockback: 38, forceRadius: 6.2, forceStrength: 62, duration: 1.45,
      names: { 1: 'Flame Ray', 2: 'Solar Beam', 3: 'Hyperion Laser', 4: 'Helios Flame Laser' },
    },
    {
      slot: 3, keyHint: '4', minStage: 'Champion', delivery: 'tornado', forceType: 'TornadoLift',
      iconPath: '/icons/skills/fire_tornado.jpg', basePower: 132, cooldownSec: 4.2, chargeSec: 0.3,
      projectileSpeed: 0, knockback: 32, forceRadius: 17, forceStrength: 40, lift: 42, spin: 34, duration: 3.4, isUltimate: true,
      names: { 1: 'Fire Whirl', 2: 'Blaze Vortex', 3: 'Inferno Cyclone', 4: 'Crimson Fire Tornado' },
    },
    {
      slot: 4, keyHint: '5', minStage: 'Ultimate', delivery: 'pillar', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/fire_4.jpg', basePower: 155, cooldownSec: 4.8, chargeSec: 0.34,
      projectileSpeed: 0, knockback: 48, forceRadius: 18, forceStrength: 66, duration: 2.1, isUltimate: true,
      names: { 1: 'Sky Flame', 2: 'Flame Pillar', 3: 'Solar Judgment', 4: 'Pillar of Purgatory' },
    },
    {
      slot: 5, keyHint: '6', minStage: 'Ultimate', delivery: 'cataclysm', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/fire_meteor.jpg', basePower: 185, cooldownSec: 6.2, chargeSec: 0.42,
      projectileSpeed: 56, knockback: 60, forceRadius: 25, forceStrength: 82, isUltimate: true,
      names: { 1: 'Magma Fall', 2: 'Crimson Meteor', 3: 'Helios Meteor', 4: 'Cataclysm Meteor Impact' },
    },
    {
      slot: 6, keyHint: '7', minStage: 'Sovereign', delivery: 'overhead', forceType: 'VortexPull',
      iconPath: '/icons/skills/fire_5.jpg', basePower: 220, cooldownSec: 7.5, chargeSec: 0.48,
      projectileSpeed: 40, knockback: 70, forceRadius: 30, forceStrength: 92, isUltimate: true,
      names: { 1: 'Mini Sun', 2: 'Solar Core', 3: 'Cruel Sun', 4: 'Sovereign Solar Sun' },
    },
  ],
  Thunder: [
    {
      slot: 0, keyHint: '1', minStage: 'Rookie', delivery: 'orb', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/thunder_orb.jpg', basePower: 78, cooldownSec: 1.2, chargeSec: 0.18,
      projectileSpeed: 74, knockback: 20, forceRadius: 10.5, forceStrength: 32,
      names: { 1: 'Static Spark', 2: 'Volt Sphere', 3: 'Plasma Ball', 4: 'Ball Lightning' },
    },
    {
      slot: 1, keyHint: '2', minStage: 'Rookie', delivery: 'volley', forceType: 'TunnelCleave',
      iconPath: '/icons/skills/thunder_volley.jpg', basePower: 40, cooldownSec: 2.0, chargeSec: 0.2,
      projectileSpeed: 78, knockback: 13, forceRadius: 8.5, forceStrength: 28,
      names: { 1: 'Spark Needles', 2: 'Volt Fan', 3: 'Plasma Javelins', 4: 'Plasma Needle Fan' },
    },
    {
      slot: 2, keyHint: '3', minStage: 'Rookie', delivery: 'laser', forceType: 'DirectionalBeam',
      iconPath: '/icons/skills/thunder_3.jpg', basePower: 116, cooldownSec: 2.9, chargeSec: 0.26,
      projectileSpeed: 0, knockback: 42, forceRadius: 6.0, forceStrength: 66, duration: 1.4,
      names: { 1: 'Arc Beam', 2: 'Volt Railgun', 3: 'Plasma Cannon', 4: 'Railgun Hyper-Beam' },
    },
    {
      slot: 3, keyHint: '4', minStage: 'Champion', delivery: 'tornado', forceType: 'TornadoLift',
      iconPath: '/icons/skills/thunder_4.jpg', basePower: 134, cooldownSec: 4.0, chargeSec: 0.3,
      projectileSpeed: 0, knockback: 34, forceRadius: 18, forceStrength: 42, lift: 44, spin: 36, duration: 3.5, isUltimate: true,
      names: { 1: 'Storm Cyclone', 2: 'Volt Tempest', 3: 'Raijin Hurricane', 4: 'Tempest Thunder Cyclone' },
    },
    {
      slot: 4, keyHint: '5', minStage: 'Ultimate', delivery: 'pillar', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/thunder_5.jpg', basePower: 158, cooldownSec: 4.6, chargeSec: 0.32,
      projectileSpeed: 0, knockback: 46, forceRadius: 17, forceStrength: 68, duration: 1.8, isUltimate: true,
      names: { 1: 'Sky Bolt', 2: 'Thunder Strike', 3: 'Orbital Bolts', 4: "Heaven's Thunder Pillars" },
    },
    {
      slot: 5, keyHint: '6', minStage: 'Ultimate', delivery: 'cataclysm', forceType: 'TunnelCleave',
      iconPath: '/icons/skills/thunder_stormblade.jpg', basePower: 188, cooldownSec: 6.0, chargeSec: 0.4,
      projectileSpeed: 72, knockback: 62, forceRadius: 24, forceStrength: 84, isUltimate: true,
      names: { 1: 'Plasma Blade', 2: 'Sky Greatsword', 3: 'Mjolnir Swordfall', 4: 'Astral Storm Judgment' },
    },
    {
      slot: 6, keyHint: '7', minStage: 'Sovereign', delivery: 'overhead', forceType: 'VortexPull',
      iconPath: '/icons/skills/thunder_2.jpg', basePower: 228, cooldownSec: 7.4, chargeSec: 0.46,
      projectileSpeed: 54, knockback: 74, forceRadius: 32, forceStrength: 96, isUltimate: true,
      names: { 1: 'Spark Drake', 2: 'Volt Wyrm', 3: 'Raijin Serpent', 4: "Indra's Thunder Dragon" },
    },
  ],
  Dark: [
    {
      slot: 0, keyHint: '1', minStage: 'Rookie', delivery: 'orb', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/dark_1.jpg', basePower: 80, cooldownSec: 1.3, chargeSec: 0.2,
      projectileSpeed: 66, knockback: 22, forceRadius: 11, forceStrength: 34,
      names: { 1: 'Glitch Orb', 2: 'Shadow Sphere', 3: 'Abyssal Orb', 4: 'Void Star' },
    },
    {
      slot: 1, keyHint: '2', minStage: 'Rookie', delivery: 'volley', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/dark_2.jpg', basePower: 42, cooldownSec: 2.2, chargeSec: 0.22,
      projectileSpeed: 70, knockback: 14, forceRadius: 9, forceStrength: 28,
      names: { 1: 'Phantom Daggers', 2: 'Shade Barrage', 3: 'Rift Needles', 4: 'Oblivion Volley' },
    },
    {
      slot: 2, keyHint: '3', minStage: 'Rookie', delivery: 'laser', forceType: 'DirectionalBeam',
      iconPath: '/icons/skills/dark_3.jpg', basePower: 114, cooldownSec: 3.0, chargeSec: 0.28,
      projectileSpeed: 0, knockback: 40, forceRadius: 6.2, forceStrength: 64, duration: 1.5,
      names: { 1: 'Null Ray', 2: 'Umbral Laser', 3: 'Void Beam', 4: 'Abyssal Hyper-Ray' },
    },
    {
      slot: 3, keyHint: '4', minStage: 'Champion', delivery: 'tornado', forceType: 'TornadoLift',
      iconPath: '/icons/skills/dark_4.jpg', basePower: 136, cooldownSec: 4.2, chargeSec: 0.32,
      projectileSpeed: 0, knockback: 34, forceRadius: 18, forceStrength: 40, lift: 40, spin: 34, duration: 3.5, isUltimate: true,
      names: { 1: 'Shadow Whirl', 2: 'Phantom Cyclone', 3: 'Eclipse Maelstrom', 4: 'Abyssal Tempest' },
    },
    {
      slot: 4, keyHint: '5', minStage: 'Ultimate', delivery: 'pillar', forceType: 'VortexPull',
      iconPath: '/icons/skills/dark_5.jpg', basePower: 160, cooldownSec: 4.8, chargeSec: 0.34,
      projectileSpeed: 0, knockback: 48, forceRadius: 18, forceStrength: -66, duration: 2.1, isUltimate: true,
      names: { 1: 'Void Spire', 2: 'Abyssal Column', 3: 'Rift Judgment', 4: 'Pillar of Oblivion' },
    },
    {
      slot: 5, keyHint: '6', minStage: 'Ultimate', delivery: 'cataclysm', forceType: 'RadialImpulse',
      iconPath: '/icons/skills/dark_eclipse.jpg', basePower: 190, cooldownSec: 6.2, chargeSec: 0.42,
      projectileSpeed: 58, knockback: 62, forceRadius: 26, forceStrength: 84, isUltimate: true,
      names: { 1: 'Dark Moon', 2: 'Eclipse Fall', 3: 'Obsidian Moonfall', 4: 'Cataclysm Eclipse' },
    },
    {
      slot: 6, keyHint: '7', minStage: 'Sovereign', delivery: 'overhead', forceType: 'VortexPull',
      iconPath: '/icons/skills/dark_singularity.jpg', basePower: 228, cooldownSec: 7.6, chargeSec: 0.48,
      projectileSpeed: 40, knockback: 72, forceRadius: 32, forceStrength: -95, isUltimate: true,
      names: { 1: 'Void Core', 2: 'Black Star', 3: 'Singularity Core', 4: 'Eternal Singularity' },
    },
  ],
};

function buildSlotSkill(element: ElementType, bp: SlotBlueprint, grade: SkillGrade): SkillDefinition {
  const id = `SKL_${element.toUpperCase()}_S${bp.slot + 1}_G${grade}`;
  const name = bp.names[grade];
  const socket = bp.delivery === 'volley' || bp.delivery === 'overhead'
    ? 'socket_core'
    : bp.delivery === 'tornado' || bp.delivery === 'pillar' || bp.delivery === 'cataclysm'
      ? 'socket_core'
      : 'socket_mouth';
  return {
    id,
    name,
    shortLabel: name,
    keyHint: bp.keyHint,
    element,
    delivery: bp.delivery,
    grade,
    minStage: bp.minStage,
    iconPath: bp.iconPath,
    vfxScale: GRADE_VFX[grade],
    power: Math.round(bp.basePower * GRADE_PWR_MULT[grade]),
    chargeSec: bp.chargeSec,
    cooldownSec: bp.cooldownSec,
    projectileSpeed: bp.projectileSpeed,
    knockback: Math.round(bp.knockback * (0.85 + grade * 0.16)),
    statusEffect: ELEMENT_STATUS[element],
    socket,
    forceType: bp.forceType,
    forceRadius: Number((bp.forceRadius * GRADE_RAD_MULT[grade]).toFixed(1)),
    forceStrength: Math.round(bp.forceStrength * GRADE_RAD_MULT[grade]),
    lift: bp.lift ? Math.round(bp.lift * (0.9 + grade * 0.14)) : undefined,
    spin: bp.spin,
    duration: bp.duration,
    isUltimate: bp.isUltimate || (grade === 4 && bp.slot >= 4),
    accentClass: ELEMENT_ACCENT[element],
  };
}

const ALL_GENERATED: SkillDefinition[] = [
  {
    id: 'SKL_001', name: 'Elemental Bolt', shortLabel: 'Bolt', keyHint: 'Click',
    element: 'Fire', delivery: 'orb', grade: 1, minStage: 'Seed',
    iconPath: '/icons/skills/fire_1.jpg', vfxScale: 0.78, power: 55, chargeSec: 0.18, cooldownSec: 0.6,
    projectileSpeed: 68, knockback: 15, socket: 'socket_mouth', forceType: 'RadialImpulse',
    forceRadius: 8.0, forceStrength: 26, accentClass: ELEMENT_ACCENT.Fire,
  },
];

for (const elem of ['Fire', 'Thunder', 'Dark'] as const) {
  for (const bp of ELEMENT_SLOTS[elem]) {
    for (const g of [1, 2, 3, 4] as const) {
      ALL_GENERATED.push(buildSlotSkill(elem, bp, g));
    }
  }
}

export const SKILLS_LIST: readonly SkillDefinition[] = ALL_GENERATED;
export const SKILLS_BY_ID: Readonly<Record<string, SkillDefinition>> = Object.fromEntries(
  SKILLS_LIST.map((s) => [s.id, s]),
);

/**
 * Returns the 7-slot Elemental & Stage-Scaled Combat Hotbar for any monster species:
 * Rookie unlocks 1-3 (Orb, Volley, Laser), Champion unlocks 4 (Tornado),
 * Ultimate unlocks 5-6 (Sky Pillar, Sky Cataclysm), Sovereign unlocks 7 (Overhead Sun / Supernova)!
 */
export function getHotbarForSpecies(species: MonsterSpecies): HotbarSlotEntry[] {
  const stageRank = STAGE_ORDER[species.stage];
  const grade = STAGE_GRADE[species.stage];
  const primary = species.elements[0];
  const secondary = species.elements[1] ?? primary;

  return ELEMENT_SLOTS[primary].map((_, idx) => {
    const useElem = species.elements.length > 1 && (idx === 1 || idx === 3 || idx === 5) ? secondary : primary;
    const slotBp = ELEMENT_SLOTS[useElem][idx];
    const id = `SKL_${useElem.toUpperCase()}_S${idx + 1}_G${grade}`;
    const unlocked = stageRank >= STAGE_ORDER[slotBp.minStage] || (species.stage === 'Seed' && idx < 2);
    return {
      slot: idx,
      skill: SKILLS_BY_ID[id] ?? SKILLS_BY_ID.SKL_001,
      unlocked,
      requiredStage: slotBp.minStage,
    };
  });
}

export const PLAYER_COMBAT_HOTBAR: readonly SkillDefinition[] = ELEMENT_SLOTS.Fire.map(
  (_, idx) => SKILLS_BY_ID[`SKL_FIRE_S${idx + 1}_G2`],
);

export function getSkillById(id: string): SkillDefinition {
  return SKILLS_BY_ID[id] ?? SKILLS_BY_ID.SKL_001;
}
