import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSign, parseToken } from "../src/skport.js";

test("makeSign: Python(hmac+hashlib)으로 따로 계산한 값과 같다", () => {
  assert.equal(
    makeSign("/web/v1/game/endfield/attendance", "1763900000", "test-salt-123"),
    "1ddafcf33723d802013e64c2d9e89192",
  );
});

test("parseToken: 공백은 버리고 URL 인코딩은 풀어준다", () => {
  assert.equal(parseToken(" ab%2Bcd%3D%3D\r\n"), "ab+cd==");
});
