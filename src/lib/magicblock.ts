const MAGICBLOCK_API_BASE =
  process.env.MAGICBLOCK_PAYMENTS_API_BASE ?? "https://payments.magicblock.app";

type MagicBlockRequest = {
  body?: unknown;
  method?: "GET" | "POST";
  path: string;
  query?: URLSearchParams;
  token?: string | null;
};

export type MagicBlockErrorPayload = {
  error: string;
  status: number;
  details?: unknown;
};

export async function callMagicBlock({
  body,
  method = "GET",
  path,
  query,
  token,
}: MagicBlockRequest) {
  const url = new URL(path, MAGICBLOCK_API_BASE);

  if (query) {
    for (const [key, value] of query.entries()) {
      if (value) {
        url.searchParams.set(key, value);
      }
    }
  }

  const response = await fetch(url, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const text = await response.text();
  const payload = text ? parseJson(text) : null;

  if (!response.ok) {
    const errorPayload: MagicBlockErrorPayload = {
      error: `MagicBlock API returned ${response.status}`,
      status: response.status,
      details: payload ?? text,
    };

    return Response.json(errorPayload, { status: response.status });
  }

  return Response.json(payload);
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
