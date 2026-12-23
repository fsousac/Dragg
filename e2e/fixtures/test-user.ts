export function createTestUser() {
  const unique = crypto.randomUUID();

  return {
    email: `e2e-${unique}@example.com`,
    password: "Secure1!x",
    firstName: "Dragg",
    lastName: `E2E ${unique}`,
  };
}
