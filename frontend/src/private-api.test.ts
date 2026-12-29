import { expect, test } from "bun:test";
import { readResult } from "./private-api";

test("private API errors show a string message or a local fallback", async () => {
  const success = { authenticated: false };
  expect(await readResult(Response.json(success), "retry")).toEqual(success);
  await expect(
    readResult(Response.json({ message: "Sign in" }, { status: 401 }), "retry"),
  ).rejects.toThrow("Sign in");
  for (const response of [
    new Response("unavailable"),
    Response.json(null),
    Response.json({ message: { error: "detail" } }, { status: 500 }),
  ]) {
    await expect(readResult(response, "retry")).rejects.toThrow("retry");
  }
});
