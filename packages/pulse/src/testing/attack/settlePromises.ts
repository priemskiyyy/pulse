/** More turns than a usual chain of promises needs. */
const TURNS = 50;

/** Lets every promise go on that does not wait for a timer. */
export const settlePromises = async () => {
  for (let turn = 0; turn < TURNS; turn += 1) {
    await Promise.resolve();
  }
};
