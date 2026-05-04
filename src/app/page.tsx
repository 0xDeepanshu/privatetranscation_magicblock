import { PrivateTransferPanel } from "./components/private-transfer-panel";

export default function Home() {
  return (
    <div className="min-h-dvh overflow-hidden bg-[#07090f] px-4 py-4 text-slate-50 sm:px-6 lg:px-8">
      <div className="ambient-grid" aria-hidden="true" />
      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6">
        <PrivateTransferPanel />
      </main>
    </div>
  );
}
