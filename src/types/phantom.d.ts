import type {
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";

type SignedMessage = {
  publicKey: PublicKey;
  signature: Uint8Array;
};

type PhantomProvider = {
  connect: () => Promise<{ publicKey: PublicKey }>;
  disconnect?: () => Promise<void>;
  isPhantom?: boolean;
  publicKey?: PublicKey;
  signMessage?: (
    message: Uint8Array,
    display?: "utf8" | "hex",
  ) => Promise<SignedMessage>;
  signTransaction?: <T extends Transaction | VersionedTransaction>(
    transaction: T,
  ) => Promise<T>;
};

declare global {
  interface Window {
    solana?: PhantomProvider;
  }
}
