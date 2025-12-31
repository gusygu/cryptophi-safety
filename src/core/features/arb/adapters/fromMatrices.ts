import type { MatricesLatestSuccessPayload } from "@/app/api/[badge]/matrices/latest/route";
import type { MatValues } from "@/core/features/arb/engine";

export type ArbMatrixAdapter = {
  coinUniverse: string[];
  matricesByKind: Record<string, MatValues>;
  pct_ref: MatValues;
  id_pct: MatValues;
};

export function arbInputFromMatrices(
  matricesResult: MatricesLatestSuccessPayload,
): ArbMatrixAdapter {
  const matricesByKind: Record<string, MatValues> = {};
  for (const [key, payload] of Object.entries(matricesResult.matrices)) {
    if (payload?.values) {
      matricesByKind[key] = payload.values;
    }
  }
  return {
    coinUniverse: matricesResult.meta.universe ?? matricesResult.coins,
    matricesByKind,
    pct_ref: matricesResult.matrices.pct_ref.values,
    id_pct: matricesResult.matrices.id_pct.values,
  };
}
