/** What an error says. Anything can be thrown or reported, also a value that has no text. */
export const describeError = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  try {
    return String(error);
  } catch {
    return "a value without a text";
  }
};
