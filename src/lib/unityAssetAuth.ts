import { createHash, timingSafeEqual } from "node:crypto";

const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const digest = (value: string) => createHash("sha256").update(value).digest();

export function unityAssetAuthStatus(request: Request): 200 | 401 | 503 {
  const expected = process.env.UNITY_ASSET_API_TOKEN;
  if (!expected || !tokenPattern.test(expected)) return 503;
  const provided = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  return provided && timingSafeEqual(digest(expected), digest(provided)) ? 200 : 401;
}
