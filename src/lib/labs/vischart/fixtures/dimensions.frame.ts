// Canonical VisChart dimension references.
// Converters map normalized values into these physical ranges.

export const VISCHART_DIMENSIONS = {
  /**
   * Node radius is area-conserving:
   * r_i = totalRadius * sqrt(walletFrac_i)
   *
   * totalRadius is the radius of the "super node" whose area equals
   * the sum of all node areas.
   */
  node: {
    totalRadius: 0.95,
    minRadius: 0.07,
  },

  /**
   * Edge thickness derived from normalized amp in [0,1].
   * Converter maps to a render radius multiplier.
   */
  edge: {
    minWidth: 0.9,
    maxWidth: 6.5,
    ampSigmoid: {
      mid: 0.35, // amp value that maps to 50% width after sigmoid
      k: 5.5, // steepness of sigmoid curve
    },
    // renderer-specific scaling factor (tube radius multiplier)
    widthToRadius: 0.02,
    minRadius: 0.002,
  },

  /**
   * Layout defaults (used if positions not provided).
   */
  layout: {
    radius: 2.4,
    zAmplitude: 0.6,
  },
} as const;
