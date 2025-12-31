import { VisChartLabClient } from "./VisChartLabClient";

export default async function VisChartLabPage({
  params,
}: {
  params: { badge: string } | Promise<{ badge: string }>;
}) {
  const resolved = typeof (params as any)?.then === "function" ? await (params as Promise<{ badge: string }>) : params;
  return <VisChartLabClient badge={resolved.badge} />;
}
