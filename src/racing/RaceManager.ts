import type { RaceCompetitorState, RaceDefinition, RaceResultSummary, Vec3, VehicleState } from '../core/types.ts';

export type RacePhase = 'idle' | 'countdown' | 'racing' | 'finished';

export class RaceManager {
  public activeRace: RaceDefinition | null = null;
  public phase: RacePhase = 'idle';
  public countdownTimer = 0;
  public elapsedSec = 0;
  public lapStartSec = 0;
  public bestLapSec: number | null = null;
  public competitors: RaceCompetitorState[] = [];
  public lastResult: RaceResultSummary | null = null;

  public startRace(race: RaceDefinition, playerName: string, playerVehicleName: string, aiNames: Array<{ id: string; name: string; vehicleName: string }>): void {
    this.activeRace = race;
    this.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.elapsedSec = 0;
    this.lapStartSec = 0;
    this.bestLapSec = null;
    this.lastResult = null;

    this.competitors = [
      {
        id: 'player',
        name: playerName,
        isPlayer: true,
        isRemote: false,
        lap: 1,
        checkpointIndex: 1 % race.checkpoints.length,
        progressScore: 0,
        finished: false,
        finishTimeSec: null,
        penaltiesSec: 0,
        position: 1,
        driftScore: 0,
        vehicleName: playerVehicleName
      },
      ...aiNames.map((a, idx) => ({
        id: a.id,
        name: a.name,
        isPlayer: false,
        isRemote: false,
        lap: 1,
        checkpointIndex: 1 % race.checkpoints.length,
        progressScore: 0,
        finished: false,
        finishTimeSec: null,
        penaltiesSec: 0,
        position: idx + 2,
        driftScore: 0,
        vehicleName: a.vehicleName
      }))
    ];
  }

  public cancelRace(): void {
    this.activeRace = null;
    this.phase = 'idle';
    this.competitors = [];
    this.countdownTimer = 0;
  }

  public getPlayerCheckpointIndex(): number {
    const p = this.competitors.find((c) => c.isPlayer);
    return p ? p.checkpointIndex : 0;
  }

  public getPlayerCompetitor(): RaceCompetitorState | undefined {
    return this.competitors.find((c) => c.isPlayer);
  }

  public step(
    dt: number,
    playerState: VehicleState,
    aiPositions: Array<{ id: string; pos: Vec3 }>
  ): RaceResultSummary | null {
    if (!this.activeRace || this.phase === 'idle' || this.phase === 'finished') return null;

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      if (this.countdownTimer <= 0) {
        this.countdownTimer = 0;
        this.phase = 'racing';
      }
      return null;
    }

    this.elapsedSec += dt;
    const race = this.activeRace;
    const cps = race.checkpoints;
    const totalCps = cps.length;

    const checkCompetitor = (c: RaceCompetitorState, pos: Vec3) => {
      if (c.finished) return;
      const target = cps[c.checkpointIndex];
      const dist = Math.hypot(pos.x - target.x, pos.z - target.z);
      if (dist <= target.radius) {
        c.checkpointIndex += 1;
        if (c.checkpointIndex >= totalCps) {
          c.checkpointIndex = 0;
          if (c.lap >= race.laps) {
            c.finished = true;
            c.finishTimeSec = this.elapsedSec + c.penaltiesSec;
            if (c.isPlayer) {
              const lapDur = this.elapsedSec - this.lapStartSec;
              if (this.bestLapSec === null || lapDur < this.bestLapSec) this.bestLapSec = lapDur;
            }
          } else {
            if (c.isPlayer) {
              const lapDur = this.elapsedSec - this.lapStartSec;
              this.lapStartSec = this.elapsedSec;
              if (this.bestLapSec === null || lapDur < this.bestLapSec) this.bestLapSec = lapDur;
            }
            c.lap += 1;
          }
        }
      }
      // Compute smooth progress metric for live position sorting
      const nextCp = cps[c.checkpointIndex];
      const dNext = Math.hypot(pos.x - nextCp.x, pos.z - nextCp.z);
      const completed = (c.lap - 1) * totalCps + c.checkpointIndex;
      c.progressScore = c.finished
        ? 1_000_000 - (c.finishTimeSec ?? 99999)
        : completed * 1000 - Math.min(999, dNext);
    };

    const playerComp = this.getPlayerCompetitor();
    if (playerComp) {
      if (playerState.isDrifting) {
        playerComp.driftScore += Math.abs(playerState.driftAngleDeg) * playerState.speedMs * dt * 1.4;
      }
      checkCompetitor(playerComp, playerState.position);
    }

    for (const ai of aiPositions) {
      const comp = this.competitors.find((c) => c.id === ai.id);
      if (comp) checkCompetitor(comp, ai.pos);
    }

    // Sort standings
    const sorted = [...this.competitors].sort((a, b) => {
      if (race.discipline === 'drift') return b.driftScore - a.driftScore;
      return b.progressScore - a.progressScore;
    });
    sorted.forEach((c, idx) => {
      c.position = idx + 1;
    });

    if (playerComp && playerComp.finished) {
      this.phase = 'finished';
      let pos = playerComp.position;
      if (race.discipline === 'drift' && race.targetDriftScore) {
        pos = playerComp.driftScore >= race.targetDriftScore ? 1 : playerComp.driftScore >= race.targetDriftScore * 0.65 ? 2 : 3;
      } else if (race.discipline === 'time-trial' && race.targetTimeSec) {
        pos = (playerComp.finishTimeSec ?? 999) <= race.targetTimeSec ? 1 : (playerComp.finishTimeSec ?? 999) <= race.targetTimeSec * 1.18 ? 2 : 3;
      }
      const creditIdx = Math.min(2, Math.max(0, pos - 1));
      const creditsEarned = race.rewardCredits[creditIdx] ?? 0;
      const xpEarned = Math.round(race.rewardXp * (pos === 1 ? 1 : pos === 2 ? 0.72 : 0.45));

      this.lastResult = {
        raceId: race.id,
        raceName: race.name,
        discipline: race.discipline,
        position: pos,
        totalRacers: this.competitors.length,
        totalTimeSec: playerComp.finishTimeSec ?? this.elapsedSec,
        bestLapSec: this.bestLapSec,
        penaltiesSec: playerComp.penaltiesSec,
        driftScore: Math.round(playerComp.driftScore),
        creditsEarned,
        xpEarned,
        newRecord: false,
        standings: sorted.map((s) => ({ ...s }))
      };
      return this.lastResult;
    }

    return null;
  }
}
