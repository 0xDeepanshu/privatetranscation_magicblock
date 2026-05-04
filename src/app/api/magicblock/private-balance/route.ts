import { callMagicBlock } from "@/lib/magicblock";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");

  return callMagicBlock({
    path: "/v1/spl/private-balance",
    query: searchParams,
    token,
  });
}
