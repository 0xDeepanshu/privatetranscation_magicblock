import { callMagicBlock } from "@/lib/magicblock";

export async function POST(request: Request) {
  return callMagicBlock({
    body: await request.json(),
    method: "POST",
    path: "/v1/spl/deposit",
  });
}
