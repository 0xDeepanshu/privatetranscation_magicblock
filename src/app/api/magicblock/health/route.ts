import { callMagicBlock } from "@/lib/magicblock";

export async function GET() {
  return callMagicBlock({ path: "/health" });
}
