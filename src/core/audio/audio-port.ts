export interface AudioSettings {
  readonly master: number;
  readonly ambience: number;
  readonly sfx: number;
  readonly muted: boolean;
}

export const MAX_CONCURRENT_SFX = 16;

export interface AudioEnginePort {
  unlock(): Promise<void>;
  playSfx(id: string, intensity?: number, pan?: number): void;
  setAmbience(zoneId: string | null): void;
  applySettings(settings: AudioSettings): void;
  suspend(): Promise<void>;
  resume(): Promise<void>;
  dispose(): void;
}
