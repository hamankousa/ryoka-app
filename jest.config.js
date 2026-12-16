module.exports = {
  preset: "jest-expo",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["**/__tests__/**/*.test.ts?(x)"],
  // Screen tests can take a few seconds when every file runs at once.
  testTimeout: 15000,
};
