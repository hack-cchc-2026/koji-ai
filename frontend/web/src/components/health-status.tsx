"use client";

import { useHealth } from "@/hooks/use-health";

export function HealthStatus() {
  const { data, error, isLoading } = useHealth();

  if (isLoading) return <p>API: consultando…</p>;
  if (error) return <p>API: sin conexión ({error.message})</p>;

  return (
    <p className="font-mono">
      API: {data?.status} · {data?.env} · v{data?.version}
    </p>
  );
}
