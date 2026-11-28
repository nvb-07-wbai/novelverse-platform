let gpuChain: Promise<void> = Promise.resolve();

export async function withGpu<T>(fn: () => Promise<T>): Promise<T> {
  const prev = gpuChain;
  let release!: () => void;
  gpuChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}
