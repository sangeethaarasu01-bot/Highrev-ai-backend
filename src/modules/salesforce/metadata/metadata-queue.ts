export type MetadataExtractionQueue = {
  enqueue(jobId: string): Promise<void>;
};

export type MetadataExtractionJobRunner = {
  run(jobId: string): Promise<void>;
};

export function createInProcessMetadataQueue(
  runner: MetadataExtractionJobRunner,
): MetadataExtractionQueue {
  const inFlight = new Set<string>();

  return {
    async enqueue(jobId) {
      if (inFlight.has(jobId)) {
        return;
      }
      inFlight.add(jobId);

      setImmediate(() => {
        void runner
          .run(jobId)
          .catch(() => undefined)
          .finally(() => {
            inFlight.delete(jobId);
          });
      });
    },
  };
}