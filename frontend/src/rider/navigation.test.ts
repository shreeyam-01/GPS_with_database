import { expect, test } from "bun:test";
import { accountSearch, parameters, parseSearch, riderLink } from "./navigation";

test("operator IDs keep their exact spelling through shared links and account navigation", () => {
  const query = "?line=12&vehicle=0012&reverse=false&from=1e9&to=true&option=2";
  const selection = parameters(parseSearch(query));
  expect(selection).toMatchObject({
    line: "12",
    vehicle: "0012",
    reverse: false,
    from: "1e9",
    to: "true",
    option: 2,
  });
  expect(riderLink("/plan", selection)).toBe(`/plan${query}`);
  expect(accountSearch({ next: `/plan${query}` })).toEqual({ next: `/plan${query}` });
  expect(parameters(parseSearch("line=%2212%22")).line).toBe("12");
});

test("account navigation only carries recognized local pages and valid selection fields", () => {
  for (const next of [
    "//other.example",
    "/\\other.example",
    "https://other.example",
    "/tracker",
    "/login",
    "/admin?other=12",
    {},
    false,
  ]) {
    expect(accountSearch({ next }).next).toBeUndefined();
  }
  expect(accountSearch({ next: "/admin" })).toEqual({ next: "/admin" });
  expect(
    accountSearch({ next: "/plan?from=ratna-park&to=bhaktapur&option=-1&other=123&stop=oops%2F" }),
  ).toEqual({ next: "/plan?from=ratna-park&to=bhaktapur" });
});
