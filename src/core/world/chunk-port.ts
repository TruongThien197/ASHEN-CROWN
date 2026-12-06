export interface CancellationToken {
  readonly cancelled: boolean;
  readonly signal: AbortSignal;
  cancel(reason?: string): void;
}

export function createCancellationToken(): CancellationToken {
  const controller = new AbortController();
  return {
    get cancelled() {
      return controller.signal.aborted;
    },
    get signal() {
      return controller.signal;
    },
    cancel(reason?: string): void {
      if (!controller.signal.aborted) {
        controller.abort(reason);
      }
    },
  };
}

export type ChunkLoadStatus = 'unloaded' | 'loading' | 'ready' | 'failed';

export interface ChunkLoadPort {
  requestLoad(chunkId: string, token: CancellationToken): Promise<void>;
  unload(chunkId: string): void;
  getStatus(chunkId: string): ChunkLoadStatus;
}
