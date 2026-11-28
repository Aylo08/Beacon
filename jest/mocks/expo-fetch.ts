// `expo/fetch` → the global fetch, which tests replace with `mockFetch()` (jest/helpers.ts).
export const fetch: typeof globalThis.fetch = (...args) => globalThis.fetch(...args);
