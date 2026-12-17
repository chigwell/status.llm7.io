import { RealtimePingDashboard } from "./components/RealtimePingDashboard";

const endpoint =
  import.meta.env.VITE_LLM7_PING_ENDPOINT ??
  (import.meta.env.DEV ? "/llm7-ping/ping" : "/api/ping");

export default function App() {
  return (
    <main className="landing-page">
      <RealtimePingDashboard endpoint={endpoint} />
    </main>
  );
}
