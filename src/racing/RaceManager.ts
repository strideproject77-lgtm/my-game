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
  private previousPositions = new Map<string, Vec3>();

  public startRace(race: RaceDefinition, playerName: string, playerVehicleName: string, aiNames: Array<{ id: string; name: string; vehicleName: string }>): void {
    if (race.checkpoints.length < 2) throw new Error(`Race "${race.id}" requires at least two checkpoints`);
    this.activeRace = race;
    this.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.elapsedSec = 0;
    this.lapStartSec = 0;
    this.bestLapSec = null;
    this.lastResult = null;
    this.previousPositions.clear();
    this.competitors = [
      { id: 'player', name: playerName, isPlayer: true, isRemote: false, lap: 1, checkpointIndex: 1, progressScore: 0, finished: false, finishTimeSec: null, penaltiesSec: 0, position: 1, driftScore: 0, vehicleName: playerVehicleName },
      ...aiNames.map((a, idx) => ({ id: a.id, name: a.name, isPlayer: false, isRemote: false, lap: 1, checkpointIndex: 1, progressScore: 0, finished: false, finishTimeSec: null, penaltiesSec: 0, position: idx + 2, driftScore: 0, vehicleName: a.vehicleName }))
    ];
  }

  public cancelRace(): void {
    this.activeRace = null;
    this.phase = 'idle';
    this.competitors = [];
    this.countdownTimer = 0;
    this.previousPositions.clear();
  }

  public getPlayerCheckpointIndex(): number {
    return this.competitors.find((c) => c.isPlayer)?.checkpointIndex ?? 0;
  }

  public getPlayerCompetitor(): RaceCompetitorState | undefined {
    return this.competitors.find((c) => c.isPlayer);
  }

  private crossedCheckpoint(previous: Vec3 | undefined, current: Vec3, target: RaceDefinition['checkpoints'][number]): boolean {
    const radius = Math.max(1, target.radius);
    if (!previous) return Math.hypot(current.x - target.x, current.z - target.z) <= radius;
    const dx = current.x - previous.x;
    const dz = current.z - previous.z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 1e-8) return Math.hypot(current.x - target.x, current.z - target.z) <= radius;
    const t = Math.max(0, Math.min(1, ((target.x - previous.x) * dx + (target.z - previous.z) * dz) / lengthSq));
    return Math.hypot(previous.x + dx * t - target.x, previous.z + dz * t - target.z) <= radius;
  }

  public step(dt: number, playerState: VehicleState, aiPositions: Array<{ id: string; pos: Vec3 }>): RaceResultSummary | null {
    if (!this.activeRace || this.phase === 'idle' || this.phase === 'finished') return null;
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      if (this.countdownTimer <= 0) {
        this.countdownTimer = 0;
        this.phase = 'racing';
      }
      return null;
    }

    const stepDt = Math.max(0, Math.min(dt, 0.1));
    this.elapsedSec += stepDt;
    const race = this.activeRace;
    const checkpoints = race.checkpoints;
    const totalCheckpoints = checkpoints.length;

    const checkCompetitor = (competitor: RaceCompetitorState, position: Vec3): void => {
      if (competitor.finished) {
        this.previousPositions.set(competitor.id, { ...position });
        return;
      }
      const previous = this.previousPositions.get(competitor.id);
      const target = checkpoints[competitor.checkpointIndex];
      if (target && this.crossedCheckpoint(previous, position, target)) {
        competitor.checkpointIndex += 1;
        if (competitor.checkpointIndex >= totalCheckpoints) {
          competitor.checkpointIndex = 0;
          if (competitor.lap >= race.laps) {
            competitor.finished = true;
            competitor.finishTimeSec = this.elapsedSec + competitor.penaltiesSec;
            if (competitor.isPlayer) {
              const lapDuration = this.elapsedSec - this.lapStartSec;
              if (this.bestLapSec === null || lapDuration < this.bestLapSec) this.bestLapSec = lapDuration;
            }
          } else {
            if (competitor.isPlayer) {
              const lapDuration = this.elapsedSec - this.lapStartSec;
              this.lapStartSec = this.elapsedSec;
              if (this.bestLapSec === null || lapDuration < this.bestLapSec) this.bestLapSec = lapDuration;
            }
            competitor.lap += 1;
          }
        }
      }
      this.previousPositions.set(competitor.id, { ...position });
      const next = checkpoints[competitor.checkpointIndex];
      const distance = next ? Math.hypot(position.x - next.x, position.z - next.z) : 0;
      const completed = (competitor.lap - 1) * totalCheckpoints + competitor.checkpointIndex;
      competitor.progressScore = competitor.finished ? 1_000_000 - (competitor.finishTimeSec ?? 99999) : completed * 1000 - Math.min(999, distance);
    };

    const player = this.getPlayerCompetitor();
    if (player) {
      if (playerState.isDrifting) player.driftScore += Math.abs(playerState.driftAngleDeg) * playerState.speedMs * stepDt * 1.4;
      checkCompetitor(player, playerState.position);
    }
    for (const ai of aiPositions) {
      const competitor = this.competitors.find((c) => c.id === ai.id);
      if (competitor) checkCompetitor(competitor, ai.pos);
    }

    const standings = [...this.competitors].sort((a, b) => race.discipline === 'drift' ? b.driftScore - a.driftScore : b.progressScore - a.progressScore);
    standings.forEach((competitor, index) => { competitor.position = index + 1; });
    if (!player?.finished) return null;
    this.phase = 'finished';

    let position = player.position;
    if (race.discipline === 'drift' && race.targetDriftScore) {
      position = player.driftScore >= race.targetDriftScore ? 1 : player.driftScore >= race.targetDriftScore * 0.65 ? 2 : 3;
    } else if (race.discipline === 'time-trial' && race.targetTimeSec) {
      const time = player.finishTimeSec ?? 999;
      position = time <= race.targetTimeSec ? 1 : time <= race.targetTimeSec * 1.18 ? 2 : 3;
    }
    const rewardIndex = Math.min(2, Math.max(0, position - 1));
    this.lastResult = {
      raceId: race.id, raceName: race.name, discipline: race.discipline, position,
      totalRacers: this.competitors.length, totalTimeSec: player.finishTimeSec ?? this.elapsedSec,
      bestLapSec: this.bestLapSec, penaltiesSec: player.penaltiesSec,
      driftScore: Math.round(player.driftScore), creditsEarned: race.rewardCredits[rewardIndex] ?? 0,
      xpEarned: Math.round(race.rewardXp * (position === 1 ? 1 : position === 2 ? 0.72 : 0.45)),
      newRecord: false, standings: standings.map((competitor) => ({ ...competitor }))
    };
    return this.lastResult;
  }
}