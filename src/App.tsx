import { useCallback, useEffect, useRef, useState } from 'react';
import { BattleHUD } from './components/BattleHUD';
import { CampaignMapModal } from './components/CampaignMapModal';
import { CyberLabModal } from './components/CyberLabModal';
import { FusionChamber } from './components/FusionChamber';
import { GameBootLoader } from './components/GameBootLoader';
import { HatcheryDex } from './components/HatcheryDex';
import { MonsterShowcaseModal } from './components/MonsterShowcaseModal';
import { WebGPUFallback } from './components/WebGPUFallback';
import { computeEffectiveStats } from './data/campaign.db';
import { getMonsterSpecies } from './data/monsters.db';
import { ArenaScene } from './engine/ArenaScene';
import { ARENA_CONSTANTS, BIOME_CONFIGS } from './engine/biomes';
import { useGameStore } from './store/useGameStore';
import type { ArenaTelemetry, EngineStatus, SectorId } from './types/arena';
import type { ActiveEncounterSpec, HubModalKind } from './types/progression';

const INITIAL_TELEMETRY: ArenaTelemetry = {
  backend: 'WebGPU',
  fps: 60,
  sectorId: 'SEC_01',
  altitude: 10.0,
  radialDist: 26.0,
  speed: 0,
  grassCount: BIOME_CONFIGS.SEC_01.grassCount,
  treeCount: BIOME_CONFIGS.SEC_01.treeCount,
  isletCount: ARENA_CONSTANTS.ISLET_COUNT,
  activeDecals: 0,
  maxDecals: ARENA_CONSTANTS.MAX_DECALS,
  lockOnEnabled: false,
  cameraPreset: 'mid',
  graphicsQuality: 'high',
  timeOfDay: 'day',
  dashCooldown: 0,
  forcefieldProximity: 0,
  audioUnlocked: false,
  audioMuted: false,
  activeDevice: 'keyboard',
  gamepadName: null,
  physics: {
    backend: 'three-avbd',
    totalBlocks: 0,
    totalWelds: 0,
    brokenWelds: 0,
    activeForceFields: 0,
    rewinding: false,
    rewindProgress: 0,
    activeOrbs: 0,
    synchroEnergy: 0,
  },
  playerMonster: {
    speciesId: 'MON_002',
    speciesName: 'Dracobit',
    stage: 'Rookie',
    source: 'procedural',
    activeAnim: 'idle',
    dissolving: false,
    socketsFound: 3,
  },
  targetMonster: {
    speciesId: 'MON_013A',
    speciesName: 'Raikogarou',
    stage: 'Champion',
    source: 'procedural',
    activeAnim: 'fly',
    dissolving: false,
    socketsFound: 3,
  },
  combat: {
    phase: 'active',
    combatEngaged: false,
    playerHp: 850,
    playerMaxHp: 850,
    enemyHp: 1440,
    enemyMaxHp: 1440,
    playerStatus: null,
    enemyStatus: null,
    enemyAiState: 'ORBIT_ENGAGE',
    enemyWarped: false,
    workerReady: false,
    hitStopCount: 0,
    wallSmashCount: 0,
    activeMagicCircles: 0,
    activeProjectiles: 0,
    chargeSlot: null,
    chargeSkillName: null,
    chargeRatio: 0,
    chargeElement: null,
    trainingMode: false,
    trainingDummyPassive: true,
    lastHitDamage: 0,
    comboDamage: 0,
    cooldowns: {},
    recentCallouts: [],
  },
};

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const arenaRef = useRef<ArenaScene | null>(null);
  const prevPhaseRef = useRef<ArenaTelemetry['combat']['phase']>('active');

  const [status, setStatus] = useState<EngineStatus>({ phase: 'initializing' });
  const [telemetry, setTelemetry] = useState<ArenaTelemetry>(INITIAL_TELEMETRY);

  const save = useGameStore((s) => s.save);
  const hydrated = useGameStore((s) => s.hydrated);
  const activeModal = useGameStore((s) => s.activeModal);
  const activeEncounter = useGameStore((s) => s.activeEncounter);
  const lastReward = useGameStore((s) => s.lastReward);
  const lastToast = useGameStore((s) => s.lastToast);
  const hydrate = useGameStore((s) => s.hydrate);
  const setActiveModal = useGameStore((s) => s.setActiveModal);
  const clearLastReward = useGameStore((s) => s.clearLastReward);
  const clearToast = useGameStore((s) => s.clearToast);
  const resolveBattleOutcome = useGameStore((s) => s.resolveBattleOutcome);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!lastToast) return;
    const t = window.setTimeout(() => clearToast(), 3800);
    return () => window.clearTimeout(t);
  }, [lastToast, clearToast]);

  useEffect(() => {
    arenaRef.current?.input.setPaused(activeModal !== 'none');
    arenaRef.current?.setRenderPaused(activeModal === 'showcase');
  }, [activeModal]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const arena = new ArenaScene(el);

    void arena.init('SEC_01').then((res) => {
      if (cancelled) {
        arena.dispose();
        return;
      }
      if (!res.ok) {
        arena.dispose();
        setStatus({
          phase: res.reason === 'renderer-error' ? 'error' : 'unsupported',
          message: res.message,
        });
        return;
      }

      arenaRef.current = arena;
      setTelemetry(arena.getTelemetry());
      setStatus({ phase: 'ready' });
    });

    const intervalId = window.setInterval(() => {
      const currentArena = arenaRef.current;
      if (!currentArena) return;
      const snap = currentArena.getTelemetry();
      setTelemetry(snap);

      const prevPhase = prevPhaseRef.current;
      if (prevPhase === 'active' && snap.combat.phase !== 'active') {
        resolveBattleOutcome(snap.combat.phase === 'victory');
      }
      prevPhaseRef.current = snap.combat.phase;
    }, 100);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      arenaRef.current = null;
      arena.dispose();
    };
  }, [resolveBattleOutcome]);

  // Sync persisted active lead monster once both IndexedDB save and WebGPU Arena are ready
  useEffect(() => {
    if (!hydrated || status.phase !== 'ready' || !arenaRef.current) return;
    const lead = useGameStore.getState().getLeadMonster();
    const sp = getMonsterSpecies(lead.speciesId);
    const eff = computeEffectiveStats(lead, sp);
    arenaRef.current.syncPlayerLead(sp.id, eff.hp);
  }, [hydrated, status.phase]);

  const handleSelectBiome = useCallback((sectorId: SectorId) => {
    const arena = arenaRef.current;
    if (!arena) return;
    void arena.setBiome(sectorId).then(() => {
      if (arenaRef.current === arena) setTelemetry(arena.getTelemetry());
    });
  }, []);

  const handleDeployEncounter = useCallback((encounter: ActiveEncounterSpec) => {
    const arena = arenaRef.current;
    if (!arena) return;
    const lead = useGameStore.getState().getLeadMonster();
    const sp = getMonsterSpecies(lead.speciesId);
    const eff = computeEffectiveStats(lead, sp);
    prevPhaseRef.current = 'active';
    void arena
      .startCampaignEncounter({
        sectorId: encounter.sectorId,
        playerSpeciesId: sp.id,
        playerEffectiveHp: eff.hp,
        enemySpeciesId: encounter.enemySpeciesId,
        enemyHpMultiplier: encounter.enemyHpMultiplier,
        nodeTitle: encounter.nodeTitle,
      })
      .then(() => {
        if (arenaRef.current === arena) setTelemetry(arena.getTelemetry());
      });
  }, []);

  const handleSyncLeadToArena = useCallback((speciesId: string, effectiveHp: number) => {
    arenaRef.current?.syncPlayerLead(speciesId, effectiveHp);
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleOpenModal = useCallback(
    (modal: HubModalKind) => setActiveModal(modal),
    [setActiveModal],
  );

  const handleToggleLockOn = useCallback(() => {
    arenaRef.current?.toggleLockOn();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleCycleCameraPreset = useCallback(() => {
    arenaRef.current?.cycleCameraPreset();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleTriggerDash = useCallback(() => {
    arenaRef.current?.triggerDashBurst();
  }, []);

  const handleCastSkill = useCallback((skillId: string) => {
    arenaRef.current?.castSkill(skillId);
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleBeginSkillHold = useCallback((slot: number) => {
    arenaRef.current?.beginSkillHold(slot);
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleReleaseSkillHold = useCallback(() => {
    arenaRef.current?.releaseSkillHold();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleTriggerRewind = useCallback(() => {
    arenaRef.current?.triggerRewind();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleWarpEvolve = useCallback((speciesId?: string) => {
    arenaRef.current?.warpEvolvePlayer(speciesId);
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleSelectOpponent = useCallback((speciesId: string) => {
    arenaRef.current?.setOpponentSpecies(speciesId);
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleToggleGraphicsQuality = useCallback(() => {
    arenaRef.current?.toggleGraphicsQuality();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleCycleTimeOfDay = useCallback(() => {
    arenaRef.current?.cycleTimeOfDay();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleRematch = useCallback(() => {
    clearLastReward();
    prevPhaseRef.current = 'active';
    const enc = useGameStore.getState().activeEncounter;
    const lead = useGameStore.getState().getLeadMonster();
    const sp = getMonsterSpecies(lead.speciesId);
    const eff = computeEffectiveStats(lead, sp);
    const arena = arenaRef.current;
    const isWarpedDemo = arena ? arena.getTelemetry().playerMonster.speciesId !== sp.id : false;
    arena?.resetDuel(
      enc?.enemySpeciesId ?? 'MON_013A',
      enc?.enemyHpMultiplier ?? 1.0,
      isWarpedDemo ? undefined : eff.hp,
      enc?.nodeTitle,
    );
    if (arena) setTelemetry(arena.getTelemetry());
  }, [clearLastReward]);

  const handleToggleTraining = useCallback(() => {
    const arena = arenaRef.current;
    if (!arena) return;
    const next = !arena.getTelemetry().combat.trainingMode;
    arena.setTrainingMode(next);
    setTelemetry(arena.getTelemetry());
  }, []);

  const handleToggleTrainingDummy = useCallback(() => {
    const arena = arenaRef.current;
    if (!arena) return;
    const next = !arena.getTelemetry().combat.trainingDummyPassive;
    arena.setTrainingDummyPassive(next);
    setTelemetry(arena.getTelemetry());
  }, []);

  const handleToggleMute = useCallback(() => {
    arenaRef.current?.audio.toggleMute();
    if (arenaRef.current) setTelemetry(arenaRef.current.getTelemetry());
  }, []);

  const handleVirtualStick = useCallback((x: number, y: number) => {
    arenaRef.current?.input.setVirtualStick(x, y);
  }, []);

  const handleVirtualVertical = useCallback((v: number) => {
    arenaRef.current?.input.setVirtualVertical(v);
  }, []);

  const handleVirtualDash = useCallback((active: boolean) => {
    arenaRef.current?.input.setVirtualDash(active);
  }, []);

  if (status.phase === 'unsupported' || status.phase === 'error') {
    return <WebGPUFallback message={status.message} />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#050814]">
      <div ref={containerRef} className="h-full w-full" />

      <GameBootLoader ready={status.phase === 'ready'} />

      {status.phase === 'ready' && (
        <>
          <BattleHUD
            telemetry={telemetry}
            bits={save.playerProfile.bits}
            dataFragments={save.playerProfile.dataFragments}
            activeEncounterTitle={activeEncounter?.nodeTitle ?? null}
            rewardSummary={lastReward}
            onOpenModal={handleOpenModal}
            onSelectBiome={handleSelectBiome}
            onToggleLockOn={handleToggleLockOn}
            onCycleCameraPreset={handleCycleCameraPreset}
            onTriggerDash={handleTriggerDash}
            onCastSkill={handleCastSkill}
            onBeginSkillHold={handleBeginSkillHold}
            onReleaseSkillHold={handleReleaseSkillHold}
            onTriggerRewind={handleTriggerRewind}
            onWarpEvolve={handleWarpEvolve}
            onSelectOpponent={handleSelectOpponent}
            onToggleGraphicsQuality={handleToggleGraphicsQuality}
            onCycleTimeOfDay={handleCycleTimeOfDay}
            onRematch={handleRematch}
            onToggleTraining={handleToggleTraining}
            onToggleTrainingDummy={handleToggleTrainingDummy}
            onToggleMute={handleToggleMute}
            onVirtualStick={handleVirtualStick}
            onVirtualVertical={handleVirtualVertical}
            onVirtualDash={handleVirtualDash}
          />

          {activeModal === 'campaign' && (
            <CampaignMapModal
              onClose={() => setActiveModal('none')}
              onDeployEncounter={handleDeployEncounter}
              onOpenLab={() => setActiveModal('lab')}
            />
          )}

          {activeModal === 'lab' && (
            <CyberLabModal
              onClose={() => setActiveModal('none')}
              onSyncLeadToArena={handleSyncLeadToArena}
            />
          )}

          {activeModal === 'fusion' && (
            <FusionChamber
              onClose={() => setActiveModal('none')}
              onSyncLeadToArena={handleSyncLeadToArena}
            />
          )}

          {activeModal === 'hatchery' && (
            <HatcheryDex
              onClose={() => setActiveModal('none')}
              onSyncLeadToArena={handleSyncLeadToArena}
            />
          )}

          {activeModal === 'showcase' && (
            <MonsterShowcaseModal
              initialSpeciesId={telemetry.playerMonster.speciesId}
              onClose={() => setActiveModal('none')}
              onDeploySpecies={handleWarpEvolve}
            />
          )}

          {lastToast && (
            <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-emerald-300/60 bg-slate-950/90 px-4 py-1.5 text-xs font-bold text-emerald-200 shadow-2xl backdrop-blur-md">
              {lastToast}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default App;
