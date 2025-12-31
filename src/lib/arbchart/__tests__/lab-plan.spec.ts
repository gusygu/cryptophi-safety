import { runArbChart, type MatValues } from "@/core/features/arb/engine";
import {
  buildOrderingPlanPayload,
  buildScorePlanPayload,
} from "@/lib/arbchart/lab";

describe("arbchart lab plans", () => {
  it("keeps score and ordering plans aligned", () => {
    const coins = ["AAA", "BBB", "CCC"];
    const ref: MatValues = {
      AAA: { BBB: 1.1, CCC: 0.9, AAA: 1 },
      BBB: { AAA: 0.95, CCC: 1.05, BBB: 1 },
      CCC: { AAA: 1.02, BBB: 0.98, CCC: 1 },
    };
    const pct_ref: MatValues = {
      AAA: { AAA: 1 },
      BBB: { AAA: 1.01 },
      CCC: { AAA: 0.99 },
    };
    const id_pct: MatValues = {
      AAA: { AAA: 0.1 },
      BBB: { AAA: 0.2 },
      CCC: { AAA: 0.15 },
    };
    const result = runArbChart({
      coins,
      coinUniverse: coins,
      matricesByKind: { ref },
      pct_ref,
      id_pct,
      balances: { AAA: 10, BBB: 5, CCC: 1 },
      matrixKind: "ref",
      maxHops: 3,
    });

    const scorePayload = buildScorePlanPayload(result, "distributive");
    const orderingPayload = buildOrderingPlanPayload(result, "distributive");

    expect(scorePayload.plan.distribution.DI_global).toEqual(
      orderingPayload.plan.distribution.DI_global
    );
    expect(scorePayload.plan.concentrationReport).toEqual(
      orderingPayload.plan.concentrationReport
    );
  });
});
