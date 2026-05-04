"use client";

import {
  Connection,
  SendTransactionError,
  Transaction,
  type TransactionSignature,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { useMemo, useState } from "react";

type Cluster = "devnet" | "mainnet";
type SendTo = "base" | "ephemeral";

type TransferForm = {
  amount: string;
  cluster: Cluster;
  destination: string;
  ephemeralRpc: string;
  fromBalance: SendTo;
  memo: string;
  mint: string;
  privacy: "private" | "public";
  toBalance: SendTo;
  validator: string;
};

type TransactionPayload = {
  instructionCount?: number;
  kind: string;
  lastValidBlockHeight?: number;
  recentBlockhash?: string;
  requiredSigners: string[];
  sendTo: SendTo;
  transactionBase64: string;
  validator?: string;
  version?: string;
};

type PrivateBalancePayload = {
  address: string;
  ata: string;
  balance: string;
  location: SendTo;
  mint: string;
};

type BalancePayload = PrivateBalancePayload;

type SimulationReport = {
  err: unknown;
  logs: string[];
};

type TransactionReport = {
  confirmationErr?: unknown;
  confirmationStatus?: string | null;
  explorerUrl?: string;
  logs: string[];
  rpcUrl: string;
  sendTo: SendTo;
  signature: string;
  simulation: SimulationReport;
  slot?: number;
  validator?: string;
};

const DEFAULT_DEVNET_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const DEFAULT_DEVNET_TEE_RPC = "https://devnet-tee.magicblock.app";
const DEFAULT_MAINNET_TEE_RPC = "https://mainnet-tee.magicblock.app";
const DEVNET_BASE_RPC = "https://api.devnet.solana.com";
const MAINNET_BASE_RPC = "https://api.mainnet-beta.solana.com";
const MAGICBLOCK_RPC_BY_VALIDATOR: Record<Cluster, Record<string, string>> = {
  devnet: {
    MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57:
      "https://devnet-as.magicblock.app",
    MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e:
      "https://devnet-eu.magicblock.app",
    MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo:
      "https://devnet-tee.magicblock.app",
    MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd:
      "https://devnet-us.magicblock.app",
  },
  mainnet: {
    MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57: "https://as.magicblock.app",
    MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e: "https://eu.magicblock.app",
    MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo:
      "https://mainnet-tee.magicblock.app",
    MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd: "https://us.magicblock.app",
  },
};

export function PrivateTransferPanel() {
  const [wallet, setWallet] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [challenge, setChallenge] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [baseBalance, setBaseBalance] = useState<BalancePayload | null>(null);
  const [privateBalance, setPrivateBalance] =
    useState<PrivateBalancePayload | null>(null);
  const [signature, setSignature] = useState<TransactionSignature>("");
  const [transactionReport, setTransactionReport] =
    useState<TransactionReport | null>(null);
  const [builtTransaction, setBuiltTransaction] =
    useState<TransactionPayload | null>(null);
  const [form, setForm] = useState<TransferForm>({
    amount: "1",
    cluster: "devnet",
    destination: "",
    ephemeralRpc: DEFAULT_DEVNET_TEE_RPC,
    fromBalance: "ephemeral",
    memo: "MagicBlock private payment",
    mint: DEFAULT_DEVNET_MINT,
    privacy: "private",
    toBalance: "ephemeral",
    validator: "",
  });

  const canSubmit = useMemo(
    () =>
      Boolean(
        wallet && form.destination && form.amount && Number(form.amount) >= 1,
      ),
    [form.amount, form.destination, wallet],
  );

  async function connectWallet() {
    setError("");
    const provider = window.solana;

    if (!provider?.isPhantom) {
      setError("Install or unlock Phantom, then connect again.");
      return;
    }

    const response = await provider.connect();
    setWallet(response.publicKey.toBase58());
  }

  async function loginForPrivateAccess() {
    await run(async () => {
      const provider = window.solana;
      if (!provider?.signMessage || !wallet) {
        throw new Error(
          "Connect a wallet that supports message signing first.",
        );
      }

      const challengeUrl = new URL(
        "/api/magicblock/challenge",
        window.location.origin,
      );
      challengeUrl.searchParams.set("pubkey", wallet);
      challengeUrl.searchParams.set("cluster", form.cluster);

      const challengeResponse =
        await fetchChallengeWithMockFallback(challengeUrl);
      setChallenge(challengeResponse.challenge);

      const encodedMessage = new TextEncoder().encode(
        challengeResponse.challenge,
      );
      const signed = await provider.signMessage(encodedMessage, "utf8");
      const loginResponse = await fetchJson<{ token: string }>(
        "/api/magicblock/login",
        {
          body: JSON.stringify({
            challenge: challengeResponse.challenge,
            cluster: form.cluster,
            mock: challengeResponse.mock,
            pubkey: wallet,
            signature: bs58.encode(signed.signature),
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
      );

      setAuthToken(loginResponse.token);
    });
  }

  async function depositToPrivateBalance() {
    await buildSignAndSend("/api/magicblock/deposit", {
      amount: Number(form.amount),
      cluster: form.cluster,
      idempotent: true,
      initAtasIfMissing: true,
      initIfMissing: true,
      initVaultIfMissing: true,
      mint: form.mint || undefined,
      owner: wallet,
      validator: form.validator || undefined,
    });
  }

  async function buildSignAndSendPrivateTransfer() {
    await buildSignAndSend(
      "/api/magicblock/transfer",
      {
        amount: Number(form.amount),
        cluster: form.cluster,
        from: wallet,
        fromBalance: form.fromBalance,
        memo: form.memo || undefined,
        mint: form.mint || undefined,
        to: form.destination,
        toBalance: form.toBalance,
        validator: form.validator || undefined,
        visibility: form.privacy,
      },
      authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    );
  }

  async function buildSignAndSend(
    endpoint: string,
    body: Record<string, unknown>,
    extraHeaders?: HeadersInit,
  ) {
    await run(async () => {
      const provider = window.solana;
      if (!provider?.signTransaction || !wallet) {
        throw new Error(
          "Connect a wallet that supports transaction signing first.",
        );
      }

      const response = await fetchJson<TransactionPayload>(endpoint, {
        body: JSON.stringify(body),
        headers: {
          "Content-Type": "application/json",
          ...extraHeaders,
        },
        method: "POST",
      });

      setBuiltTransaction(response);

      const transaction = deserializeTransaction(response.transactionBase64);
      const signedTransaction = await provider.signTransaction(transaction);
      const rpcUrl = getRpcUrl({
        authToken,
        cluster: form.cluster,
        fallbackEphemeralRpc: form.ephemeralRpc,
        sendTo: response.sendTo,
        validator: response.validator,
      });
      const connection = new Connection(rpcUrl, {
        commitment: "confirmed",
      });
      const simulation = await simulateSignedTransaction(
        connection,
        signedTransaction,
      );

      if (simulation.err) {
        throw new Error(
          `Simulation failed: ${JSON.stringify(simulation.err)}${simulation.logs.length
            ? `\n\nLogs:\n${simulation.logs.join("\n")}`
            : ""
          }`,
        );
      }

      const sentSignature = await sendRawTransactionWithLogs(
        connection,
        signedTransaction.serialize(),
      );
      if (response.recentBlockhash && response.lastValidBlockHeight) {
        const confirmation = await connection.confirmTransaction(
          {
            blockhash: response.recentBlockhash,
            lastValidBlockHeight: response.lastValidBlockHeight,
            signature: sentSignature,
          },
          "confirmed",
        );

        if (confirmation.value.err) {
          throw new Error(
            `Transaction failed after send: ${JSON.stringify(
              confirmation.value.err,
            )}`,
          );
        }
      }

      const [status, transactionDetails] = await Promise.all([
        connection
          .getSignatureStatus(sentSignature, { searchTransactionHistory: true })
          .catch(() => null),
        connection
          .getTransaction(sentSignature, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          })
          .catch(() => null),
      ]);

      setTransactionReport({
        confirmationErr: status?.value?.err,
        confirmationStatus: status?.value?.confirmationStatus,
        explorerUrl:
          response.sendTo === "base"
            ? getExplorerUrl(sentSignature, form.cluster)
            : undefined,
        logs: transactionDetails?.meta?.logMessages ?? [],
        rpcUrl,
        sendTo: response.sendTo,
        signature: sentSignature,
        simulation,
        slot: status?.value?.slot ?? transactionDetails?.slot,
        validator: response.validator,
      });
      setSignature(sentSignature);
    });
  }

  async function checkBaseBalance(address = wallet) {
    await run(async () => {
      if (!address) {
        throw new Error("Connect a wallet or enter a recipient address first.");
      }

      const balanceUrl = new URL(
        "/api/magicblock/balance",
        window.location.origin,
      );
      balanceUrl.searchParams.set("address", address);
      balanceUrl.searchParams.set("mint", form.mint);
      balanceUrl.searchParams.set("cluster", form.cluster);

      const balance = await fetchJson<BalancePayload>(balanceUrl);

      setBaseBalance(balance);
    }, false);
  }

  async function checkPrivateBalance(address = wallet) {
    await run(async () => {
      if (!authToken) {
        throw new Error(
          "Sign the MagicBlock challenge before checking private balance.",
        );
      }

      if (!address) {
        throw new Error("Connect a wallet or enter a recipient address first.");
      }

      const balanceUrl = new URL(
        "/api/magicblock/private-balance",
        window.location.origin,
      );
      balanceUrl.searchParams.set("address", address);
      balanceUrl.searchParams.set("mint", form.mint);
      balanceUrl.searchParams.set("cluster", form.cluster);

      const balance = await fetchJson<PrivateBalancePayload>(balanceUrl, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      setPrivateBalance(balance);
    }, false);
  }

  async function checkAllBalances() {
    await checkBaseBalance();
    await checkPrivateBalance();
  }

  async function run(action: () => Promise<void>, clearSignature = true) {
    setError("");
    setPending(true);
    if (clearSignature) {
      setSignature("");
      setTransactionReport(null);
    }

    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Something went wrong.",
      );
    } finally {
      setPending(false);
    }
  }

  function updateForm<Field extends keyof TransferForm>(
    field: Field,
    value: TransferForm[Field],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <section className="grid w-full gap-5 py-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="panel-shell relative overflow-hidden rounded-lg p-4 sm:p-6">
        <div className="relative z-10 flex flex-col gap-5">
          <div className="hero-grid">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="hud-chip">MagicBlock Arena</span>
                <span className="hud-chip hud-chip-live">
                  {form.cluster.toUpperCase()} Relay
                </span>
              </div>
              <h1 className="mt-4 max-w-3xl text-4xl font-black tracking-normal text-white sm:text-5xl">
                Private game payments at match speed
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
                A glass command layer for Phantom, MagicBlock ephemeral routing,
                and private SPL transfers built for live game economies.
              </p>
              <div className="mt-5 grid gap-2 sm:grid-cols-3">
                <span className="feature-pill">Sub-second feel</span>
                <span className="feature-pill">Private balance flow</span>
                <span className="feature-pill">Live relay telemetry</span>
              </div>
            </div>

            <div
              className="arena-display"
              aria-label="Private transfer route visualization"
              role="img"
            >
              <div className="arena-node arena-node-source">
                <span>Base</span>
                <strong>{wallet ? "Linked" : "Standby"}</strong>
              </div>
              <div className="arena-lane">
                <span
                  className={pending ? "data-packet is-active" : "data-packet"}
                />
              </div>
              <div className="arena-core">
                <span>TEE</span>
                <strong>{authToken ? "Signed" : "Locked"}</strong>
              </div>
              <div className="arena-lane arena-lane-alt">
                <span
                  className={
                    signature ? "data-packet is-complete" : "data-packet"
                  }
                />
              </div>
              <div className="arena-node arena-node-target">
                <span>Player</span>
                <strong>{form.destination ? "Ready" : "Missing"}</strong>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              className="button-primary w-full sm:w-auto"
              onClick={connectWallet}
              type="button"
            >
              {wallet ? "Wallet Connected" : "Connect Phantom"}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="stat-strip">
              <span>Wallet</span>
              <strong>{wallet ? "Linked" : "Offline"}</strong>
            </div>
            <div className="stat-strip">
              <span>Access</span>
              <strong>{authToken ? "Signed" : "Locked"}</strong>
            </div>
            <div className="stat-strip">
              <span>Transfer</span>
              <strong>
                {pending ? "Queued" : signature ? "Sent" : "Ready"}
              </strong>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2">
              <span>Connected wallet</span>
              <input readOnly value={wallet || "Not connected"} />
            </label>

            <label className="field">
              <span>Cluster</span>
              <select
                value={form.cluster}
                onChange={(event) => {
                  const cluster = event.target.value as Cluster;
                  updateForm("cluster", cluster);
                  updateForm(
                    "ephemeralRpc",
                    cluster === "devnet"
                      ? DEFAULT_DEVNET_TEE_RPC
                      : DEFAULT_MAINNET_TEE_RPC,
                  );
                }}
              >
                <option value="devnet">devnet</option>
                <option value="mainnet">mainnet</option>
              </select>
            </label>

            <label className="field">
              <span>Privacy</span>
              <select
                value={form.privacy}
                onChange={(event) =>
                  updateForm(
                    "privacy",
                    event.target.value as TransferForm["privacy"],
                  )
                }
              >
                <option value="private">private</option>
                <option value="public">public</option>
              </select>
            </label>

            <label className="field">
              <span>From balance</span>
              <select
                value={form.fromBalance}
                onChange={(event) =>
                  updateForm("fromBalance", event.target.value as SendTo)
                }
              >
                <option value="ephemeral">ephemeral</option>
                <option value="base">base</option>
              </select>
            </label>

            <label className="field">
              <span>To balance</span>
              <select
                value={form.toBalance}
                onChange={(event) =>
                  updateForm("toBalance", event.target.value as SendTo)
                }
              >
                <option value="ephemeral">ephemeral</option>
                <option value="base">base</option>
              </select>
            </label>

            <label className="field sm:col-span-2">
              <span>Destination wallet</span>
              <input
                onChange={(event) =>
                  updateForm("destination", event.target.value)
                }
                placeholder="Recipient public key"
                value={form.destination}
              />
            </label>

            <label className="field">
              <span>Amount in base units</span>
              <input
                min="1"
                onChange={(event) => updateForm("amount", event.target.value)}
                type="number"
                value={form.amount}
              />
            </label>

            <label className="field">
              <span>Mint</span>
              <input
                onChange={(event) => updateForm("mint", event.target.value)}
                value={form.mint}
              />
            </label>

            <label className="field sm:col-span-2">
              <span>Validator</span>
              <input
                onChange={(event) =>
                  updateForm("validator", event.target.value)
                }
                placeholder="Optional, MagicBlock resolves one when blank"
                value={form.validator}
              />
            </label>

            <label className="field sm:col-span-2">
              <span>Ephemeral RPC</span>
              <input
                onChange={(event) =>
                  updateForm("ephemeralRpc", event.target.value)
                }
                value={form.ephemeralRpc}
              />
            </label>

            <label className="field sm:col-span-2">
              <span>Memo</span>
              <input
                onChange={(event) => updateForm("memo", event.target.value)}
                value={form.memo}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <button
              className="button-secondary"
              disabled={!wallet || pending}
              onClick={loginForPrivateAccess}
              type="button"
            >
              Sign Challenge
            </button>
            <button
              className="button-secondary"
              disabled={!wallet || !authToken || pending}
              onClick={checkAllBalances}
              type="button"
            >
              Check Balance
            </button>
            <button
              className="button-secondary"
              disabled={!wallet || pending || Number(form.amount) < 1}
              onClick={depositToPrivateBalance}
              type="button"
            >
              Deposit Private
            </button>
            <button
              className="button-primary"
              disabled={!canSubmit || pending}
              onClick={buildSignAndSendPrivateTransfer}
              type="button"
            >
              {pending ? (
                <span className="button-loader">
                  <span className="loader-dot" />
                  Sending
                </span>
              ) : (
                "Send Transfer"
              )}
            </button>
          </div>

          {pending ? (
            <div
              className="progress-track"
              aria-label="Transaction request in progress"
              aria-valuetext="Sending transaction request"
              role="progressbar"
            >
              <span />
            </div>
          ) : null}

          {error ? (
            <p className="alert-line alert-error" role="alert">
              {error}
            </p>
          ) : null}
          {signature ? (
            <p className="alert-line alert-success" aria-live="polite">
              Sent transaction: <span className="font-mono">{signature}</span>
            </p>
          ) : null}
        </div>
      </div>

      <aside className="panel-shell side-console rounded-lg p-4 text-slate-100 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase text-cyan-300">
              Live Telemetry
            </p>
            <h2 className="mt-2 text-xl font-black">Transaction State</h2>
          </div>
          <span className={pending ? "pulse-dot pulse-dot-hot" : "pulse-dot"} />
        </div>
        <dl className="mt-5 space-y-4 text-sm">
          <div className="console-readout">
            <dt>Challenge</dt>
            <dd className="break-all font-mono">
              {challenge || "Not signed yet"}
            </dd>
          </div>
          <div className="console-readout">
            <dt>Bearer token</dt>
            <dd className="break-all font-mono">
              {authToken || "Not issued yet"}
            </dd>
          </div>
          <div className="console-readout">
            <dt>Base balance</dt>
            <dd>
              <pre className="console-pre max-h-52">
                {baseBalance
                  ? JSON.stringify(baseBalance, null, 2)
                  : "No base balance checked yet"}
              </pre>
            </dd>
          </div>
          <div className="console-readout">
            <dt>Private balance</dt>
            <dd>
              <pre className="console-pre max-h-52">
                {privateBalance
                  ? JSON.stringify(privateBalance, null, 2)
                  : "No balance checked yet"}
              </pre>
            </dd>
          </div>
          <div className="console-readout">
            <dt>Transaction report</dt>
            <dd>
              <pre className="console-pre max-h-80">
                {transactionReport
                  ? JSON.stringify(transactionReport, null, 2)
                  : "No sent transaction report yet"}
              </pre>
            </dd>
          </div>
          <div className="console-readout">
            <dt>MagicBlock response</dt>
            <dd>
              <pre className="console-pre max-h-80">
                {builtTransaction
                  ? JSON.stringify(builtTransaction, null, 2)
                  : "No transaction built yet"}
              </pre>
            </dd>
          </div>
        </dl>
      </aside>
    </section>
  );
}

async function fetchJson<ResponseBody>(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  const response = await fetch(input, init);
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(
      payload?.details?.message ??
      payload?.details?.error?.message ??
      payload?.details?.error ??
      formatDetails(payload?.details) ??
      payload?.error ??
      `Request failed with ${response.status}`,
    );
  }

  return payload as ResponseBody;
}

async function fetchChallengeWithMockFallback(challengeUrl: URL) {
  try {
    const response = await fetchJson<{ challenge: string }>(challengeUrl);
    return { ...response, mock: false };
  } catch (caught) {
    const message =
      caught instanceof Error ? caught.message : "Challenge request failed.";

    if (!message.includes("No challenge received")) {
      throw caught;
    }

    challengeUrl.searchParams.set("mock", "true");
    const response = await fetchJson<{ challenge: string }>(challengeUrl);
    return { ...response, mock: true };
  }
}

function formatDetails(details: unknown) {
  if (!details) {
    return null;
  }

  if (typeof details === "string") {
    return details;
  }

  return JSON.stringify(details, null, 2);
}

function deserializeTransaction(transactionBase64: string) {
  const bytes = Uint8Array.from(atob(transactionBase64), (character) =>
    character.charCodeAt(0),
  );

  try {
    return VersionedTransaction.deserialize(bytes);
  } catch {
    return Transaction.from(bytes);
  }
}

function getRpcUrl({
  authToken,
  cluster,
  fallbackEphemeralRpc,
  sendTo,
  validator,
}: {
  authToken: string;
  cluster: Cluster;
  fallbackEphemeralRpc: string;
  sendTo: SendTo;
  validator?: string;
}) {
  if (sendTo === "base") {
    return cluster === "devnet" ? DEVNET_BASE_RPC : MAINNET_BASE_RPC;
  }

  const endpoint =
    (validator ? MAGICBLOCK_RPC_BY_VALIDATOR[cluster][validator] : null) ??
    fallbackEphemeralRpc;
  const url = new URL(endpoint);
  if (authToken) {
    url.searchParams.set("token", authToken);
  }

  return url.toString();
}

function getExplorerUrl(signature: string, cluster: Cluster) {
  const url = new URL(`https://explorer.solana.com/tx/${signature}`);
  if (cluster === "devnet") {
    url.searchParams.set("cluster", "devnet");
  }

  return url.toString();
}

async function simulateSignedTransaction(
  connection: Connection,
  transaction: Transaction | VersionedTransaction,
): Promise<SimulationReport> {
  try {
    const result =
      transaction instanceof VersionedTransaction
        ? await connection.simulateTransaction(transaction, {
          commitment: "confirmed",
          sigVerify: true,
        })
        : await connection.simulateTransaction(transaction);

    return {
      err: result.value.err,
      logs: result.value.logs ?? [],
    };
  } catch (caught) {
    return {
      err: caught instanceof Error ? caught.message : caught,
      logs: [],
    };
  }
}

async function sendRawTransactionWithLogs(
  connection: Connection,
  rawTransaction: Uint8Array,
) {
  try {
    return await connection.sendRawTransaction(rawTransaction, {
      skipPreflight: false,
    });
  } catch (caught) {
    if (caught instanceof SendTransactionError) {
      const logs = await caught.getLogs(connection).catch(() => caught.logs);
      const details = logs?.length ? `\n\nLogs:\n${logs.join("\n")}` : "";

      throw new Error(`${caught.message}${details}`);
    }

    throw caught;
  }
}
