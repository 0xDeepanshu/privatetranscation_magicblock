import { callMagicBlock } from "@/lib/magicblock";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  return callMagicBlock({
    path: "/v1/spl/challenge",
    query: searchParams,
  });
}
