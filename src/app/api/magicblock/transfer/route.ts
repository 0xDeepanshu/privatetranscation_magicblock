import { callMagicBlock } from "@/lib/magicblock";

export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");

  return callMagicBlock({
    body: await request.json(),
    method: "POST",
    path: "/v1/spl/transfer",
    token,
  });
}
