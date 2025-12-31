import { cookies } from "next/headers";
import { redirect } from "next/navigation";

function pickBadge(): string {
  const jar = cookies();
  const decodeJson = (v: string) => {
    try {
      return JSON.parse(decodeURIComponent(v));
    } catch {
      return null;
    }
  };

  const global = jar.get("appSettings_global")?.value;
  const parsedGlobal = global ? decodeJson(global) : null;
  if (parsedGlobal?.badge && typeof parsedGlobal.badge === "string") {
    return parsedGlobal.badge;
  }

  const anyAppSetting = jar
    .getAll()
    .find(
      (c) => c.name.startsWith("appSettings_") && c.name !== "appSettings_global"
    );
  const parsedAny = anyAppSetting?.value ? decodeJson(anyAppSetting.value) : null;
  if (parsedAny?.badge && typeof parsedAny.badge === "string") {
    return parsedAny.badge;
  }

  return "main";
}

export default function LabsCatchAllRedirect({
  params,
}: {
  params: { rest: string[] };
}) {
  const badge = pickBadge();
  const restPath = Array.isArray(params?.rest)
    ? params.rest.filter(Boolean).join("/")
    : "";
  const target = restPath
    ? `/${badge}/labs/${restPath}`
    : `/${badge}/labs/vischart`;
  redirect(target);
}
